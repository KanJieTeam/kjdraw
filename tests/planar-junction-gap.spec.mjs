import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork,computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

// Only two extreme rays can meet between the pencils. At x=512 their
// signed gap is delta. At x=256 the gap is (1+delta)/2, wide enough
// for the eight circles. The seven isolated verticals leave a parallel
// family alongside the common transversal. Order changes the index path.
function fixture(delta,reverse){
  const a=[],line=(x,y,u,v,bulge=0)=>a.push({start:[x,y,0],end:[u,v,0],bulge})
  for(let i=1;i<=257;i++)line(0,0,512,i)
  for(let i=1;i<=257;i++)line(0,1,512,256+i+(i===1?delta:0))
  line(0,-1,0,2)
  for(let i=1;i<=7;i++)line(i,300,i,310)
  for(let i=1;i<=8;i++){
    const c={center:[256,128.75,0],radius:i/128,clockwise:false}
    if(i===8){
      line(256-i/128,128.75,256+i/128,128.75,1)
      a.push({...c,startAngle:0,endAngle:Math.PI})
    }else a.push(c)
  }
  return reverse?a.reverse():a
}

function check(curves,g,delta,reverse){
  const n=delta<0?542:540
  assert.deepEqual(g.sources,curves)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],
    [delta<0?549:delta===0?547:548,n,delta>0?9:10])
  const pieces=Array.from(curves,()=>[]),walk=new Map(),next=new Map()
  const start=h=>h&1?g.edges[h>>1].to:g.edges[h>>1].from
  for(const [i,e] of g.edges.entries()){
    assert.equal(e.uses.length,1)
    const [{source,reverse:back,half}]=e.uses
    const id=reverse?curves.length-1-source:source
    const h=2*i+Number(back)
    if(id>=522&&id<529)assert(half===0||half===1)
    else assert.equal(half,id===530?1:undefined)
    pieces[id].push({h,half})
  }
  for(const [id,w] of g.walks.entries())for(const [j,h] of w.entries()){
    assert(Number.isInteger(h)&&h>=0&&h<2*n&&!walk.has(h))
    walk.set(h,id)
    next.set(h,w[(j+1)%w.length])
  }
  assert.equal(walk.size,2*n)
  function fan(rays){
    assert.equal(new Set(rays.map(start)).size,1)
    for(const [j,h] of rays.entries())assert.equal(next.get(h^1),rays[(j+rays.length-1)%rays.length])
  }
  function chain(id){
    const a=pieces[id].map(e=>e.h)
    const terminal=new Set(a.map(h=>start(h^1)))
    const first=a.filter(h=>!terminal.has(start(h)))
    assert.equal(first.length,1)
    const path=[first[0]]
    while(path.length<a.length){
      const last=start(path.at(-1)^1)
      const match=a.filter(h=>start(h)===last)
      assert.equal(match.length,1)
      assert(!path.includes(match[0]))
      path.push(match[0])
    }
    return path
  }
  function point(v,x,y,d=1n){
    const p=g.points[v],scale=1n<<BigInt(-g.exponent)
    assert(scale>0n)
    assert.equal(BigInt(p.u)*BigInt(p.r),0n)
    assert.equal(BigInt(p.v)*BigInt(p.r),0n)
    assert.equal(BigInt(p.x)*d,BigInt(x)*BigInt(p.w)*scale)
    assert.equal(BigInt(p.y)*d,BigInt(y)*BigInt(p.w)*scale)
  }
  const lines=pieces.slice(0,522).map((_,i)=>{
    const path=chain(i),raw=curves[reverse?curves.length-1-i:i]
    assert.equal(path.length,i===514?3:delta<0&&(i===256||i===257)?2:1)
    point(start(path[0]),...raw.start.slice(0,2))
    const v=start(path.at(-1)^1)
    if((i!==256&&i!==257)||delta!==0)fan([path.at(-1)^1])
    if(i>=514)fan([path[0]])
    if(i===257){
      const D=1n<<44n
      point(v,512n*D,257n*D+BigInt(Math.sign(delta)),D)
    }else point(v,...raw.end.slice(0,2))
    return path
  })
  const axis=lines[514],a=lines[256],b=lines[257]
  for(const j of [0,1]){
    const rays=lines.slice(257*j,257*(j+1)).map(e=>e[0])
    fan([...rays,axis[j+1],axis[j]^1])
  }
  if(delta<0){
    const D=1n<<44n
    point(start(a[1]),512n*D,257n*D,D+1n)
    fan([b[1],a[1],b[0]^1,a[0]^1])
  }else if(!delta)fan([a[0]^1,b[0]^1])

  const holes=shell=>g.faces.find(f=>f.shell===shell).holes
  const outside=[walk.get(axis[0]),...lines.slice(515).map(path=>walk.get(path[0]))]
  const circles=[]
  for(let i=1;i<=8;i++){
    const list=i<8?pieces[521+i]:[...pieces[529],...pieces[530]]
    assert.equal(list.length,2)
    const lo=list.find(e=>e.half!==1).h,hi=list.find(e=>e.half===1).h
    point(start(lo),256*128-i,128.75*128,128n)
    point(start(hi),256*128+i,128.75*128,128n)
    fan([lo,hi^1])
    fan([hi,lo^1])
    circles.push(lo)
  }
  const outer=circles.at(-1)
  for(const [i,k] of circles.entries()){
    const inner=i?[walk.get(circles[i-1]^1)]:[]
    assert.deepEqual(holes(walk.get(k)),inner)
  }
  if(delta>0)outside.push(walk.get(outer^1))
  else assert.deepEqual(holes(walk.get(a[0])),[walk.get(outer^1)])
  assert.deepEqual(holes(null).slice().sort((x,y)=>x-y),outside.sort((x,y)=>x-y))
}

