// Check relative containment of native rings after one-step changes
// around the collapse threshold. CGAL is only used as an offline oracle.
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {computePlanarContours} from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const [input,dest]=process.argv.slice(2)
const report=JSON.parse(readFileSync(input,'utf8'))
const wasm=new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url)
const exe=process.env.KJDRAW_CGAL
assert.ok(exe && dest,'Set KJDRAW_CGAL and supply the directions report and a new output path')
assert.equal(report.wasmSha256,sha(wasm))
assert.equal(report.schema,'kjdraw.offset-directions.v1')
const oracleSha256=sha(exe)
const jobs=[]
function ccw({vertices:v,hole}) {
  const pts=v.map(({point:[x,y],bulge:k})=>[x,y,k])
  if(!hole)return pts
  return pts.map(([x,y],i)=>[x,y,-pts[(i+pts.length-1)%pts.length][2]]).reverse()
}
const counts={checked:0,refused:0,pairs:0,nonempty:0,unresolved:0}
for(const [i,f] of report.rows.entries()){
  if(f.group==='critical') continue
  if(f.status==='refused'){counts.refused++;continue}
  assert.equal(f.status,'checked')
  const {contours}=await computePlanarContours(f.request)
  assert.equal(contours.length,f.count)
  const sorted=[...contours].sort((a,b)=>Math.abs(b.area)-Math.abs(a.area))
  for(let j=0;j<sorted.length;j++)for(let k=0;k<j;k++){
    const inner=sorted[j],outer=sorted[k]
    // Before contact all rings nest. After contact dilation leaves disjoint
    // holes inside one shell. Erosion leaves pairwise disjoint exteriors.
    const nested=f.group==='below'||(inner.hole && !outer.hole)
    jobs.push({id:[i,j,k].join('-'),operation:nested?'difference':'intersection',
      contours:[ccw(inner),ccw(outer)],tolerance:f.request.tolerance})
  }
  counts.checked++
}
const issues=[]
for(let i=0;i<jobs.length;i+=128){
  const batch=jobs.slice(i,i+128)
  const run=spawnSync(exe,[],{encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024,timeout:120000,
    input:batch.map(j=>JSON.stringify(j)+'\n').join('')})
  assert.equal(run.status,0,run.stderr)
  const rows=run.stdout.trim().split(/\r?\n/).map(x=>JSON.parse(x))
  assert.equal(rows.length,batch.length)
  for(const [j,r] of rows.entries()){
    assert.equal(r.id,batch[j].id)
    counts.pairs++
    if(!r.ok) counts.unresolved++
    else if(r.exteriors===0 && r.holes===0 && r.area===0) continue
    else counts.nonempty++
    issues.push({job:batch[j],result:r})
  }
}
assert.equal(sha(wasm),report.wasmSha256)
assert.equal(sha(exe),oracleSha256)
assert.equal(counts.checked+counts.refused,960)
assert.ok(counts.pairs>0)
console.log(counts)
writeFileSync(dest,JSON.stringify({schema:'kjdraw.direction-topology.v1',wasmSha256:report.wasmSha256,oracleSha256,inputSha256:sha(input),counts,issues})+'\n',{flag:'wx'})
if(issues.length) process.exitCode=1
