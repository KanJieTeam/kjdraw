// General circle, cap and strip cuts. CGAL checks geometry within the
// stated tolerance. The separate exact set checker is scored independently.
import {computePlanarContours,certifyPlanarBoolean} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import {judge} from './mixed-check.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

assert.equal(process.argv.length,3,'node scripts/benchmarks/planar/major-cuts.mjs NEW.json')
const sha=value=>createHash('sha256').update(value).digest('hex')
const bytes=readFileSync('packages/kjdraw-sdk/src/assets/kjcontour.wasm')
const oracle=process.env.KJDRAW_CGAL
assert(oracle,'Set KJDRAW_CGAL to the standalone CGAL executable')
const oracleSha256=sha(readFileSync(oracle))
const ring=v=>({closed:true,vertices:v.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
const data=[]
for(let k of [2,3,4,8,16,32,64,128]){
 const x=2*k,r=k*k+1,h=k*k-1,A=[[-x,h,k],[x,h,0]]
 for(let [dx,dy] of [[1,0],[1,1],[2,-1],[r,1],[r-1,-2],[0,-r],[0,r],[2*r-1,0],[2*r-2,1],[2*r-2**-20,0]]){
  for(let [j,B] of [
   [[dx-r,dy,1],[dx+r,dy,1]],
   A.map(([a,b,t])=>[dx+a,dy+b,t]),
   A.map(([a,b,t])=>[dx-b,dy+a,t]),
   A.map(([a,b,t])=>[dx-a,dy-b,t]),
   [[dx-4,dy+3,2],[dx+4,dy+3,0]],
   [[dx-2*r,dy+1,0],[dx+2*r,dy+1,0],[dx+2*r,dy+2,0],[dx-2*r,dy+2,0]]
  ].entries()){
   for(let operation of ['union','intersection','difference'])data.push({id:[k,dx,dy,j,operation].join('/'),operation,contours:[A,B],tolerance:1e-7})
  }
 }
}

const input=data.map(q=>JSON.stringify(q)+'\n').join('')
const child=spawnSync(oracle,[],{input,encoding:'utf8',maxBuffer:32e6,timeout:120000,windowsHide:true})
if(child.error)throw child.error
assert.equal(child.status,0,child.stderr)
assert.equal(sha(readFileSync(oracle)),oracleSha256)
const refs=child.stdout.trim().split(/\r?\n/).map(JSON.parse)
assert.equal(data.length,1440)
assert.equal(refs.length,data.length)
const rows=[],summary={verified_checked:0,refused:0,mismatch:0}
let exact=0
for(const [idx,q] of data.entries()){
  const {id,operation,contours,tolerance}=q,ref=refs[idx]
  assert.equal(ref.id,id)
  assert.equal(ref.ok,true,id)
  const request={operation,contours:contours.map(ring),tolerance}
  const row={request:q,reference:ref}
  try{
    const o=await computePlanarContours(request,{wasmBytes:bytes})
    row.output={area:o.area,contours:o.contours.map(c=>({hole:c.hole,
      vertices:c.vertices.map(v=>[...v.point.slice(0,2),v.bulge??0])}))}
    row.certificate=certifyPlanarBoolean(request,o.contours)
    row.comparison=judge(q,ref,row.output,()=>row.certificate)
    assert(!row.comparison.errors.oracle,id+' '+row.comparison.errors.oracle)
    // A bounded set discrepancy can be consistent with a tolerance
    // check. Structural failures always invalidate a sampled match.
    const valid=row.certificate.status==='verified_exact'||row.certificate.reason==='cell-disagreement'
    row.status=!valid||Object.keys(row.comparison.errors).length?'mismatch':'verified_checked'
    if(row.status==='verified_checked' && row.certificate.status==='verified_exact')exact++
  }catch(e){
    if(e.details?.status!=='refused'&&!e.message.startsWith('Contour operation refused:'))throw e
    row.status='refused'
    row.reason=e.message
  }
  summary[row.status]++
  rows.push(row)
}
const report={schema:'kjdraw.geometry.major-cuts.v1',wasmSha256:sha(bytes),oracleSha256,
  fixturesSha256:sha(input),summary,exact,rows}
writeFileSync(process.argv[2],JSON.stringify(report)+'\n',{flag:'wx'})
console.log({summary,exact})
if(summary.verified_checked!==data.length)process.exitCode=1
