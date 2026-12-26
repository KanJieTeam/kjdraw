import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {suites} from './algebraic-audit-suites.mjs'
import {sweepPaths} from './algebraic-audit-sweep-paths.mjs'
import {checkSweepPath} from './algebraic-audit-sweep-proof.mjs'
import {verifySweepAbsence} from './algebraic-audit-sweep-archive.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

async function drawing(raw) {
  const graph=await computeAlgebraicNetwork(raw.map(c=>Array.isArray(c)?
    {start:[c[0],c[1],0],bulge:c[2],end:[c[3],c[4],0]}:structuredClone(c)))
  const network=auditNetwork(raw,graph)
  return {graph,check:()=>verifySweepAbsence(raw,graph,network)}
}

test('72 five-degree arcs give a replayable obstruction, deleting one stroke opens the ring',async()=>{
  for (const clockwise of [false,true]) {
    const raw=Array.from({length:72},(_,i)=>{
      const [s,t]=clockwise?[5*i,5*i-5]:[5*i-5,5*i]
      return {center:[0,0,0],radius:3,clockwise,startAngleDegrees:s,endAngleDegrees:t,
        startAngle:s*Math.PI/180,endAngle:t*Math.PI/180}
    })
    if (clockwise) raw.reverse()
    const {graph,check}=await drawing(raw)
    assert.throws(check,/omitted smooth circuit/)
    const proof=JSON.parse(JSON.stringify(auditSweep(raw,graph)))
    assert.equal(proof.result.status,'impossible')
    assert.equal(proof.result.size,72)
    assert.ok(BigInt(proof.result.hausdorff.allowLines.mantissa)>0n)
    replaySweep(raw,graph,proof)
    proof.path.pop()
    assert.throws(()=>replaySweep(raw,graph,proof),/broken smooth cycle/)
    raw.splice(17,1)
    const open=await drawing(raw)
    assert.equal(auditSweep(raw,open.graph),null)
    open.check()
  }
})

test('a four-cusp bounded face alone invalidates a claim of no selected circuit',async()=>{
  let n=0
  for (const {raw,id} of suites.analytic[0]()) if (id.startsWith('tangencies/packing-2x2/')) {
    const {check}=await drawing(raw)
    assert.throws(check,/omitted four-cusp shell/)
    n++
  }
  assert.equal(n,3)
})

test('a single 16384-edge circuit is independent of the JavaScript call stack',()=>{
  const n=16384
  const edges=Array.from({length:n},(_,i)=>({from:i,to:(i+1)%n}))
  const graph={edges},turns=edges.map(()=>1)
  const labels=edges.flatMap(({from,to})=>[from+1,-(to+1)])
  const paths=sweepPaths(graph,turns,labels)
  assert.equal(paths.length,1)
  assert.equal(paths[0].length,n)
  assert.equal(checkSweepPath(graph,turns,labels,paths[0]),1)
  labels[2*n-1]*=-1
  assert.deepEqual(sweepPaths(graph,turns,labels),[])
})
