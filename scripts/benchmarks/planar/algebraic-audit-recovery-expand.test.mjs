import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {suites} from './algebraic-audit-suites.mjs'
import {auditExpansion,replayExpansion} from './algebraic-audit-recovery-expand.mjs'

async function example(raw) {
  const request=raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a))
  const graph=await computeAlgebraicNetwork(request)
  const proof=JSON.parse(JSON.stringify(auditExpansion(raw,graph)))
  const replay=p=>replayExpansion(raw,graph,p)
  const reject=edit=>{
    const p=structuredClone(proof)
    edit(p)
    assert.throws(()=>replay(p))
  }
  assert.equal(proof.oneStep.result.status,'crowded')
  assert.deepEqual(replay(proof),proof)
  return {proof,replay,reject}
}

test('capacity and nesting give sharp radii for all eight one-cell shell networks',async()=>{
  let count=0
  for (const {id,raw} of suites.circles[0]()) if (id.startsWith('shells')) {
    const {proof,replay,reject}=await example(raw)
    const {oneStep,candidate,result}=proof
    const axes=raw.filter(Array.isArray).length,radius=axes?3:2
    assert.deepEqual([result.capacity,result.lower,result.upper],[2,radius,radius])
    assert.deepEqual(candidate.bulges,oneStep.base.bulges)
    assert.equal(result.tangents,axes?'changed':'preserved')
    if (axes) {
      assert.equal(result.shells.lower,3)
      assert.equal(result.shells.counts.at(-1),0)
      reject(p=>p.result.shells.counts.pop())
      reject(p=>p.result.lower=p.result.capacity)
    } else {
      assert.equal(result.shells,null)
      // Invert the drawing through the common center by a half-turn.
      // The alternative has the same distance and rank bounds.
      const other=structuredClone(proof)
      other.candidate.points=other.candidate.points.map((point,i)=>
        point.map((x,j)=>2*oneStep.base.points[i][j]-x))
      assert.notDeepEqual(other.candidate.points,candidate.points)
      assert.deepEqual(replay(other),other)
      reject(p=>p.candidate.points[0]=p.candidate.points[1])
      reject(p=>p.candidate.bulges[0]*=-1)
      reject(p=>p.result.drift.extra.exponent++)
      reject(p=>p.result.upper=1)
      reject(p=>p.oneStep.assignment.vertices.length=9)
    }
    count++
  }
  assert.equal(count,8)
})

test('the chain radii are minimal even allowing arbitrary edges between the images',
  {skip:process.env.KJDRAW_SLOW_ANGLE_AUDIT!=='1'},async()=>{
    let count=0
    for (const {id,raw} of suites.pressure[0]()) if (id==='micro' || id==='ulp') {
      const {oneStep,candidate,result}=(await example(raw)).proof
      const n=id==='micro'?49:129,r=id==='micro'?3:6
      assert.equal(oneStep.base.points.length,n)
      assert.equal(new Set(oneStep.base.points.map(p=>p.join())).size,1)
      assert.ok((2*r-1)**2<n && n<=(2*r+1)**2)
      assert.deepEqual([result.capacity,result.lower,result.upper],[r,r,r])
      assert.equal(result.shells,null)
      assert.deepEqual(candidate.bulges,oneStep.base.bulges)
      assert.equal(result.topology.vertices,n)
      assert.equal(result.topology.edges,n-1)
      assert.equal(result.topology.components,1)
      count++
    }
    assert.equal(count,2)
  })
