// Additional synthetic mixed major-arc seam, contact and crossing cases.
// Run from the repository root using the separately built CGAL oracle.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const hash=x=>createHash('sha256').update(x).digest('hex')
const shift=(loop,u,v)=>loop.map(([x,y,k])=>[x+u,y+v,k])
const flip=loop=>loop.map(([x,y,k])=>[-x,-y,k])
const mirror=p=>p.map((_,i)=>{
  const j=p.length-1-i
  return [-p[j][0],p[j][1],p[(j+p.length-1)%p.length][2]]
})
const ring=vertices=>({closed:true,vertices:vertices.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
const ops=['union','intersection','difference']
const S=1n<<1074n
function lift(x){
  assert(Number.isFinite(x))
  const bits=new DataView(new ArrayBuffer(8))
  bits.setFloat64(0,Math.abs(x))
  const value=bits.getBigUint64(0),ex=value>>52n
  return (x<0?-1n:1n)*(((value&((1n<<52n)-1n))|(ex?1n<<52n:0n))<<(ex?ex-1n:0n))
}

// Exact radius, centre and positive sweep of the split and unsplit input arcs.
function checkCap(p,r) {
  for(const [i,[x,y,k]] of p.entries()){
    if(!k)continue
    const [u,v]=p[(i+1)%p.length]
    const a=BigInt(x),b=BigInt(y),c=BigInt(u),d=BigInt(v),m=lift(k)
    assert(m>0n)
    assert.equal(a*a+b*b,BigInt(r)**2n)
    assert.equal(c*c+d*d,BigInt(r)**2n)
    assert.equal(2n*m*S*(a+c),(d-b)*(S*S-m*m))
    assert.equal(2n*m*S*(b+d),(a-c)*(S*S-m*m))
  }
}

// Test n.p >= c on the ENTIRE curve. With positive denominator,
// the projected numerator is L*(1-t)^2 + M*t*(1-t) + R*t^2.
// It is negative somewhere iff an endpoint is negative or M < -2sqrt(LR).
// A strict side on either loop proves that their prescribed contact is lost.
function side(vertices,[nx,ny,c],sign){
  let strict=true
  const x=BigInt(nx*sign),y=BigInt(ny*sign),z=lift(c*sign)
  const p=vertices.map(v=>v.map(lift))
  for(const [i,[a,b,k]] of p.entries()){
    const [u,v]=p[(i+1)%p.length]
    const A=x*a+y*b-z,B=x*u+y*v-z
    const M=(A+B)*(S*S-k*k)+2n*k*S*(x*(v-b)-y*(u-a))
    const W=4n*A*B*(S*S+k*k)**2n
    if(A<0n||B<0n||M<0n&&M*M>W)return 'crosses'
    if(A===0n||B===0n||M<0n&&M*M===W)strict=false
  }
  return strict?'strict':'touches'
}
export function contact(vertices,plane){
  assert.equal(vertices.length,2)
  for(const order of [[0,1],[1,0]]){
    const a=side(vertices[order[0]],plane,-1)
    const b=side(vertices[order[1]],plane,1)
    if(a!=='crosses'&&b!=='crosses')return a==='strict'||b==='strict'?'separated':'both-on-support'
  }
  return 'not-certified'
}

export function seamCases(){
  const cases=[]
  function family(tag,A,B,answers,tangent=null) {
    for(const reflected of [false,true]){
      const f=reflected?mirror:v=>v
      const plane=tangent&&[reflected?-tangent[0]:tangent[0],tangent[1],tangent[2]]
      const contours=[f(A),f(B)]
      if(plane)assert.equal(contact(contours,plane),'both-on-support')
      for(const [i,operation] of ops.entries()){
        const id=tag+(reflected?'-mirror':'')+'-'+operation
        cases.push({request:{id,operation,contours,tolerance:1e-7},expected:answers[i].map(f),
          plane:i===0?plane:null})
      }
    }
  }
  for(const [a,b,s] of [[.75,.5,25],[1.25,.75,1],[1.25,.75,125],[1.25,.75,625]]){
    const k=(a+b)/(1-a*b),x=2*k*s,h=(k*k-1)*s,r=(k*k+1)*s
    assert(k>1&&a*b<1)
    const m=1-b*b,n=2*b,d=(1+b*b)**2
    const u=(x*(m*m-n*n)+h*2*m*n)/d,v=(h*(m*m-n*n)-x*2*m*n)/d
    const A=[[-x,h,k],[x,h,0]],B=[[-x,h,a],[u,v,b],[x,h,0]]
    checkCap(A,r);checkCap(B,r)
    const id='k'+k+'-s'+s+'-'
    family(id+'same',A,B,[[A],[A],[]])
    family(id+'split-chord',A,[...B,[0,h,0]],[[A],[A],[]])
    const tab=[[x/2,h,0],[x/2,h+1,0],[-x/2,h+1,0],[-x/2,h,0]]
    const G=[...A,...tab]
    family(id+'tab',G,B,[[G],[A],[tab]])
    family(id+'contained',B,G,[[G],[A],[]])
    for(const [name,Q,plane] of [['arcs',shift(B,2*r,0),[1,0,r]],['line',shift(B,0,h+r),[0,1,h]]]){
      family(id+'tangent-'+name,A,Q,[[A,Q],[],[A]],plane)
    }
    const C=shift(flip(B),0,2*h),D=shift(C,x,0)
    family(id+'whole-chord',A,C,[[[A[0],C[0],C[1]]],[],[A]])
    family(id+'part-chord',A,D,[[[...A,...D]],[],[A]])
  }
  // The caps remain far apart. Two straight tabs meet in an exactly
  // representable rectangle, with no unknown circle intersections.
  for(const [p,q] of [[0,26],[0,32],[22,22],[22,26],[32,32]]){
    const w=2**-q,d=2**-p,u=2-w,j=6-d
    const A=[[-4,3,2],[4,3,0],[1,3,0],[1,6,0],[-1,6,0],[-1,3,0]]
    const B=shift(flip(A),u,12-d)
    const low=[1,j,0],high=[u-1,6,0]
    const join=[...A.slice(0,3),low,B[4],B[5],B[0],B[1],B[2],high,A[4],A[5]]
    const cross=[B[3],low,A[3],high]
    const cut=[...A.slice(0,3),low,B[3],high,A[4],A[5]]
    family('cross-'+p+'-'+q,A,B,[[join],[cross],[cut]])
  }
  return cases
}

function area(vertices){
  const [ox,oy]=vertices[0]
  return vertices.reduce((s,[a,b,k],i)=>{
    const [x,y]=vertices[(i+1)%vertices.length]
    const theta=4*Math.atan(k)
    const r=k?Math.hypot(x-a,y-b)*(k+1/k)/4:0
    return s+((a-ox)*(y-oy)-(b-oy)*(x-ox)+r*r*(theta-Math.sin(theta)))/2
  },0)
}

// The checker chooses the first input vertex as its integration anchor.
// Rotate the seam on the same input ring for this comparison only. The
// 2^-64 rectangle then retains its area without cancellation.
function anchored(request){
  if(!request.id.startsWith('cross-'))return request
  const [A,B]=request.contours
  const i=A.findIndex(([x,y])=>x===(request.id.includes('mirror')?-1:1)&&y===6)
  assert(i>=0)
  return {...request,contours:[A.slice(i).concat(A.slice(0,i)),B]}
}

export async function run(dest){
  const {judge}=await import(pathToFileURL(resolve('scripts/benchmarks/planar/mixed-check.mjs')).href)
  const sdk=resolve('packages/kjdraw-sdk/src')
  const files=['assets/kjcontour.wasm','geometry/contour-wasm.js','planar-contours.js',
    'geometry/arc-certificate.js','geometry/disk-validation.js','geometry/planar-certificate.js']
  const hashes=()=>Object.fromEntries(files.map(f=>[f,hash(readFileSync(resolve(sdk,f)))]))
  const versions=hashes()
  const {runContourWasm}=await import(pathToFileURL(resolve(sdk,'geometry/contour-wasm.js')).href)
  const {certifyPlanarBoolean,computePlanarContours}=await import(pathToFileURL(resolve(sdk,'planar-contours.js')).href)
  const cases=seamCases()
  assert.equal(cases.length,222)
  assert.equal(new Set(cases.map(f=>f.request.id)).size,cases.length)
  const input=cases.map(f=>JSON.stringify(f.request)+'\n').join('')
  assert(process.env.KJDRAW_CGAL,'Set KJDRAW_CGAL to the independent CGAL executable')
  const exe=resolve(process.env.KJDRAW_CGAL)
  const oracleSha256=hash(readFileSync(exe))
  const child=spawnSync(exe,[],{input,encoding:'utf8',maxBuffer:32*1024*1024,windowsHide:true,timeout:90000})
  if(child.error)throw child.error
  assert.equal(child.status,0,child.stderr)
  assert.equal(hash(readFileSync(exe)),oracleSha256)
  const refs=child.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line))
  assert.equal(refs.length,cases.length)
  const rows=[],summary={verified_exact:0,unverified:0,topology:0,contact_lost:0,refused:0,mismatch:0}
  for(const [j,{request,expected,plane}] of cases.entries()){
    const {id,operation,contours,tolerance}=request
    const reference=refs[j]
    assert.equal(reference.id,id)
    assert.equal(reference.ok,true,id)
    assert.equal(reference.exteriors,expected.length,id)
    assert.equal(reference.holes,0,id)
    const req={operation,contours:contours.map(ring),tolerance}
    const prove=cs=>certifyPlanarBoolean(req,cs.map(({vertices,hole})=>({...ring(vertices),hole})))
    const witness=prove(expected.map(vertices=>({vertices,hole:false})))
    assert.equal(witness.status,'verified_exact',id+' '+witness.reason)
    const analytic={contours:expected.map(vertices=>({vertices,hole:false})),
      area:expected.reduce((s,p)=>s+area(p),0)}
    const comparison=judge(anchored(request),reference,analytic,()=>witness)
    assert.deepEqual(comparison.errors,{},id)
    if(id.startsWith('cross-')&&operation==='intersection')assert.equal(analytic.area,reference.area)
    const row={request,expected,plane,witness,reference,comparison}
    try{row.output=await runContourWasm({operation,contours,tolerance})}
    catch(e){
      if(e.details?.status!=='refused'&&!e.message.startsWith('Contour operation refused:'))throw e
      row.status='refused';row.reason=e.message
    }
    if(row.output){
      const actual=row.output.contours
      row.certificate=prove(actual)
      row.observed=judge(anchored(request),reference,row.output,()=>row.certificate)
      if(plane&&actual.length===2)row.contact=contact(actual.map(c=>c.vertices),plane)
      row.status=actual.length!==expected.length||actual.some(c=>c.hole)?'topology'
        :row.contact==='separated'?'contact_lost':row.certificate.status!=='verified_exact'?'unverified'
        :Object.keys(row.observed.errors).length?'mismatch':'verified_exact'
    }
    if(row.status==='verified_exact'){
      const sdkResult=await computePlanarContours(req)
      assert.equal(sdkResult.area,row.output.area,id)
      assert.deepEqual(sdkResult.contours.map(c=>({
        hole:c.hole,vertices:c.vertices.map(({point:[x,y],bulge})=>[x,y,bulge])
      })),row.output.contours.map(({vertices,hole})=>({vertices:vertices.map(v=>v.map(x=>x===0?0:x)),hole})),id)
      if(id.startsWith('cross-')&&operation==='intersection')assert.equal(sdkResult.area,reference.area,id)
    }
    assert(Object.hasOwn(summary,row.status))
    summary[row.status]++
    rows.push(row)
  }
  assert.deepEqual(hashes(),versions)
  const report={schema:'kjdraw.geometry.major-seams.v1',node:process.version,versions,
    oracleSha256,fixturesSha256:hash(input),summary,rows}
  writeFileSync(dest,JSON.stringify(report)+'\n',{flag:'wx'})
  console.log(summary)
  if(summary.verified_exact!==cases.length)process.exitCode=1
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  assert.equal(process.argv.length,3,'Run from the repository root with a fresh output path')
  await run(process.argv[2])
}
