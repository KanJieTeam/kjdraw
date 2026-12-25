// Run exact certification against native results and translated negative controls.
import {localizationCases} from './localization.mjs'
import {computePlanarContours,certifyPlanarBoolean} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

function * cases() {
  for (const {request,id} of localizationCases()) {
    if (request.operation === 'offset') continue
    const contours=request.contours.map(v=>({closed:true,vertices:v.map(point=>({point}))}))
    yield {id,family:'linear',request:{...request,contours}}
  }
  for (const origin of [0,99e6,-99e6,9e8,-9e8]) {
    for (const scale of [0.25,1,8,128]) {
      const disk=(x,r)=>({closed:true,vertices:[x-r,x+r].map(u=>({point:[origin+u*scale,0,0],bulge:1}))})
      for(const x of [0,1,3,7,9]) for (const operation of ['difference','intersection','union']) {
        yield {id:[origin,scale,x,operation].join('/'),family:'disk',
          request:{operation,contours:[disk(0,5),disk(x,2)]}}
      }
    }
  }
}

const hash=file=>createHash('sha256').update(readFileSync(new URL('../../../packages/kjdraw-sdk/src/'+file,import.meta.url))).digest('hex')
const identity=()=>[hash('assets/kjcontour.wasm'),hash('geometry/planar-certificate.js'),hash('geometry/arc-certificate.js'),hash('planar-contours.js')]
const before=identity()
const rows=[],summary={}
for (const {id,family,request} of cases()) {
  const counts=summary[family]??={exact:0,unverified:0,refused:0,acceptedForgery:0}
  let out
  try { out=await computePlanarContours(request) }
  catch(err) {
    if (err.details?.status!=='refused' && !err.message.startsWith('Contour operation refused:')) throw err
    counts.refused++
    rows.push({id,refusal:err.message})
    continue
  }
  const proof=certifyPlanarBoolean(request,out.contours)
  if (proof.status==='verified_exact') counts.exact++
  else counts.unverified++
  const forged=structuredClone(out.contours.length ? out.contours : [request.contours[0]])
  for(const ring of forged) for(const vertex of ring.vertices) vertex.point[1]+=1/64
  const invalid=certifyPlanarBoolean(request,forged)
  if(invalid.status==='verified_exact') counts.acceptedForgery++
  rows.push({id,proof,control:invalid.status})
}
assert.deepEqual(before,identity())
assert.equal(rows.length,6300)
console.table(summary)
if (process.argv[2]) writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.exact-boolean.v1',node:process.version,hashes:before,summary,rows})+'\n',{flag:'wx'})
if (Object.values(summary).some(r=>r.refused || r.unverified || r.acceptedForgery)) process.exitCode=1