// One ULP on either side of 257. The smallest successful subdivision
// budget counts each directed piece on this non-overlapping input.
test('a one-ulp gap between two pencils changes which face owns the nested circles',async()=>{
  for(const delta of [2**-44,0,-(2**-44)])for(const reverse of [false,true]){
    const curves=fixture(delta,reverse)
    const maxSubdivisions=delta<0?542:540
    const g=await computeAlgebraicNetwork(curves,{maxSubdivisions})
    check(curves,g,delta,reverse)
    assert.deepEqual((await computeAuditedAlgebraicNetwork(curves,{maxSubdivisions})).network,g)
    await assert.rejects(computeAlgebraicNetwork(curves,{maxSubdivisions:maxSubdivisions-1}),
      e=>e.details?.status==='refused'&&e.details?.code==='unsupported_geometry'&&/subdivision budget/.test(e.message))
  }
})

function overlap(reverse){
 const raw=fixture(0,false)
 for(let i=257;i<514;i++)raw[i].end[1]-=34
 for(const a of raw.slice(522))if(a.center)a.center[1]=400;else a.start[1]=a.end[1]=400
 // All four span (3/8,5/8), yet none contains both pencil centres.
 const bar=(y,v)=>({start:[0,y,0],end:[0,v,0],bulge:0})
 raw.splice(514,8,bar(-1,.75),bar(2,.25),bar(.625,-2),bar(.375,3))
 return reverse?raw.reverse():raw
}

function checkOverlap(g,reverse){
 assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[1100,1729,639])
 const levels=[-16,-8,0,2,3,5,6,8,16,24]
 const spans=[[1,6],[8,3],[5,0],[4,9]]
 const seen=new Set()
 function level(v){
  const p=g.points[v]
  assert.equal(BigInt(p.x),0n)
  assert.equal(BigInt(p.u)*BigInt(p.r),0n)
  assert.equal(BigInt(p.v)*BigInt(p.r),0n)
  const y=BigInt(p.y)*8n,w=BigInt(p.w)<<BigInt(-g.exponent)
  const j=levels.findIndex(l=>BigInt(l)*w===y)
  assert(j>=0)
  return j
 }
 for(const e of g.edges){
  const uses=e.uses.map(u=>[(reverse?g.sources.length-1-u.source:u.source)-514,u.reverse])
  if(!uses.some(([i])=>i>=0&&i<4))continue
  const a=level(e.from),b=level(e.to),j=Math.min(a,b)
  assert.equal(Math.abs(a-b),1)
  assert(!seen.has(j))
  seen.add(j)
  const expected=spans.flatMap(([s,t],i)=>Math.min(s,t)<=j&&j<Math.max(s,t)?[[i,(s<t)!==(a<b)]]:[])
  assert.deepEqual(uses.sort(([i],[k])=>i-k),expected)
 }
 assert.equal(seen.size,9)
}

test('collinear segments in different pencils retain overlaps away from both hubs',async()=>{
  for(const reverse of [false,true]){
    const curves=overlap(reverse)
    // Nine axial edges carry twenty directed source intervals.
    const maxSubdivisions=1729-9+20
    const g=await computeAlgebraicNetwork(curves,{maxSubdivisions})
    checkOverlap(g,reverse)
    assert.deepEqual((await computeAuditedAlgebraicNetwork(curves,{maxSubdivisions})).network,g)
    await assert.rejects(computeAlgebraicNetwork(curves,{maxSubdivisions:maxSubdivisions-1}),
      e=>e.details?.status==='refused'&&e.details?.code==='unsupported_geometry'&&/subdivision budget/.test(e.message))
  }
})
