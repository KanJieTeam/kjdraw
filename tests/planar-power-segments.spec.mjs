import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicNetwork as plain, computeAuditedAlgebraicNetwork as audited } from '../packages/kjdraw-sdk/src/index.js'
import { checkNetwork } from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import { auditNetwork } from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'
import { point, surd } from '../scripts/benchmarks/planar/algebraic-audit-geometry.mjs'

const line=(start,end)=>({start,end,bulge:0})
const opts={angularContacts:'occupied',angularWitness:'compact',maxAngularBits:96}
const n=9

function family(x=0,y=0){
  const xy=(u,v)=>[x+u,y+v,0]
  const arc=(k,startAngle,endAngle)=>({
    center:xy(3*k,4*k),radius:5*k,startAngle,endAngle,clockwise:startAngle>endAngle,
  })
  const circles=Array.from({length:n},(_,i)=>{
    const k=i+1
    return [arc(k,0,Math.PI),arc(k,-Math.PI,-2.1),arc(k,-2.1,0),arc(k,0,-Math.PI)]
  })
  return {xy,circles}
}
function nested(){
  const {xy,circles}=family(2**27,-(2**28))
  const tangent=line(xy(-8,6),xy(8,-6)),radial=line(xy(-3,-4),xy(3,4))
  const corners=[xy(192,0),xy(0,192),xy(-192,0),xy(0,-192)]
  const diamond=corners.map((a,i)=>line(a,corners[(i+1)%4]))
  const disk={center:xy(5,4),radius:.5,clockwise:false}
  const input=[...circles.flat(),tangent,radial,...diamond,disk]
  return {input,xy,circles,tangent,radial,diamond,disk}
}
function micro(x){
  const {xy,circles}=family()
  const ray=line(xy(x,0),xy(-4,3))
  return {input:[...circles.flat(),ray],xy,circles,ray}
}

async function readback(input,expected){
  const {network:g,audit,embedding}=await audited(input,opts)
  assert.deepEqual(await plain(input,opts),g)
  assert.deepEqual(g.sources,input)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components],expected)
  const raw=input.map(s=>s.start?[s.start[0],s.start[1],0,s.end[0],s.end[1]]:s)
  const wire=JSON.parse(JSON.stringify(g))
  assert.equal(checkNetwork(raw,wire,opts).components,embedding.components)
  assert.equal(auditNetwork(raw,wire,opts).uses,audit.uses)
  const pts=g.points.map(p=>point(...['x','y','w','u','v','r'].map(k=>BigInt(p[k]))))
  const lift=x=>BigInt(x*2**-g.exponent)
  function at(i,[x,y]){
    const p=pts[i]
    assert.ok(!surd(p.x-lift(x)*p.w,p.u,p.r))
    assert.ok(!surd(p.y-lift(y)*p.w,p.v,p.r))
  }
  const from=h=>h&1?g.edges[h>>1].to:g.edges[h>>1].from
  const to=h=>from(h^1)
  const left=[],next=[]
  for(const [f,{shell,holes}] of g.faces.entries()){
    for(const w of shell===null?holes:[shell,...holes]){
      const walk=g.walks[w]
      for(const [j,h] of walk.entries()){
        assert.equal(left[h],undefined)
        left[h]=f
        next[h]=walk[(j+1)%walk.length]
        assert.equal(from(next[h]),to(h))
      }
    }
  }
  const paths=new Map(input.map(s=>[s,[]]))
  for(const [i,edge] of g.edges.entries()){
    for(const u of edge.uses)paths.get(input[u.source]).push(2*i+Number(u.reverse))
    assert.ok(left[2*i]!==undefined && left[2*i+1]!==undefined)
  }
  const angles=new Map(g.angleBounds.map(b=>[input[b.source],b]))
  for(const [s,ids] of paths){
    const bound=angles.get(s)
    if(!s.start && !bound)continue // full circle
    const start=bound?.start??from(ids.find(h=>ids.every(k=>to(k)!==from(h))))
    const ordered=[]
    let current=start
    for(const _ of ids){
      const options=ids.filter(h=>from(h)===current)
      assert.equal(options.length,1)
      ordered.push(options[0])
      current=to(options[0])
    }
    assert.equal(new Set(ordered).size,ids.length)
    if(bound)assert.equal(current,bound.end)
    else{
      at(start,s.start)
      at(current,s.end)
    }
    paths.set(s,ordered)
  }
  return {g,paths,from,to,left,next,at,pts,lift}
}

