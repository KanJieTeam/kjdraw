import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {arrangementCases} from './arrangement-cases.mjs'
import {analyze} from './representability.mjs'
import {certifyPlanarBoolean} from '../../../packages/kjdraw-sdk/src/planar-contours.js'

// Isolate corpus and witness checks from the real run manifests.
// The analyzer does not use WASM. This separate test rechecks every
// constructive witness through the public mathematical checker.
const fixtures=[...arrangementCases()]
const inputs=fixtures.map(f=>f.request)
const fixturesSha256=createHash('sha256').update(inputs.map(r=>JSON.stringify(r)+'\n').join('')).digest('hex')
const rows=fixtures.map(({id})=>({id}))
const data={schema:'kjdraw.geometry.arrangement.v1',fixturesSha256,inputs,
  reports:[{name:'kjdraw',wasmSha256:'0'.repeat(64),rows}]}
const exact={schema:'kjdraw.exact-arrangement.v1',fixturesSha256,hashes:{'assets/kjcontour.wasm':'0'.repeat(64)},
  rows:fixtures.map(({family,id,request:{operation:op}})=>{
    const recorded=['quarter-shared','four-events','notch-cross','arc-line-cross','arc-arc-cross',
      'notch-line-cross','arc-line-near-cross','arc-arc-near-cross','notch-line-near-cross'].includes(family)
      || (op==='union' && ['opposite-subarc','comb-touch'].includes(family))
      || (op==='difference' && ['subarc','two-pinches'].includes(family))
      || (op==='intersection' && family==='notch-touch')
    return {id,proof:{status:recorded?'unverified':'verified_exact'}}
  })}

test('the fixed proof families retain their exact root inequalities',()=>{
  const report=analyze(data,exact)
  assert.equal(report.summary.irrational_vertex.total,384)
  assert.equal(report.summary.irrational_sweep.total,80)
  assert.equal(report.summary.simple_ring_sweep.total,16)
  for(const r of report.rows){
    if(r.kind==='exact_witness')continue
    const n=BigInt(r.radicand??r.halfSineSquared.reduce((a,b)=>BigInt(a)*BigInt(b)))
    const t=BigInt(r.floorRoot??r.floorRootProduct)
    assert.ok(t*t<n && n<(t+1n)*(t+1n))
  }
})

test('the exact witnesses preserve complete unsplit touching rings',()=>{
  const ring=vertices=>({closed:true,vertices:vertices.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
  const witnesses=analyze(data,exact).rows.filter(r=>r.kind==='exact_witness')
  assert.equal(witnesses.length,32)
  for(const {id,witness} of witnesses){
    const {operation,tolerance,contours}=inputs.find(r=>r.id===id)
    const req={operation,tolerance,contours:contours.map(ring)}
    const loops=witness.map(c=>({...ring(c.vertices),hole:c.hole}))
    assert.equal(certifyPlanarBoolean(req,loops).status,'verified_exact',id)
    assert.equal(certifyPlanarBoolean(req,loops.slice(0,1)).status,'unverified',id)
  }
})

test('WASM emits the exact touching sets for all frames and windings',async()=>{
  const {computePlanarContours}=await import('../../../packages/kjdraw-sdk/src/planar-contours.js')
  for(const {id,kind} of analyze(data,exact).rows){
    if(kind!=='exact_witness')continue
    const {operation,tolerance,contours}=inputs.find(r=>r.id===id)
    const req={operation,tolerance,contours:contours.map(v=>({closed:true,vertices:v.map(
      ([x,y,bulge])=>({point:[x,y,0],bulge}))}))}
    const out=await computePlanarContours(req)
    assert.equal(out.contours.length,2,id)
    assert.equal(certifyPlanarBoolean(req,out.contours).status,'verified_exact',id)
  }
})
