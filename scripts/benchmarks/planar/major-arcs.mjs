// Additional synthetic cases. Keep the fixed arrangement track separate.
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {judge} from './mixed-check.mjs'

const disk=(x,y,r)=>[[x-r,y,1],[x+r,y,1]]
const box=(x,y,u,v)=>[[x,y,0],[u,y,0],[u,v,0],[x,v,0]]
export function majorCases() {
  const cases=[]
  // k>1 traces the complementary major arc. Use reciprocal powers of
  // two so the minor and major bulges on a single support are both exact.
  for (const k of [2,4,8,16,32,64,128,256]) {
    const x=2*k, h=k*k-1, r=k*k+1
    const major = [[-x,h,k],[x,h,0]]
    const minor = [[-x,h,0],[x,h,1/k]]
    const pair = [[-x,h,k],[x,h,1/k]]
    const circle = disk(0,0,r)
    const southDisk = disk(0,-h,r)
    const northDisk = disk(0,h,r)
    const twoMajor = [[-x,0,k],[x,0,k]]
    const crescent = [[-x,0,k],[x,0,-1/k]]
    const boxCutter = box(-2*r,-2*r,2*r,h)
    const outer = box(-2*r,-2*r,2*r,2*r)
    cases.push(
      ['complementary caps '+k,'union',major,minor,[circle]],
      ['major cut '+k,'intersection',circle,boxCutter,[major]],
      ['major complement '+k,'difference',circle,minor,[major]],
      ['minor remainder '+k,'difference',circle,major,[minor]],
      ['major equality '+k,'intersection',pair,circle,[pair]],
      ['major cancellation '+k,'difference',pair,circle,[]],
      ['major and minor hole '+k,'difference',outer,major,[outer],[major]],
      ['major double union '+k,'union',southDisk,northDisk,[twoMajor]],
      ['major concave notch '+k,'difference',southDisk,northDisk,[crescent]],
      ['major covers crescent '+k,'intersection',southDisk,crescent,[crescent]],
      ['major exposed support '+k,'difference',twoMajor,southDisk,[[[-x,0,-1/k],[x,0,k]]]],
    )
  }
  return cases.map(([name,operation,a,b,outer,holes=[]])=>({
    request:{id:name.replaceAll(' ','-'),operation,contours:[a,b],tolerance:1e-7},
    expected:[...outer.map(vertices=>({vertices,hole:false})),
      ...holes.map(p=>({vertices:reverse(p),hole:true}))],
  }))
}

function reverse(p) {
  return p.map((_,i)=>{
    const j=p.length-1-i
    return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
  })
}
const ring = p => ({closed:true,vertices:p.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})


function signed(r){
  const [x,y] = r[0]
  let a = 0
  for (const [i,[p,q,k]] of r.entries()){
    const [u,v]=r[(i+1)%r.length]
    a+=(p-x)*(v-y)-(q-y)*(u-x)
    if(k){
      const t=4*Math.atan(k),r2=((p-u)**2+(q-v)**2)*((1+k*k)/(4*k))**2
      a+=r2*(t-Math.sin(t))
    }
  }
  return a/2
}

// All source coordinates and bulges have at most eight fractional bits.
// Lift each radius comparison to the exact binary64 lattice instead of
// comparing fitted centres with a tolerance.
function lift(value) {
  const data=new DataView(new ArrayBuffer(8))
  data.setFloat64(0,Math.abs(value))
  const b=data.getBigUint64(0),e=b>>52n
  return (value<0?-1n:1n)*(((b&((1n<<52n)-1n))|(e?1n<<52n:0n))<<(e?e-1n:0n))
}
function supports(points) {
  return points.flatMap(([x,y,k],i)=>{
    if(!k) return []
    const [u,v]=points[(i+1)%points.length]
    const a=lift(x),b=lift(y),c=lift(u),d=lift(v),m=lift(k),n=1n<<1074n
    const w=4n*m*n,h=n*n-m*m
    const X=w*(a+c)/2n-h*(d-b),Y=w*(b+d)/2n+h*(c-a)
    return [{X,Y,w,r:(a*w-X)**2n+(b*w-Y)**2n}]
  })
}
function same(a,b) {
  return a.X*b.w===b.X*a.w && a.Y*b.w===b.Y*a.w && a.r*b.w*b.w===b.r*a.w*a.w
}
function describe(contours,sources) {
  const arcs=contours.flatMap(c=>supports(c.vertices))
  const holes=contours.filter(c=>c.hole).length
  const major=contours.flatMap(c=>c.vertices).filter(v=>Math.abs(v[2])>1).length
  return {exteriors:contours.length-holes,holes,major,arcs:arcs.length,
    changedSupport:arcs.filter(a=>!sources.some(b=>same(a,b))).length}
}

