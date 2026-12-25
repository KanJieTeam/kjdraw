// Run with node pinch-cycles.mjs <new output.json> [repo root] [WASM path].
// Only the SDK and local WASM asset are required. No reference engine is
// invoked. Every analytic reference is independently checked before comparison.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const root=resolve(process.argv[3]||'.')
const sdk=resolve(root,'packages/kjdraw-sdk/src')
const {computePlanarContours,certifyPlanarBoolean}=await import(pathToFileURL(resolve(sdk,'index.js')))
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const wasm=resolve(sdk,'assets/kjcontour.wasm'), wasmSha256=sha(wasm)
assert.ok(process.argv[2],'Supply a new output filename')
const wasmBytes=process.argv[4]?readFileSync(process.argv[4]):undefined
const actualSha=wasmBytes?createHash('sha256').update(wasmBytes).digest('hex'):wasmSha256
const cases=[]
function add(name,operation,a,b,outs,holes=0,reference) {
  cases.push({name,operation,a,b,outs,holes,reference})
}
const box=(l,b,r,t)=>[[l,b,0],[r,b,0],[r,t,0],[l,t,0]]
const reverse=p=>p.map((_,i)=>{
 const j=p.length-1-i
 return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
})
const ring=p=>({closed:true,vertices:p.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
for(const k of [.5,.25,.125,.0625,2**-7,2**-8]){
 const x=1-k*k,h=2*k
 for(const n of [2,3,5]){
  const centers=Array.from({length:n},(_,j)=>4*j)
  const L=-2,R=4*n-2
  const top=centers.slice().reverse().flatMap(t=>[[t+x,5-h,k],[t,5,k],[t-x,5-h,0]])
  const bottom=centers.flatMap(t=>[[t-x,-5+h,k],[t,-5,k],[t+x,-5+h,0]])
  const plate=[[L,-2,0],[R,-2,0],[R,5-h,0],...top,[L,5-h,0]]
  const slab=box(L,5,R,8)
  const outer=box(L-1,-5,R+1,5)
  const filling=[[L,-5+h,0],...bottom,[R,-5+h,0],[R,5-h,0],...top,[L,5-h,0]]
  const prefix=k+'x'+n
  add('touch-slab-'+prefix,'union',plate,slab,2,0,[plate,slab])
  add('touch-slab-'+prefix,'intersection',plate,slab,0,0,[])
  add('touch-slab-'+prefix,'difference',plate,slab,1,0,[plate])
  add('two-sided-'+prefix,'union',outer,filling,1,0,[outer])
  add('two-sided-'+prefix,'intersection',outer,filling,1,0,[filling])
  // 2n distinct tangencies around the inside strip separate 2n
  // components: n-1 above, n-1 below and one at either end.
  const above=centers.slice(0,-1).map(t=>[[t,5,-k],[t+x,5-h,0],[t+4-x,5-h,-k],[t+4,5,0]])
  const group=[...above,...above.map(p=>reverse(p.map(([x,y,z])=>[x,-y,-z])))]
  const left=[[L-1,-5,0],[0,-5,-k],[-x,-5+h,0],[L,-5+h,0],[L,5-h,0],[-x,5-h,-k],[0,5,0],[L-1,5,0]]
  group.push(left,reverse(left.map(([x,y,z])=>[4*(n-1)-x,y,-z])))
  add('two-sided-'+prefix,'difference',outer,filling,2*n,0,group)
 }
}
// Compare the directed edge multiset, retaining each bulge and multiplicity.
function edges(rings) {
 return rings.flatMap(({vertices:v})=>v.map((a,j)=>JSON.stringify(
   [a.point.slice(0,2),v[(j+1)%v.length].point.slice(0,2),a.bulge??0]
 ))).sort()
}
const out=[]
assert.equal(cases.length,108)
const tally={}
const transform=(p,i)=>{
 const [m,n,o]=[[1,0,0],[3,4,0],[-4,3,99000000],[1,0,-99000000]][i]
 const q=p.map(([x,y,z])=>{
  const a=m*x-n*y,b=n*x+m*y
  assert.ok(o+a-o===a && -o+b+o===b)
  return [o+a,-o+b,z]
 })
 return q.slice(i%q.length).concat(q.slice(0,i%q.length))
}
for(const i of [0,1,2,3])for(const f of cases){
 const {name,operation,outs,holes}=f
 const input=[f.a,f.b].map((p,j)=>i&(1<<j)?reverse(transform(p,i)):transform(p,i))
 if(i%2&&operation!=='difference')input.reverse()
 const request={operation,contours:input.map(ring),tolerance:1e-7}
 const oracle=f.reference.map(p=>({...ring(transform(p,i)),hole:false}))
 const ref=certifyPlanarBoolean(request,oracle)
 if(ref.status!=='verified_exact')throw new Error(name+' '+operation+' invalid oracle '+JSON.stringify(ref).slice(0,380))
 assert.equal(oracle.length,outs+holes)
 const row={name,operation,i,outs,holes,input,reference:oracle.map(c=>c.vertices.map(v=>[v.point[0],v.point[1],v.bulge]))}
 try{
  const g=await computePlanarContours(request,wasmBytes?{wasmBytes}:{})
  const proof=certifyPlanarBoolean(request,g.contours)
  const h=g.contours.filter(c=>c.hole).length
  // A multi-contact outer/hole pair can cover the exact same cells as
  // several exterior loops. Report a representation discrepancy separately.
  row.status=g.contours.length!==outs+holes||h!==holes?(proof.status==='verified_exact'?'representation':'topology'):proof.status
  row.reason=proof.reason
  row.setStatus=proof.status
  row.outerCount=g.contours.length-h
  row.holeCount=h
  if (name.startsWith('two-sided') && operation==='difference') {
   row.sameDirectedEdges=JSON.stringify(edges(g.contours))===JSON.stringify(edges(oracle))
   if(!row.sameDirectedEdges && proof.status==='verified_exact')row.status='edge-segmentation'
  }
  if(row.status!=='verified_exact')row.g=g
 }catch(e){
  row.status=e.details?.status==='refused'||e.message.startsWith('Contour operation refused:')?'refused':'error'
  row.reason=e.message
 }
 tally[row.status]=(tally[row.status]||0)+1
 out.push(row)
}
if(!wasmBytes)assert.equal(wasmSha256,sha(wasm))
assert.equal(out.length,432)
console.log(actualSha,cases.length,tally)
writeFileSync(process.argv[2],JSON.stringify({schema:"kjdraw.pinch-cycles.v1",node:process.version,wasmSha256:actualSha,scriptSha256:sha(new URL(import.meta.url)),tally,rows:out})+'\n',{flag:'wx'})
if(tally.verified_exact!==out.length)process.exitCode=1
