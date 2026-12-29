import { computeAlgebraicNetwork as plain, computeAuditedAlgebraicNetwork as audited } from '../packages/kjdraw-sdk/src/index.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { checkNetwork } from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import { auditNetwork } from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'
import { point, surd, onCircle } from '../scripts/benchmarks/planar/algebraic-audit-geometry.mjs'

const delta=2**-300
const opts=(maxAngularBits,angularContacts='occupied')=>({
  angularContacts,maxAngularBits,angularWitness:'compact',maxContactBranches:1,
})
const arc=(x,y,radius,startAngle,endAngle)=>({
  center:[x,y,0],radius,startAngle,endAngle,clockwise:endAngle<startAngle,
})
const flip=s=>({...s,startAngle:s.endAngle,endAngle:s.startAngle,clockwise:!s.clockwise})
function shuffled(values){
  const rows=values.slice()
  let state=37
  for(let i=rows.length-1;i;i--){
    state=(Math.imul(state,1664525)+1013904223)>>>0
    const j=Math.floor(state*(i+1)/2**32)
    ;[rows[i],rows[j]]=[rows[j],rows[i]]
  }
  return rows
}
function stack(n,x){
  return Array.from({length:2*n},(_,i)=>{
    const sign=i<n?1:-1
    return arc(x,i*delta,1,sign*delta/8,sign*32*delta)
  })
}

function fourWay(x,y){
  const rows=[]
  for(const [j,[dx,dy]] of [[1,0],[0,1],[-1,0],[0,-1]].entries()){
    for(let i=0;i<6;i++){
      const r=1+(6*j+i)/32,a=j*Math.PI/2
      rows.push(arc(x-r*dx,y-r*dy,r,a,a+.125))
    }
  }
  return rows
}
function near(x){
  return Array.from({length:20},(_,i)=>{
    const r=1+i/32,top=i%2===0
    return arc(x-r,top?delta:0,r,0,(top?1:-1)*2**-120)
  })
}
function oblique(x,y){
  return Array.from({length:12},(_,i)=>arc(x+3*i,y+4*i,4096,-.8,-.5))
}

async function verify(input,options,expected){
  const {network:g,audit,embedding}=await audited(input,options)
  assert.deepEqual(await plain(input,options),g)
  assert.deepEqual(g.sources,input)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components],expected)
  const wire=JSON.parse(JSON.stringify(g))
  assert.equal(checkNetwork(input,wire,options).components,embedding.components)
  assert.equal(auditNetwork(input,wire,options).uses,audit.uses)
  const pts=g.points.map(p=>point(...['x','y','w','u','v','r'].map(k=>BigInt(p[k]))))
  const z=x=>BigInt(x*2**-g.exponent)
  const edges=input.map(()=>[])
  const degree=pts.map(()=>0)
  for(const edge of g.edges){
    degree[edge.from]++
    degree[edge.to]++
    for(const {source,reverse} of edge.uses){
      edges[source].push(reverse?[edge.to,edge.from]:[edge.from,edge.to])
    }
  }
  const paths=new Map()
  for(const {source,start,end} of g.angleBounds){
    const curve=input[source]
    const [x,y]=curve.center
    const path=[start]
    for(const _ of edges[source]){
      const choices=edges[source].filter(([a])=>a===path.at(-1))
      assert.equal(choices.length,1)
      path.push(choices[0][1])
    }
    assert.equal(path.at(-1),end)
    for(const id of path){
      assert.ok(onCircle({cx:z(x),cy:z(y),rr:z(curve.radius)**2n,d:1n},pts[id]))
    }
    paths.set(curve,path)
  }
  assert.equal(paths.size,input.length)
  return {g,pts,z,paths,degree}
}

