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
const bandSummary={bounded:0,cells:0,controlsWithinTolerance:0}
// Compare dyadic bounds exactly against the original binary64 tolerance.
function withinBand(band,tolerance) {
  if(!band)return false
  const data=new DataView(new ArrayBuffer(8))
  data.setFloat64(0,tolerance)
  const bits=data.getBigUint64(0)
  const e=Number(bits>>52n)
  assert.ok(e>0 && e<2047)
  const m=(1n<<52n)|(bits&((1n<<52n)-1n))
  const shift=BigInt(band.exponent-e+1075)
  return [band.sourceCoefficient,band.outputCoefficient].every(x=>shift>=0n ? (BigInt(x)<<shift)<=m : BigInt(x)<=(m<<(-shift)))
}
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
  const fake=certifyPlanarBoolean(req,wrong)
  const control=fake.status
  if(withinBand(proof.differenceBand,tolerance)) {
    bandSummary.bounded++
    bandSummary.cells+=proof.differenceArea.cells
  }
  if(withinBand(fake.differenceBand,tolerance))bandSummary.controlsWithinTolerance++
  if (control==='verified_exact') summary.acceptedForgery++
  rows.push({id,family,proof,control})
}
assert.deepEqual(identity(),hashes)
assert.equal(rows.length,1968)
console.log(summary,bandSummary,{withAreaEnclosure:rows.filter(r=>r.proof?.differenceArea).length})
if (process.argv[2]) writeFileSync(process.argv[2],JSON.stringify({
  schema:'kjdraw.exact-arrangement.v1',node:process.version,hashes,fixturesSha256,summary,bandSummary,rows,
})+'\n',{flag:'wx'})
assert.equal(summary.acceptedForgery,0)
assert.equal(bandSummary.controlsWithinTolerance,0)
assert.equal(bandSummary.bounded,summary.unverified)
assert.equal(summary.refused,0)
