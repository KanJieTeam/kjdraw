import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {refineDrift,replayDrift} from './algebraic-audit-sweep-refine.mjs'

// The source graph determines each face shell and its half-edge count.
// Keep the unbounded face as a zero. Budgets are regression ceilings for
// the extra displacement of these witnesses, never drawing tolerances.
const fixtures=[
  [18,27,31,1,[0,3,3,3,4,11],250000],
  [57,26,30,1,[0,3,4,5,5,17],500000],
  [112,28,36,1,[0,2,3,3,4,4,6,8,10,13],35000],
  [221,32,37,4,[0,2,3,3,3,4,5,5,6,7],11],
  [240,29,28,4,[0,3,12,14],16],
  [252,20,23,2,[0,2,3,4,5,15],75000000],
  [259,26,30,3,[0,2,2,3,3,7,7,12],8],
  [281,18,22,1,[0,4,6,7,8,8],6],
  [345,32,36,2,[0,3,3,5,6,6,12],71000000],
  [381,26,26,3,[0,2,3,3],1000100],
  [390,30,36,1,[0,4,4,4,5,6,7,9],100000100],
  [422,24,27,2,[0,3,6,7,7,11],5000],
  [508,24,24,3,[0,3,11,12],10]
]
const cases=new Map(Array.from(mixedAngleCases(),({id,raw})=>[id,raw]))
const copy=o=>JSON.parse(JSON.stringify(o))
const ticks=d=>BigInt(d.mantissa)<<BigInt(4096+d.exponent)

for (const [id,vertices,edges,components,shells,limit] of fixtures)
  test('mixed angle '+id+' joint closure and independent displacement bracket',async()=>{
    const raw=cases.get('angle/random/'+id)
    const graph=await computeAlgebraicNetwork(raw.map(c=>Array.isArray(c)?
      {start:[c[0],c[1],0],bulge:c[2],end:[c[3],c[4],0]}:structuredClone(c)))
    const proof=auditSweep(raw,graph)
    const {base,candidate,result}=proof
    assert.equal(result.status,'constructed')
    const faces=1+components+edges-vertices
    assert.deepEqual(result.topology,{vertices,edges,components,faces,
      walks:faces-1+components,halfEdges:2*edges})
    assert.deepEqual(graph.faces.map(({shell})=>shell===null?0:graph.walks[shell].length)
      .sort((a,b)=>a-b),shells)
    assert.deepEqual(replaySweep(raw,graph,copy(proof)),proof)
    const {extra}=result.drift
    assert.ok(ticks(extra)<(BigInt(limit)<<4096n))
    const band=refineDrift(graph,base,candidate,extra,10)
    assert.ok(ticks(band.lower)>0n && ticks(band.upper)<=ticks(extra))
    assert.ok((ticks(band.upper)-ticks(band.lower))*1024n<=ticks(extra))
    const replay=b=>replayDrift(graph,base,candidate,copy(b))
    assert.deepEqual(replay(band),band)
    assert.throws(()=>replay({...band,upper:band.lower}),/unverified upper/)
    assert.throws(()=>replay({...band,lower:band.upper}),/invalid lower witness/)
    const broken=copy(proof)
    // Preserve the combinatorics, edge directions and all tangent labels.
    // A forged extra displacement must fail the independent recalculation.
    broken.result.drift.extra.exponent--
    assert.throws(()=>replaySweep(raw,graph,broken),/sweep evidence mismatch/)
  })