const X=2**28,Y=-(2**27)
test('opposed dense arcs preserve all crossings after precision escalation',async()=>{
  const n=6,curves=stack(n,X),copies=curves.map(flip)
  const half=arc(X,0,1,0,Math.PI),back=flip(half)
  const input=shuffled([...curves,...copies,half,back])
  // Each true start lies closer to the seam than the nearest root.
  // At 96 or 192 bits even the first positive proxy passes every root.
  for(const bits of [96,192])for(const run of [plain,audited]){
    await assert.rejects(run(input,opts(bits)),err=>
      err.details?.code==='precision_exhausted' && err.details.status==='refused' &&
      err.details.contactSearch===undefined)
  }
  const {g,pts,z,paths,degree}=await verify(input,opts(384),[62,86,26,1])
  assert.deepEqual(paths.get(back),paths.get(half).slice().reverse())
  assert.deepEqual(paths.get(half).slice(1,-1),paths.get(curves[0]))
  for(const [i,curve] of curves.entries()){
    assert.deepEqual(paths.get(copies[i]),paths.get(curve).slice().reverse())
    assert.equal(paths.get(curve).length,n+2)
  }
  // The two equal-radius supports i and j meet at the mean ordinate.
  // Only the right root is occupied. In the upper family increasing
  // j gives forward order. In the lower family increasing i reverses it.
  const seen=new Set()
  for(let i=0;i<n;i++)for(let j=n;j<2*n;j++){
    const id=paths.get(curves[i])[j-n+1]
    assert.equal(id,paths.get(curves[j])[n-i])
    const p=pts[id]
    assert.ok(!surd(2n*p.y-z((i+j)*delta)*p.w,2n*p.v,p.r))
    assert.ok(surd(p.x-z(X)*p.w,p.u,p.r)>0)
    assert.equal(degree[id],4)
    seen.add(id)
  }
  assert.equal(seen.size,n*n)
  assert.equal(g.edges.filter(e=>e.uses.length===4).length,n+1)
  assert.ok(g.edges.every(e=>e.uses.length===2 || e.uses.length===4))
})

test('four tangent families keep one vertex after large translation and reversal',async()=>{
  const curves=fourWay(X,Y)
  const {g,pts,z,paths,degree}=await verify(shuffled([...curves,...curves.map(flip)]),opts(96),[25,24,1,1])
  const root=paths.get(curves[0])[0],p=pts[root]
  assert.ok(!surd(p.x-z(X)*p.w,p.u,p.r) && !surd(p.y-z(Y)*p.w,p.v,p.r))
  assert.equal(degree[root],24)
  for(const curve of curves)assert.equal(paths.get(curve)[0],root)
  assert.ok(g.edges.every(e=>e.uses.length===2))
})

test('a gap of 2^-300 separates two tangent families with overlapping support boxes',async()=>{
  const curves=near(X)
  const {pts,z,paths,degree}=await verify(shuffled([...curves,...curves.map(flip)]),opts(96),[22,20,1,2])
  const roots=new Set()
  for(const curve of curves){
    const id=paths.get(curve)[0],p=pts[id]
    assert.equal(degree[id],10)
    assert.ok(!surd(p.x-z(X)*p.w,p.u,p.r))
    assert.ok(!surd(p.y-z(curve.center[1])*p.w,p.v,p.r))
    roots.add(id)
  }
  assert.equal(roots.size,2)
})

test('oblique equal-radius arcs retain every pair crossing under large translation',async()=>{
  const curves=oblique(X,Y)
  const {paths,degree}=await verify(shuffled([...curves,...curves.map(flip)]),opts(96,'support'),[90,144,56,1])
  const ids=new Set()
  for(const [i,a] of curves.entries())for(const b of curves.slice(i+1)){
    const shared=paths.get(a).filter(v=>paths.get(b).includes(v))
    assert.equal(shared.length,1)
    assert.equal(degree[shared[0]],4)
    ids.add(shared[0])
  }
  assert.equal(ids.size,66)
})

// Both supports have unit radius and meet on y=delta. The SDK radian
// turn is binary64 2*Math.PI. Its conversion places delta just above
// asin(delta), while the adjacent smaller binary64 is below it.
test('one ULP beside a near-axis root changes the required crossing',async()=>{
  const half=arc(X,2*delta,1,-Math.PI,0)
  const clear=arc(X,0,1,delta,4*delta)
  const cut={...clear,startAngle:delta-2**-353}
  const rows=s=>[flip(half),s,half]
  await verify(rows(clear),opts(96),[4,2,1,2])
  for(const run of [plain,audited]){
    await assert.rejects(run(rows(cut),opts(96)),err=>
      err.details?.code==='precision_exhausted' && err.details.contactSearch===undefined)
  }
  const {paths,degree,pts,z}=await verify(rows(cut),opts(384),[5,4,1,1])
  const id=paths.get(cut)[1],p=pts[id]
  assert.equal(id,paths.get(half)[1])
  assert.equal(degree[id],4)
  assert.ok(!surd(2n*p.y-z(2*delta)*p.w,2n*p.v,p.r))
  assert.ok(surd(p.x-z(X)*p.w,p.u,p.r)>0)
})