// Diagnostic for the 22 axis-aligned world cases. Keep the translation
// separate throughout. The coordinates in this corpus are integers and the
// origin is half-integral, so localization here is exact. This is not a
// world-coordinate response or a portable DXF representation.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {measuredArea} from './identities.mjs'
import {certifyNested} from './offset-clearance.mjs'
import {runContourWasm} from '../../../packages/kjdraw-sdk/src/geometry/contour-wasm.js'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const checker=fileURLToPath(new URL('./offset-grid.py',import.meta.url))
const python=process.env.KJDRAW_PYTHON || 'python'
const rows=JSON.parse(execFileSync(python,['-B',checker,'--world'],{maxBuffer:8*1024*1024})).map((row,id)=>({...row,id}))
const wasm=()=>createHash('sha256').update(readFileSync(new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url))).digest('hex')
assert.equal(process.argv.length,3,'Supply a new report filename')
assert.equal(rows.length,1100)
const digest=wasm()
const results=[],failures=[]
for(const {id,request,origin,u,v} of rows){
 if(!(origin===901000000&&v===0&&u===5))continue
 const src=request.contours[0],centre=[0,1].map(i=>(src[0][i]+src[2][i])/2)
 assert(centre.every(x=>Number.isSafeInteger(2*x)))
 const r={...request,contours:request.contours.map(verts=>verts.map(([x,y,k])=>{
   assert(Number.isSafeInteger(x)&&Number.isSafeInteger(y))
   assert(x-centre[0]+centre[0]===x &&y-centre[1]+centre[1]===y)
   return [x-centre[0],y-centre[1],k]
 }))}
 try {
  const frame=JSON.parse(JSON.stringify({origin:centre,output:await runContourWasm(r)}))
  assert.deepEqual(frame.origin,centre)
  const out=frame.output
  const vertices=vs=>vs.map(([x,y,bulge])=>({point:[x,y,0],bulge}))
  const rings=out.contours.map(c=>({...c,closed:true,vertices:vertices(c.vertices)}))
  assert.equal(rings.length,r.contours.length)
  const cert=certifyNested(rings)
  let goal=0
  for (const [j,[p,q,m]] of r.contours.entries()){
   const a=Math.hypot(p[0]-q[0],p[1]-q[1]),b=Math.hypot(m[0]-q[0],m[1]-q[1])
   const sign=j%2?-1:1,d=r.distance*sign
   goal+=sign*(d>0?a*b+2*d*(a+b)+Math.PI*d*d:(a+2*d)*(b+2*d))
  }
  const err=Math.max(Math.abs(goal-out.area),Math.abs(goal-rings.reduce((s,r)=>s+measuredArea(r.vertices),0)))
  assert(err<=1e-7)
  let unsafeFlatten=false
  try{certifyNested(rings.map(c=>({...c,vertices:c.vertices.map(v=>({...v,point:v.point.map((x,i)=>x+(centre[i]??0))}))})))}
  catch(e){
    if(e.code!=='ERR_ASSERTION' || !e.message.includes('strict containment not certified'))throw e
    unsafeFlatten=true
  }
  results.push({id,err,unsafeFlatten,origin:centre,cert,pair:[{...r,contours:r.contours.map(v=>({vertices:vertices(v)}))},out]})
 } catch(e){failures.push([id,e.message])}
}
assert.equal(wasm(),digest)
const independent=JSON.parse(execFileSync(python,['-B',checker],{
  input:JSON.stringify(results.map(row=>row.pair)),encoding:'utf8',windowsHide:true,
}))
const summary={independent,wasm:digest,ok:results.length,failed:failures.length,unsafeFlatten:results.filter(x=>x.unsafeFlatten).length,maxErr:Math.max(...results.map(x=>x.err))}
console.log(summary,failures.slice(0,5))
writeFileSync(process.argv[2],JSON.stringify({summary,results,failures}),{flag:'wx'})
assert.equal(summary.ok,22)
assert.equal(summary.failed,0)
assert.equal(independent.checked,22)
assert.equal(independent.strictPairs,82)
assert.equal(summary.unsafeFlatten,22)
