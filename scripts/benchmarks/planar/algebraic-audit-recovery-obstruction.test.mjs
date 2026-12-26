import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {suites} from './algebraic-audit-suites.mjs'
import {auditRecovery,replayRecovery} from './algebraic-audit-recovery.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {classifyContact} from './algebraic-audit-round-contact.mjs'

async function example(suite,id) {
  const {raw}=[...suites[suite][0]()].find(r=>r.id===id)
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const proof=JSON.parse(JSON.stringify(auditRecovery(raw,graph)))
  const replay=row=>replayRecovery(raw,graph,row)
  const reject=edit=>{
    const copy=structuredClone(proof)
    edit(copy)
    assert.throws(()=>replay(copy))
  }
  assert.deepEqual(replay(proof),proof)
  return {graph,proof,replay,reject}
}

test('a different pair can block every adjacent choice after the first contact is removed',async()=>{
  for (const [n,expected] of [[81,3],[262,9],[345,9],[450,9],[508,3]]) {
    const {graph,proof,replay,reject}=await example('mixedAngles','angle/random/'+n)
    const {base,block,witness,result}=proof
    assert.equal(result.status,'certified')
    assert.ok(result.moved>0)
    assert.equal(result.fixed,'no adjacent')
    assert.equal(block.kind,'adjacent contacts')
    assert.equal(block.rows.length,expected)
    assert.notDeepEqual(new Set(block.edges),new Set(witness.edges))
    // A mere change to which pair is reported first cannot certify
    // all choices. Substitute each submitted hit on its two actual atoms.
    const seen=new Set()
    for (const {bulges,point} of block.rows) {
      const [a,b]=block.edges.map((edge,i)=>{
        const {from,to}=graph.edges[edge]
        return [...base.points[from],bulges[i],...base.points[to]]
      })
      assert.ok(classifyContact(a,b,point).interior.some(Boolean))
      seen.add(bulges.join('/'))
    }
    assert.equal(seen.size,expected)
    const alternative=structuredClone(proof)
    alternative.block.rows.reverse()
    replay(alternative)
    reject(p=>p.block.rows.shift())
    reject(p=>p.block.rows[0]=p.block.rows[1])
    reject(p=>p.block.edges=p.witness.edges)
    reject(p=>p.block.edges[0]=p.block.edges[1])
    reject(p=>p.block.rows.at(-1).point.w='0')
    reject(p=>p.result.fixed='impossible')
    reject(p=>p.result.tangents='preserved')
    reject(p=>p.result.drift.upper.mantissa='0')
  }
})

test('the 69 degree radian-only obstruction survives any bulge change with fixed endpoints',async()=>{
  for (const reverse of [true,false]) {
    const {graph,proof,reject}=await example('degreeCuts','radians/'+reverse)
    const {result,block,witness,base}=proof
    assert.equal(result.fixed,'impossible')
    assert.equal(result.status,'certified')
    assert.equal(result.tangents,'preserved')
    assert.equal(block.kind,'fixed contact')
    const i=witness.atoms.findIndex(a=>a[2]!==0)
    const [x,y,,u,v]=witness.atoms[i],line=witness.atoms[1-i]
    const [a,b,,c,d]=line
    assert.equal(a,c)
    assert.ok([[x,y],[u,v]].some(([X,Y])=>X===a && (Y-b)*(Y-d)<0))
    assert.equal(witness.interior[i],false)
    for (const factor of [1/2,1,2]) {
      const bulges=base.bulges.slice()
      bulges[block.edges[i]]*=factor
      assert.throws(()=>auditRoundedEmbedding(graph,{points:base.points,bulges}),
        /rounded non-vertex contact/)
    }
    reject(p=>p.witness.fixed=false)
    reject(p=>p.block.edges.reverse())
    reject(p=>p.result.fixed='certified')
  }
})