const hash=data=>createHash('sha256').update(data).digest('hex')
async function run(path) {
  const root=resolve('packages/kjdraw-sdk/src')
  const versions=()=>Object.fromEntries(['assets/kjcontour.wasm','geometry/contour-wasm.js',
    'geometry/disk-validation.js','geometry/arc-certificate.js','geometry/planar-certificate.js','planar-contours.js']
    .map(file=>[file,hash(readFileSync(resolve(root,file)))]))
  const hashes=versions()
  const {computePlanarContours,certifyPlanarBoolean}=await import(pathToFileURL(resolve(root,'planar-contours.js')).href)
  const cases=majorCases()
  assert.equal(cases.length,88)
  assert.equal(new Set(cases.map(c=>c.request.id)).size,88)
  const input=cases.map(f=>JSON.stringify(f.request)+'\n').join('')
  assert.ok(process.env.KJDRAW_CGAL,'Provide the independent CGAL executable in KJDRAW_CGAL')
  const exe=resolve(process.env.KJDRAW_CGAL)
  const oracleSha256=hash(readFileSync(exe))
  const child=spawnSync(exe,[],{input,encoding:'utf8',maxBuffer:8*1024*1024,windowsHide:true,timeout:30000})
  if(child.error)throw child.error
  assert.equal(child.status,0,child.stderr)
  assert.equal(hash(readFileSync(exe)),oracleSha256)
  const refs=child.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line))
  assert.equal(refs.length,cases.length)
  const rows=[]
  const summary={verified_exact:0,unverified:0,topology:0,refused:0,mismatch:0}
  for(const [index,{request,expected}] of cases.entries()) {
    const {operation,contours,tolerance,id}=request
    const sources=contours.flatMap(supports)
    const req={operation,tolerance,contours:contours.map(ring)}
    const analytic={contours:expected,area:expected.reduce((a,c)=>a+signed(c.vertices),0)}
    const proof=certifyPlanarBoolean(req,expected.map(({vertices,hole})=>({...ring(vertices),hole})))
    assert.equal(proof.status,'verified_exact',id)
    const reference=refs[index]
    const validation=judge(request,reference,analytic)
    assert.deepEqual(validation.errors,{},id)
    const required=describe(expected,sources)
    assert.equal(required.changedSupport,0,id)
    const row={request,expected,required,reference,validation,proof}
    let actual
    try { actual=await computePlanarContours(req) }
    catch(e) {
      if(e.details?.status!=='refused' && !e.message.startsWith('Contour operation refused:'))throw e
      row.status='refused'
      row.reason=e.message
    }
    if(actual){
      row.actual={area:actual.area,contours:actual.contours.map(r=>({
        vertices:r.vertices.map(v=>[v.point[0],v.point[1],v.bulge??0]),hole:r.hole,
      }))}
      row.observed=describe(row.actual.contours,sources)
      row.certificate=certifyPlanarBoolean(req,actual.contours)
      row.comparison=judge(request,reference,row.actual)
      row.status=row.observed.holes!==required.holes || row.observed.exteriors!==required.exteriors
        ? 'topology' : row.observed.changedSupport || Object.keys(row.comparison.errors).length ? 'mismatch' : row.certificate.status
    }
    summary[row.status]++
    rows.push(row)
  }
  assert.deepEqual(versions(),hashes)
  const report={schema:'kjdraw.geometry.major-arcs.v1',node:process.version,hashes,
    fixturesSha256:hash(input),oracleSha256,summary,rows}
  writeFileSync(path,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  console.log(summary)
  if(summary.verified_exact!==cases.length)process.exitCode=1
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  assert.equal(process.argv.length,3,'Run from repository root with a new JSON filename')
  await run(process.argv[2])
}