// Every lower semicircle is also supplied as a reversed unsplit copy.
// The split at -2.1 lies after the pole at atan2(-4,-3) in CCW order.
function pole(data,circles,xy){
  const {paths,from,to,at}=data
  let root
  const outgoing=[],incoming=[],rings=[]
  for(const [upper,before,after,back] of circles){
    const top=paths.get(upper),a=paths.get(before),b=paths.get(after)
    assert.equal(top.length,1)
    assert.equal(b.length,1)
    assert.equal(to(top[0]),from(a[0]))
    assert.equal(to(a.at(-1)),from(b[0]))
    assert.equal(to(b[0]),from(top[0]))
    assert.deepEqual(paths.get(back),[...a,...b].reverse().map(h=>h^1))
    root??=from(a.at(-1))
    assert.equal(from(a.at(-1)),root)
    outgoing.push(a.at(-1))
    incoming.push(a.at(-2)^1)
    rings.push([...top,...a,...b])
  }
  at(root,xy(0,0))
  return {root,outgoing,incoming,rings}
}

test('oblique common tangency orders both rays and assigns two nested holes',async()=>{
  const {input,circles,xy,tangent,radial,disk,diamond}=nested()
  for(const rows of [input,input.slice().reverse()]){
    const data=await readback(rows,[3*n+11,4*n+10,n+3,3])
    const {paths,left,next,to,g}=data
    const {root,incoming,outgoing,rings}=pole(data,circles,xy)
    const [tin,tout]=paths.get(tangent),[rin,rout]=paths.get(radial)
    assert.equal(to(tin),root)
    assert.equal(to(rin),root)
    // In CCW order, ties of tangent direction are broken by signed
    // curvature. Radius grows with index. Both straight rays have zero.
    const fan=[rout,...incoming,tin^1,rin^1,tout,...outgoing.reverse()]
    for(const [i,h] of fan.entries())assert.equal(next[h^1],fan.at(i-1))
    const inner=rings.map(r=>left[r[0]])
    const outside=left[paths.get(diamond[0])[0]]
    const small=left[paths.get(disk)[0]]
    assert.equal(new Set([0,...inner,outside,small]).size,n+3)
    for(const [i,ring] of rings.entries())for(const h of ring){
      assert.equal(left[h],inner[i])
      assert.equal(left[h^1],inner[i+1]??outside)
    }
    for(const side of diamond){
      const [h]=paths.get(side)
      assert.deepEqual([left[h],left[h^1]],[outside,0])
    }
    for(const h of paths.get(disk))assert.deepEqual([left[h],left[h^1]],[small,inner[0]])
    for(const h of [tin,tout,rin])assert.deepEqual([left[h],left[h^1]],[outside,outside])
    assert.deepEqual([left[rout],left[rout^1]],[inner[0],inner[0]])
    for(const [i,f] of g.faces.entries())assert.equal(f.holes.length,Number([0,outside,inner[0]].includes(i)))
  }
})

test('a displacement of 2^-300 distinguishes a miss, an endpoint and nine transverse cuts',async()=>{
  const d=2**-300
  for(const x of [-d,0,d]){
    const {input,circles,xy,ray}=micro(x)
    // Circle k has equation X²+Y²=2k(3X+4Y). At the ray end,
    // 3X+4Y=0. A negative displacement stays outside every circle.
    // A positive one starts inside all disks, exiting in radius order.
    const shape=x<0?[3*n+3,4*n+1,n+1,2]:x===0?[3*n+2,4*n+1,n+1,1]:[4*n+3,6*n+1,2*n,1]
    const data=await readback(input,shape)
    const {root}=pole(data,circles,xy)
    const {paths,from,to,pts,lift,g}=data
    const path=paths.get(ray)
    assert.equal(path.length,x>0?n+1:1)
    assert.equal(from(path[0])===root,x===0)
    if(x<=0)continue
    const ids=new Set()
    for(const [j,ring] of circles.entries()){
      const id=to(path[j]),p=pts[id],a=paths.get(ring[1])
      assert.equal(a.length,3)
      assert.equal(to(a[0]),id)
      assert.equal(to(a[1]),root)
      assert.ok(surd(p.x,p.u,p.r)<0 && surd(p.y,p.v,p.r)>0)
      // The crossing belongs to the perturbed line exactly.
      const dx=lift(-4)-lift(x),dy=lift(3)
      assert.ok(!surd(dx*p.y-dy*(p.x-lift(x)*p.w),dx*p.v-dy*p.u,p.r))
      ids.add(id)
    }
    assert.equal(ids.size,n)
    assert.equal(g.walks.filter(w=>w.length===3).length,n-1)
  }
})