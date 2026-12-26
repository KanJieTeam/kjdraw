import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {suites} from './algebraic-audit-suites.mjs'
import {auditRecovery,replayRecovery} from './algebraic-audit-recovery.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {classifyContact} from './algebraic-audit-round-contact.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {projectionStudy} from './algebraic-audit-round-summary.mjs'

async function record(suite,id) {
  const {raw}=[...suites[suite][0]()].find(r=>r.id===id)
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  return {suite,id,raw,graph}
}

async function example(suite,id) {
  const {raw,graph}=await record(suite,id)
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

test('fixed-position tangent obstructions are counted only for selected embeddings',async()=>{
  const study=projectionStudy({recovery:true,repair:true})
  for (const [suite,id] of [['circles','shells'],['circles','shells-seam'],
    ['analytic','tangencies/oblique-0/0']]) {
    const row=await record(suite,id)
    study.add(row,auditNetwork(row.raw,row.graph))
  }
  const {repair,recovery,refused}=study.summary()
  assert.equal(refused,3)
  assert.ok(Object.values(repair.networks).every(n=>n===0))
  assert.equal(recovery.counts.certified,1)
  assert.equal(recovery.wider.certified,2)
  const selected=recovery.selectedPositionRepair
  assert.deepEqual(selected.networks,{unchanged:1,adjacent:0,wider:0,unresolved:0,impossible:2})
  assert.deepEqual(selected.reasons,{'fixed line':1,'irrational chord ratio':1})
  assert.equal(selected.embedding.certified,1)
})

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

test('a translated micro-gap can keep both semicircles tangent by separating x alone',async()=>{
  for (const suffix of ['','/reverse']) {
    const {proof,graph,reject}=await example('angles','angle/support/large/micro-gap'+suffix)
    const {result,base,assignment,bulges}=proof
    assert.equal(result.status,'certified')
    assert.equal(result.tangents,'preserved')
    assert.deepEqual(bulges,base.bulges)
    assert.deepEqual(bulges.map(Math.abs),[1,1])
    // The two distinct right tips and the common left tip are collinear.
    // Both outgoing tangent lines at the common tip are vertical. Their
    // half-circles lie on opposite sides of the horizontal diameter.
    const pts=assignment.points
    assert.ok(pts.every(p=>p[1]===1e9))
    assert.equal(pts[0][0],-2e9)
    assert.equal(Math.abs(pts[1][0]-pts[2][0]),Number.MIN_VALUE)
    assert.equal(graph.edges.filter(e=>e.from===0 || e.to===0).length,2)
    assert.deepEqual(result.drift.extra,{mantissa:'1',exponent:-1074})
    reject(p=>p.result.drift.extra={mantissa:'0',exponent:0})
  }
})

test('shrinking the inner cap keeps the outer tips tangent at fixed coordinates',async()=>{
  for (const suffix of ['','/reverse']) {
    const {graph,proof,reject}=await example('angles','angle/contact/subulp/y/in/-1/disk'+suffix)
    const {result,base,assignment,bulges}=proof
    assert.equal(result.status,'certified')
    assert.equal(result.fixed,'certified')
    assert.equal(result.tangents,'preserved')
    assert.deepEqual([result.moved,result.changed],[0,1])
    assert.deepEqual(assignment.points,base.points)
    assert.deepEqual(base.bulges.map(Math.abs),[1,1,1])
    assert.throws(()=>auditRoundedEmbedding(graph,base),/rounded non-vertex contact/)
    const u=2**-23,O=2**29
    const inner=graph.edges.findIndex(e=>graph.sources[e.uses[0].source].radius<u)
    const outer=graph.edges.findIndex(e=>e.uses.length===2)
    assert.ok(inner>=0 && outer>=0 && inner!==outer)
    const expected=base.bulges.slice()
    expected[inner]*=1-2**-53
    assert.deepEqual(bulges,expected)
    const {from,to}=graph.edges[inner]
    const tips=[from,to].map(i=>base.points[i].map(x=>(x-O)/u))
    assert.deepEqual(tips.sort((a,b)=>a[0]-b[0]),[[-1,1],[1,1]])
    // Enlarging only the upper outer arc clears the same contact but
    // changes its endpoint tangent since 1-k^2 is then nonzero. The
    // other outer half still has a vertical tangent at both ends.
    const alternative=base.bulges.slice()
    alternative[outer]*=1+2**-52
    auditRoundedEmbedding(graph,{points:base.points,bulges:alternative})
    reject(p=>p.bulges=alternative)
    reject(p=>p.bulges=p.base.bulges)
    reject(p=>p.result.tangents='changed')
  }
})

test('alternate diameters preserve strict containment and original parallel pairs',async()=>{
  const O=99_000_000,step=2**-26
  for (const suffix of ['','/reverse']) {
    const {graph,proof}=await example('circles','inner-y-gap'+suffix)
    const {result,assignment,bulges}=proof
    assert.equal(result.tangents,'preserved')
    assert.equal(result.status,'certified')
    assert.deepEqual(bulges.map(Math.abs),[1,1,1,1])
    // In doubled local coordinates the center is the sum of the tips
    // and the radius is the distance between them. Compare R>r+d by
    // squaring only after checking the sign of the remaining budget.
    const local=assignment.points.map(p=>p.map(x=>(x-O)/step))
    const circles=graph.sources.map((_,source)=>{
      const [{from,to},back]=graph.edges.filter(e=>e.uses[0].source===source)
      assert.equal(back.from,to)
      assert.equal(back.to,from)
      const [x,y]=local[from],[u,v]=local[to]
      return {x:x+u,y:y+v,r:(x-u)**2+(y-v)**2}
    }).sort((a,b)=>a.r-b.r)
    const [a,b]=circles,d=(a.x-b.x)**2+(a.y-b.y)**2
    const budget=b.r-a.r-d
    assert.ok(budget>0 && budget**2>4*a.r*d)
  }
})
