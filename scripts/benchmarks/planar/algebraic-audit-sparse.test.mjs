import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyDisks} from './algebraic-audit-disk-proof.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {verifyOrder} from './algebraic-audit-order-proof.mjs'
import {verifyRotation} from './algebraic-audit-rotation-proof.mjs'
import {verifySections} from './algebraic-audit-section-proof.mjs'
import {verifyCorrespondence} from './algebraic-audit-correspondence-proof.mjs'

const sparse={sparse:true}
async function subject(raw) {
  const input=raw.map(r=>Array.isArray(r)
    ? {start:[r[0],r[1],0],end:[r[3],r[4],0],bulge:r[2]} : r)
  return JSON.parse(JSON.stringify(await computeAlgebraicNetwork(input)))
}
function check(raw,g) {
  const proof=auditNetwork(raw,g,sparse)
  verifyDisks(proof.angles)
  verifyDisplacement(raw,g,proof)
  verifyOrder(raw,g,proof)
  verifyRotation(raw,g,proof)
  verifySections(raw,g,proof)
  verifyCorrespondence(raw,g,proof)
  return proof
}
const disk=(x,y,radius=1)=>({center:[x,y,0],radius,clockwise:false})
const chain=(n,y)=>[...Array.from({length:n},(_,i)=>disk(2*i,0)),[-2,y,0,2*n,y]]

// All inputs are synthetic. Adjacent disks touch at existing horizontal
// seams. Each line hit adds one vertex and splits two edges.
test('a one-ULP line shift resolves zero, one or two hits per circle',async()=>{
  const n=512
  for (const [y,m] of [[1+2**-52,0],[1,1],[1-2**-53,2]]) {
    const raw=chain(n,y),g=await subject(raw)
    assert.throws(()=>auditNetwork(raw,g),/network shape or size/)
    const proof=check(raw,g)
    assert.deepEqual([proof.vertices,proof.edges,g.faces.length],
      [(m+1)*n+3,2*(m+1)*n+1,(m+1)*n+Number(!m)])
    assert.equal(proof.contacts,n-1+m*n)
    assert.equal(proof.tangencies,n-1+Number(m===1)*n)
    assert.deepEqual(proof.sweep,{axis:'x',overlaps:2*n-1,candidates:n-1+Number(m>0)*n})
  }
})

test('vertical chain checks tangent seams and co-circular reversed uses',async()=>{
  const n=320
  const raw=Array.from({length:n},(_,i)=>disk(0,2*i))
  raw.push([1,-2,0,1,2*n])
  for (let i=0;i<n;i+=16) {
    raw.push([-1,2*i,-1,1,2*i])
    raw.push({...disk(0,2*i),startAngle:0,endAngle:Math.PI/2})
  }
  const g=await subject(raw)
  assert.throws(()=>auditNetwork(raw,g),/incidence budget/)
  const p=check(raw,g)
  assert.equal(p.sweep.axis,'y')
  assert.equal(p.sweep.candidates,2*n-1)
  assert.equal(p.supports,n+1)
  assert.equal(p.tangencies,2*n-1)
  assert.deepEqual([p.vertices,p.edges,g.faces.length],[3*n+1,5*n-1,2*n])
  assert.equal(p.uses,p.edges+3*(n/16))
})

test('rewriting both ends of a disjoint line cannot hide missing cuts',async()=>{
  const raw=chain(256,1+2**-52),g=await subject(raw)
  assert.equal(g.exponent,-52)
  const line=g.edges.find(e=>e.uses[0].source===raw.length-1)
  for (const y of [1,1-2**-53]) {
    const shifted=chain(256,y),probe=structuredClone(g)
    const source=probe.sources.at(-1)
    source.start[1]=source.end[1]=y
    for (const id of [line.from,line.to]) {
      const p=probe.points[id]
      p.x=String(2n*BigInt(p.x))
      p.y=String(BigInt(y*2**53))
      p.w='2'
    }
    assert.throws(()=>auditNetwork(shifted,probe,sparse),/missing cross-support contact/)
  }
})

test('sparse mode retains strict limits on dense projections',async()=>{
  const raw=Array.from({length:513},(_,i)=>disk(0,0,i+1))
  const g=await subject(raw)
  assert.throws(()=>auditNetwork(raw,g,sparse),/sparse sweep budget/)
  assert.throws(()=>auditNetwork(raw,g,{sparse:'true'}),/invalid sparse mode/)
  assert.throws(()=>auditNetwork(raw,{...g,points:Array(3000).fill(g.points[0])},sparse),/incidence budget/)
})

test('coincident uses reach the sparse input cap without inventing intersections',async()=>{
  const raw=Array.from({length:4096},()=>[0,0,0,1,0])
  const g=await subject(raw)
  const p=check(raw,g)
  assert.deepEqual([p.uses,p.vertices,p.edges,p.sweep.candidates],[4096,2,1,0])
  const extra=[...raw,raw[0]]
  g.sources.push(g.sources[0])
  assert.throws(()=>auditNetwork(extra,g,sparse),/network shape or size/)
})

test('sparse and exhaustive modes give identical angular and face evidence',async()=>{
  const raw=chain(12,1)
  raw.push({...disk(0,0),startAngle:0.1,endAngle:2.8},[1,0,1,-1,0],[-1,0,-1,1,0])
  const g=await subject(raw)
  const {sweep,...proof}=check(raw,g)
  assert.ok(sweep.candidates<proof.pairs)
  assert.deepEqual(proof,auditNetwork(raw,g))
})
