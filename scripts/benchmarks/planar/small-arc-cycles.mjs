// Run with node small-arc-cycles.mjs <new output.json> [repo root] [WASM path].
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
const clips=process.env.KJDRAW_DISK_CLIPS==='1'
const cases=[]
function add(name,operation,a,b,outs,holes=0,reference) {
  cases.push({name,operation,a,b,outs,holes,reference})
}
const circle=(x,y,r)=>[[x-r,y,1],[x+r,y,1]]
const reverse=p=>p.map((_,i)=>{
 const j=p.length-1-i
 return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
})
const ring=p=>({closed:true,vertices:p.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
if(clips){
  const box=(l,b,r,t)=>[[l,b,0],[r,b,0],[r,t,0],[l,t,0]]
  for(const k of [.5,.25,.125,.0625,2**-7,2**-8]){
   // From the top vertex to each endpoint the chord is (+/-x,-h)
   // with bulge magnitude k. The two halves have the same circle.
   const x=1-k*k,h=2*k,r=(1+k*k)**2/(4*k),c=x/h
   const upper=[[-x,-h,0],[x,-h,k],[0,0,k]]
   const lower=[[-x,-h,c],[x,-h,0]]
   const tri=[[-x,-h,c],[x,-h,k],[0,0,k]]
   const horizontal=circle(0,-r,r),vertical=[[0,0,1],[0,-2*r,1]]
   const cutter=box(-2*r,-h,2*r,r)
   for(const [label,a] of [['H',horizontal],['V',vertical],['3',tri]]) {
    add('disk-cut-'+label+'-'+k,'intersection',a,cutter,1,0,[upper])
    add('disk-bottom-'+label+'-'+k,'difference',a,cutter,1,0,[lower])
    add('disk-less-cap-'+label+'-'+k,'difference',a,upper,1,0,[lower])
    add('cap-subset-'+label+'-'+k,'intersection',a,upper,1,0,[upper])
    for(const op of ['union','intersection','difference']){
     add('same-carrier-'+label+'-'+k,op,a,tri,op==='difference'?0:1,0,op==='difference'?[]:[horizontal])
    }
   }
   add('join-split-'+k,'union',upper,lower,1,0,[tri])
  }
}else for(const a of [1/2,1/4,1/8,3/8,1/16,3/16,5/16,7/16,1/32,9/32,15/32]){
  const b=1-a,c=1-a*b,d=[2,4,8,16,32,64].find(j=>Number.isInteger(a*j))
  const s=2**Math.max(0,8*Math.log2(d)-24),r=s*(1+a*a)**2*(1+b*b)**2
  // The three positive bulges sum to one full turn because
  // atan(a)+atan(b)+atan((1-ab)/(a+b)) = pi/2.
  const l=[-4*a*(1-a*a)*(1+b*b)**2*s,-8*a*a*(1+b*b)**2*s]
  const z=[4*b*(1-b*b)*(1+a*a)**2*s,-8*b*b*(1+a*a)**2*s]
  const A=[[...l,c],[...z,b],[0,0,a]]
  const cap=[[...l,0],[...z,b],[0,0,a]]
  const low=[[...l,c],[...z,0]]
  const h=circle(0,-r,r),v=[[0,0,1],[0,-2*r,1]]
  const turn=A.map(([x,y,t])=>[-y-r,x-r,t])
  const back=A.map(([x,y,t])=>[-x,-y-2*r,t])
  const mirror=reverse(A.map(([x,y,t])=>[-x,y,-t]))
  for(const [label,B] of [['h',h],['v',v],['turn',turn],['back',back],['mirror',mirror]]){
    // Whole-circle identities. The two chord segments partition A.
    // For either segment S the regularized complement is the other one.
    for(const op of ['union','intersection','difference']){
      add('equiv-'+label+'-'+a,op,A,B,op==='difference'?0:1,0,op==='difference'?[]:[A])
    }
    for(const [label2,p,q] of [['cap',cap,low],['low',low,cap]]){
      add('subset-'+label+'-'+label2+'-'+a,'union',B,p,1,0,[A])
      add('subset-'+label+'-'+label2+'-'+a,'intersection',B,p,1,0,[p])
      add('complement-'+label+'-'+label2+'-'+a,'difference',B,p,1,0,[q])
      add('part-'+label+'-'+label2+'-'+a,'difference',p,B,0,0,[])
    }
  }
}
const out=[]
assert.equal(cases.length,clips?132:605)
const tally={}
const transform=(p,i)=>{
 const [m,n,o]=[[1,0,0],[3,4,0],[-4,3,99000000],[1,0,-99000000]][i]
 const q=p.map(([x,y,z])=>{
  if(!clips)assert.ok(Math.abs(z)<=1)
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
  row.status=g.contours.length!==outs+holes||h!==holes?'topology':proof.status
  row.reason=proof.reason
  row.setStatus=proof.status
  if(row.status!=='verified_exact')row.g=g
 }catch(e){
  row.status=e.details?.status==='refused'||e.message.startsWith('Contour operation refused:')?'refused':'error'
  row.reason=e.message
 }
 tally[row.status]=(tally[row.status]||0)+1
 out.push(row)
}
if(!wasmBytes)assert.equal(wasmSha256,sha(wasm))
assert.equal(out.length,clips?528:2420)
console.log(actualSha,cases.length,tally)
writeFileSync(process.argv[2],JSON.stringify({schema:clips?"kjdraw.disk-clips.v1":"kjdraw.small-arc-cycles.v1",node:process.version,wasmSha256:actualSha,scriptSha256:sha(new URL(import.meta.url)),tally,rows:out})+'\n',{flag:'wx'})
if(tally.verified_exact!==out.length)process.exitCode=1
