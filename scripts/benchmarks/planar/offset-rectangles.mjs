// Extra rectangular cases generalize the square directions corpus. No
// filtering by engine success and no early exit on a refused construction.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {measuredArea} from './identities.mjs'
import {certifyNested} from './offset-clearance.mjs'
import {runContourWasm} from '../../../packages/kjdraw-sdk/src/geometry/contour-wasm.js'

function* nested() {
  let seq=0
  const directions=[[3,4,5],[4,-3,5],[5,12,13],[-12,5,13],[8,-15,17],
    [20,21,29],[7,24,25],[5,0,5],[0,-5,5],[-13,0,13]]
  for(const [u,v,h] of directions)
  for(const origin of [99e6,181e6,19e6])
  for(const n of [2,3,4,5,6,7])
  for(const sign of [-1,1])
  for(let t=0;t<7;t++){
    const distance=sign*(h-2**(Math.floor(Math.log2(h))-52))
    const boxes=[[0,0,3+(t*7+seq)%11,3+(t*5+seq)%23]]
    for(let i=1;i<n;i++){
      const [a,b,c,d]=boxes.at(-1)
      boxes.push([a-2,b-2-i%3,c+2+(i+t)%4,d+2+(i+seq)%5])
    }
    const contours=boxes.reverse().map(([a,b,c,d],i)=>{
      const p=[[a,b],[c,b],[c,d],[a,d]].map(([x,y])=>[origin+u*x-v*y,-origin+v*x+u*y,0])
      if(i%2)p.reverse()
      const k=(seq+i)%4
      return [...p.slice(k),...p.slice(0,k)]
    })
    yield {id:seq++,origin,u,v,request:{operation:'offset',distance,contours,tolerance:1e-7}}
  }
}

const wasm=new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url)
const digest=()=>createHash('sha256').update(readFileSync(wasm)).digest('hex')
const wasmSha256=digest(), rows=[], critical=[]
const summary={checked:0,refused:0,unproven:0}
const point=([x,y,bulge])=>({point:[x,y,0],bulge})
const world=process.argv[3]==='--world'
const eccentric=process.argv[3]==='--eccentric'
const strict=world || eccentric
const fixtures=strict ? JSON.parse(execFileSync(process.env.KJDRAW_PYTHON || 'python',
  ['-B',fileURLToPath(new URL('./offset-grid.py',import.meta.url)),process.argv[3]],
  {encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024})).map((r,id)=>({...r,id})) : nested()
for(const row of fixtures){
  const {request}=row
  rows.push(row)
  try{
    // Keep the reference order for integration and shuffle the engine input.
    const contours=eccentric ? [...request.contours.slice(2).reverse(),...request.contours.slice(0,2)] : request.contours
    const out=await runContourWasm({...request,contours})
    const rings=out.contours.map(p=>({...p,closed:true,vertices:p.vertices.map(point)}))
    assert.equal(rings.length,request.contours.length)
    row.pairs=certifyNested(rings)
    // The closed-form parallel body area of each ideal rectangle
    // supplies a separate check, including in the widening cases.
    let expected=0, budget=0
    for (const [i,[a,b,c]] of request.contours.entries()) {
      const side=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])
      const w=side(a,b), h=side(b,c), sign=i%2?-1:1, d=sign*request.distance
      const area=d>0 ? w*h+2*d*(w+h)+Math.PI*d*d : (w+2*d)*(h+2*d)
      const perimeter=2*(w+h)+(d>0 ? 2*Math.PI*d : 8*d)
      const e=request.tolerance
      budget+=perimeter*e+Math.PI*e*e+64*Number.EPSILON*area
      expected+=sign*area
    }
    const integrated=rings.reduce((sum,r)=>sum+measuredArea(r.vertices),0)
    row.areaError=Math.max(Math.abs(out.area-expected),Math.abs(integrated-expected))
    row.areaBudget=budget
    assert.ok(row.areaError<=budget,'parallel body area bound')
    // With two rings and positive distance, the gap widens. These cases
    // use ordinary offsets and get only the separate BigInt nesting test.
    if (rings.length!==2 || request.distance<0) {
      assert.ok(Number.isFinite(out.validation?.maxTranslationError))
      critical.push([{...request,contours:request.contours.map(v=>({vertices:v.map(point)}))},out])
    }
    row.status='checked'
  }catch(e){
    row.reason=e.message
    row.status=e.message.startsWith('Contour operation refused:')?'refused':'unproven'
  }
  summary[row.status]++
}
assert.equal(rows.length,world ? 1100 : eccentric ? 120 : 2520)
assert.equal(digest(),wasmSha256)
const measured=rows.filter(r=>r.status==='checked')
const area={aboveAbsoluteAreaTarget:measured.filter(r=>r.areaError>1e-7).length,
  maxError:Math.max(0,...measured.map(r=>r.areaError)),maxBudgetFraction:Math.max(0,...measured.map(r=>r.areaError/r.areaBudget))}
if(strict){
  summary.areaMismatch=area.aboveAbsoluteAreaTarget
  summary.checked-=summary.areaMismatch
  for(const row of measured) if(row.areaError>1e-7)row.status='areaMismatch'
}
console.log(summary,area)
const geometry=JSON.parse(execFileSync(process.env.KJDRAW_PYTHON || 'python',
  ['-B',fileURLToPath(new URL('./offset-grid.py',import.meta.url))],
  {input:JSON.stringify(critical),encoding:'utf8',windowsHide:true}))
assert.equal(geometry.checked,critical.length)
assert.equal(digest(),wasmSha256)
console.log(geometry)
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({
  schema:'kjdraw.rectangular-clearance.v1',world,eccentric,wasmSha256,summary,geometry,area,rows,
})+'\n',{flag:'wx'})
if(summary.refused || summary.unproven || (strict && area.aboveAbsoluteAreaTarget))process.exitCode=1
