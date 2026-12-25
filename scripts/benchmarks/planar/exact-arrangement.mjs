import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {certifyPlanarBoolean,computePlanarContours} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import {arrangementCases} from './arrangement-cases.mjs'

// Same constructions as arrangement.mjs, with a strictly stronger question.
// A rounded answer can satisfy the CGAL tolerance and still differ as a set.
const root=new URL('../../../packages/kjdraw-sdk/src/',import.meta.url)
const identity=()=>Object.fromEntries(['assets/kjcontour.wasm','geometry/contour-wasm.js','geometry/planar-certificate.js',
  'geometry/arc-certificate.js','planar-contours.js'].map(p=>[p,createHash('sha256').update(readFileSync(new URL(p,root))).digest('hex')]))
const hashes=identity()
const ring=vertices=>({closed:true,vertices:vertices.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
const summary={verified_exact:0,unverified:0,refused:0,acceptedForgery:0}
const fixtures=[...arrangementCases()]
const fixturesSha256=createHash("sha256").update(fixtures.map(f=>JSON.stringify(f.request)+"\n").join("")).digest("hex")
const rows=[]
for (const {request:{id,operation,tolerance,contours},family} of fixtures) {
  const req={operation,tolerance,contours:contours.map(ring)}
  let result
  try { result=await computePlanarContours(req) }
  catch (error) {
    if (error.details?.status!=='refused' && !error.message.startsWith('Contour operation refused:')) throw error
    summary.refused++
    rows.push({id,family,refusal:error.message})
    continue
  }
  const proof=certifyPlanarBoolean(req,result.contours)
  summary[proof.status]++
  const wrong=structuredClone(result.contours.length ? result.contours : [req.contours[0]])
  for (const r of wrong) for (const v of r.vertices) v.point[0]+=1/64
  const control=certifyPlanarBoolean(req,wrong).status
  if (control==='verified_exact') summary.acceptedForgery++
  rows.push({id,family,proof,control})
}
assert.deepEqual(identity(),hashes)
assert.equal(rows.length,1968)
console.log(summary,{withAreaEnclosure:rows.filter(r=>r.proof?.differenceArea).length})
if (process.argv[2]) writeFileSync(process.argv[2],JSON.stringify({
  schema:'kjdraw.exact-arrangement.v1',node:process.version,hashes,fixturesSha256,summary,rows,
})+'\n',{flag:'wx'})
assert.equal(summary.acceptedForgery,0)
