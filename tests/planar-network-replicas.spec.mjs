import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const policy={axis:'y',cuts:[0]}
const circle=(x,clockwise=false)=>({center:[x,0,0],radius:8,clockwise})
const line=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const refuse=e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget'
function verify(curves,network){
  const raw=curves.map(c=>'center' in c?c:[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)])
  const g=JSON.parse(JSON.stringify(network))
  assert.deepEqual(g.sources,curves)
  for(const e of g.edges) {
    const ids=e.uses.map(u=>u.source)
    assert.deepEqual(ids,[...new Set(ids)].sort((a,b)=>a-b))
  }
  checkNetwork(raw,g)
  auditNetwork(raw,g)
}

for(const n of [1,2,4,7]){
  test('exact budget includes all copies on each side of '+n+' circles',async()=>{
    const curves=Array.from({length:5*n},(_,k)=>circle(k%n,Math.floor(k/n)%2===0))
    const limit=5*n*n+2*n+1
    const {network:g}=await join(curves,{...policy,maxSubdivisions:limit})
    await assert.rejects(join(curves,{...policy,maxSubdivisions:limit-1}),refuse)
    verify(curves,g)
    assert.equal(g.edges.length,2*n*n)
    for(const {uses} of g.edges){
      assert.equal(uses.length,5)
      assert.ok(Object.isFrozen(uses))
      for(const [j,u] of uses.entries()){
        assert.equal(u.source,uses[0].source+j*n)
        assert.equal(u.reverse,uses[0].reverse!==!!(j%2))
        assert.equal(u.half,uses[0].half^(j%2))
      }
    }
  })
}

test('source on a fence charges every occurrence plus one synthetic use per fence interval',async()=>{
  const curves=Array.from({length:13},(_,i)=>i%2?line(2,0,-2,0):line(-2,0,2,0))
  const {network:g}=await join(curves,{...policy,maxSubdivisions:16})
  verify(curves,g)
  assert.equal(g.edges[0].uses.length,13)
  await assert.rejects(join(curves,{...policy,maxSubdivisions:15}),refuse)
})

test('through copies and oppositely traversed major arcs keep their source order',async()=>{
  const curves=[line(-3,-2,3,2),line(-2,0,2,0,2),line(3,2,-3,-2),
    line(2,0,-2,0,-2),line(2,0,-2,0,2),circle(0),circle(0,true)]
  const {network:g}=await join(curves,{axis:'x',cuts:[-1,0,1]})
  verify(curves,g)
  assert.equal(g.edges.filter(e=>e.uses.some(u=>u.source===4)).every(
    e=>e.uses.every(u=>u.source!==1 && u.source!==3)),true)
})

test('radian and degree provenance distinguishes nearby phases, preserving exact tips and reverse sweeps',async()=>{
  const a={...circle(0),startAngle:30*Math.PI/180,endAngle:Math.PI/2}
  const b={...a,startAngleDegrees:30,endAngleDegrees:90}
  const c={...circle(0,true),startAngle:Math.PI/2,endAngle:a.startAngle,startAngleDegrees:90,endAngleDegrees:30}
  const curves=[a,b,c,{...b,startAngleDegrees:390,startAngle:390*Math.PI/180}]
  const {network:g}=await join(curves,{axis:'x',cuts:[0,1]})
  verify(curves,g)
  const [r,d,rev,turn]=g.angleBounds
  assert.notEqual(r.start,d.start)
  assert.equal(d.start,turn.start)
  assert.equal(d.start,rev.end)
  assert.equal(d.end,rev.start)
  assert.equal(d.startExact,true)
  assert.equal(r.startExact,false)
})

test('tiny adjacent tips exchange individual bit budgets on reversal',async()=>{
  const t=2**-740,u=t+2**-792
  const arc=(a,b,clockwise=false)=>({...circle(0,clockwise),startAngle:a,endAngle:b})
  const curves=[arc(t,1),arc(1,t,true),arc(u,1)]
  const {network:g}=await join(curves,{axis:'x',cuts:[-1]})
  const [a,b]=g.angleBounds
  assert.notEqual(a.startBits,a.endBits)
  assert.equal(a.startBits,b.endBits)
  assert.equal(a.endBits,b.startBits)
  assert.equal(a.start,b.end)
  assert.equal(a.end,b.start)
  verify(curves,g)
})

test('zero sweep cannot be hidden by a full-circle representative',async()=>{
  const bad={...circle(0),startAngle:0,endAngle:2*Math.PI}
  await assert.rejects(join([circle(0),bad,bad],policy),e=>e.details?.code==='invalid_input')
})
