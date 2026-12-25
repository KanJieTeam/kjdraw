import { test } from 'node:test'
import assert from 'node:assert/strict'
import { certifyPlanarBoolean } from '../packages/kjdraw-sdk/src/index.js'

// Counterclockwise input triples [x,y,bulge].
// The tests construct the expected geometry directly, without native clipping.
const disk = (x,y,r) => [[x-r,y,1],[x+r,y,1]]
const box = (x,y,u,v) => [[x,y,0],[u,y,0],[u,v,0],[x,v,0]]
const north = [[-5,0,0],[5,0,1]]
const south = [[-5,0,1],[5,0,0]]
const whole = disk(0,0,5)
const vertical = [[0,-5,1],[0,5,1]]
const right = disk(10,0,5)
const above = disk(0,10,5)
const inner = disk(-1,1,2)
const far = disk(0,14,5)
const square = box(-8,-8,8,8)
const roof = box(-3,5,3,8)
const cap = [[-4,3,0],[4,3,0.5]]
const notch = [[-4,3,-0.5],[4,3,0],[4,8,0],[-4,8,0]]
const lowerCap = [[-4,-3,0.5],[4,-3,0]]
const capsule = [[-4,-2,0],[4,-2,1],[4,2,0],[-4,2,1]]
const middle = box(-4,-3,4,3)

const cases = [
  ['diameter cancels','union',north,south,[whole]],
  ['rotated seam','union',north,south,[vertical]],
  ['diameter alone','intersection',north,south,[]],
  ['diameter subtraction','difference',whole,north,[south]],
  ['same support, different seams','intersection',whole,vertical,[whole]],
  ['coincident disks','difference',whole,vertical,[]],
  ['partial common support','intersection',north,cap,[cap]],
  ['shared subarc','union',north,cap,[north]],
  ['opposing coincident arcs','union',cap,notch,[box(-4,3,4,8)]],
  ['opposite arcs only','intersection',cap,notch,[]],
  ['concave notch','difference',box(-4,3,4,8),cap,[notch]],
  ['tangent at vertices','union',whole,right,[whole,right]],
  ['tangent in arc interiors','union',whole,above,[whole,above]],
  ['tangent only','intersection',whole,above,[]],
  ['line tangent to arc','union',north,roof,[north,roof]],
  ['line contact has no area','intersection',north,roof,[]],
  ['internal tangent','intersection',whole,disk(0,3,2),[disk(0,3,2)]],
  ['oblique tangent','intersection',whole,disk(6,8,5),[]],
  ['detached disks','union',whole,far,[whole,far]],
  ['outside','intersection',north,far,[]],
  ['disjoint cut','difference',whole,far,[whole]],
  ['contained','intersection',whole,inner,[inner]],
  ['swallowed','difference',inner,whole,[]],
  ['round hole','difference',whole,inner,[whole],[inner]],
  ['mixed hole','difference',square,whole,[square],[whole]],
  ['concave hole','difference',box(-9,-9,9,9),notch,[box(-9,-9,9,9)],[notch]],
  ['straight hole','difference',whole,box(-2,-2,2,2),[whole],[box(-2,-2,2,2)]],
  ['two caps','difference',whole,box(-6,-3,6,3),[cap,lowerCap]],
  ['two ends','difference',capsule,middle,[[[-4,-2,0],[-4,2,1]],[[4,-2,1],[4,2,0]]]],
  ['join straight ends','intersection',capsule,middle,[box(-4,-2,4,2)]],
  ['clip along diameter','intersection',whole,box(-6,0,6,6),[north]],
]

// For dyadic k, x=2k, h=1-k², r=1+k² satisfy x²+h²=r².
// Sagitta r-h = k*x, so a chord from (x,h) to (-x,h) has bulge k.
// Reflect the construction about that chord for the two-arc lens.
for (const k of [1/16,1/8,1/4,3/8,1/2,3/4,7/8]) {
  const x=2*k, h=1-k*k, r=1+k*k
  cases.push(['line cuts disk '+k,'intersection',disk(0,0,r),box(-3,h,3,3),[[[-x,h,0],[x,h,k]]]])
  cases.push(['two circles cross '+k,'intersection',disk(0,-h,r),disk(0,h,r),[[[-x,0,k],[x,0,k]]]])
}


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

function reverse(p) {
  return p.map((_,i)=>{
    const j=p.length-1-i
    return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
  })
}
const ring = p => ({closed:true,vertices:p.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})

function fixture([name,operation,a,b,outer,holes=[]],index) {
  // Similarities only. The transformed vertices still fit exactly into f64.
  const [m,n] = [[1,0],[0,1],[3,4],[-4,3],[5,12],[7,-24]][index%6]
  const o = [0,99_000_000,-99_000_000][index%3]
  const s = index===0 ? 1 : 2**(index%8-4)
  const sign = index%2 ? -1 : 1
  const transform = pts => {
    const q = pts.map(([x,y,k])=>[o+s*(m*x-n*y),-o+sign*s*(n*x+m*y),sign*k])
    const j = index%pts.length
    const p = q.slice(j).concat(q.slice(0,j))
    return sign<0 ? reverse(p) : p
  }
  const input = (p,bit)=>index&bit ? reverse(transform(p)) : transform(p)
  const raw = [input(a,1),input(b,2)]
  if(operation!=='difference' && index%2) raw.reverse()
  const request = {operation,contours:raw.map(ring),tolerance:1e-7}
  const contours = [
    ...outer.map(p=>({...ring(transform(p)),hole:false})),
    ...holes.map(p=>({...ring(reverse(transform(p))),hole:true})),
  ]
  if(index%2) contours.reverse()
  return {request,contours,name:name+' #'+index}
}

function expect(request,contours,status,name) {
  const result=certifyPlanarBoolean(request,contours)
  assert.equal(result.status,status,name+' '+JSON.stringify(result))
  if(status==='verified_exact') assert.equal(result.symmetricDifferenceAreaBound,0)
}

test('exact line and circular arc Booleans in local and world frames',()=>{
  const rounds=Number(process.env.KJDRAW_ARC_EXACT_STRESS??4)
  assert.ok(Number.isSafeInteger(rounds) && rounds>0 && rounds<=10000)
  for(let i=0;i<rounds;i++) for(const item of cases){
    const {request,contours,name}=fixture(item,i)
    expect(request,contours,'verified_exact',name)
    const bad=structuredClone(contours)
    if(bad.length) {
      // A pure translation preserves the ring areas and perimeters.
      for(const r of bad) for(const v of r.vertices) v.point[0]+=1/1024
    } else bad.push({...ring(whole),hole:false})
    expect(request,bad,'unverified','translated '+name)
  }
})

test('changing a bulge, dropping a hole or adding a chord must invalidate the certificate',()=>{
  const request = {operation:'difference',contours:[ring(whole),ring(inner)]}
  const hole = {...ring(reverse(inner)),hole:true}
  expect(request,[ring(whole)],'unverified','lost hole')
  expect(request,[ring(whole),ring(inner)],'unverified','wrong winding')
  expect(request,[ring(whole),{...hole,hole:false}],'unverified','wrong role')
  const clipped = {operation:'intersection',contours:[ring(whole),ring(box(-6,3,6,6))]}
  expect(clipped,[ring(cap)],'verified_exact','binary cap')
  for(const k of [0,0.5-2**-54,0.5+2**-53,-0.5,1]){
    expect(clipped,[ring([[-4,3,0],[4,3,k]])],'unverified','changed bulge '+k)
  }
  expect(clipped,[ring([[-4,3,0],[4,3,0],[0,5,0]])],'unverified','chords')
  expect(clipped,[ring([[-4,3,0],[4,3,Math.SQRT2-1]])],'unverified','rounded bulge')
})

test('one ulp across tangency matters for both straight and circular cutters',()=>{
  const x=99_000_000, ulp=2**-26
  const a = disk(x,x,5)
  for(const gap of [-ulp,0,ulp]){
    for(const b of [disk(x,x+10+gap,5),box(x-1,x+5+gap,x+1,x+8)]){
      const contours=[ring(a),ring(b)]
      const status=gap<0?'unverified':'verified_exact'
      expect({operation:'intersection',contours},[],status,'claimed empty '+gap)
      expect({operation:'union',contours},contours,status,'claimed separate '+gap)
    }
  }
})

// Optional cross-check for the hand-constructed regions. CGAL receives
// canonical CCW input and runs in an independent process. Its returned
// curves are rounded, so the sampled distances are a regression check,
// independent of the exactness claim in the preceding tests.
if (process.env.KJDRAW_CGAL) test('CGAL agrees with the constructed arc fixtures',async()=>{
  const {spawnSync}=await import('node:child_process')
  const {judge}=await import('../scripts/benchmarks/planar/mixed-check.mjs')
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
  function shape(r){return r.vertices.map(({point:[x,y],bulge})=>[x,y,bulge])}
  const rounds=Number(process.env.KJDRAW_ARC_EXACT_STRESS??4)
  assert.ok(Number.isSafeInteger(rounds) && rounds>0 && rounds<=10000)
  for(let i=0;i<rounds;i++){
    const rows=cases.map(item=>fixture(item,i))
    const requests=rows.map(({name,request})=>({
      id:name,operation:request.operation,tolerance:request.tolerance,
      contours:request.contours.map(r=>{
        const q=shape(r)
        return signed(q)>0?q:reverse(q)
      }),
    }))
    const child=spawnSync(process.env.KJDRAW_CGAL,[],{
      encoding:'utf8',maxBuffer:8*1024*1024,timeout:30000,windowsHide:true,
      input:requests.map(o=>JSON.stringify(o)).join('\n')+'\n',
    })
    if(child.error)throw child.error
    assert.equal(child.status,0,child.stderr)
    const answers=child.stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s))
    assert.equal(answers.length,requests.length)
    for(const [j,{contours,name}] of rows.entries()){
      const area=contours.reduce((sum,r)=>sum+signed(shape(r)),0)
      const {errors}=judge(requests[j],answers[j],{
        area,contours:contours.map(r=>({hole:r.hole,vertices:shape(r)})),
      })
      assert.deepEqual(errors,{},name+' '+JSON.stringify(errors))
      assert.ok(Math.abs(area-answers[j].area)<=1e-10*Math.max(1,Math.abs(area)),name)
    }
  }
})

test('major arcs cannot be replaced by a chord, shortened by an ulp, or folded back',()=>{
  for(const k of [2,4,8,16,32,64,128,256]){
    const x=2*k, h=k*k-1, r=k*k+1
    const both=[[-x,0,k],[x,0,k]]
    const request={operation:'union',contours:[ring(disk(0,-h,r)),ring(disk(0,h,r))]}
    for (const q of [-1/k,0,1/k,k-k*2**-53,k+k*2**-52]) {
      expect(request,[ring([[-x,0,q],[x,0,k]])],'unverified','major changed '+k+'/'+q)
    }
    // Both bulges cover the very same major arc, traced in opposite directions.
    const traced = ring([[-x,0,k],[x,0,-k]])
    const crossed = ring([[-x,h,k],[x,h,0],[0,-2*r,0]])
    const doubled = ring([[-x,h,k],[x,h,0],[0,-r,0]])
    for (const bad of [traced,crossed,doubled]) {
      expect({operation:'difference',contours:[bad,bad]},[],'unverified','invalid source '+k)
    }
    expect(request,[ring(both),ring(reverse(both)),ring(both)],'unverified','triple cover '+k)
    expect(request,[ring(reverse(both))],'unverified','inside out '+k)
  }
})

test('WASM preserves exactly representable cap bulges across scales, rotations and reversals',async()=>{
  const {computePlanarContours}=await import('../packages/kjdraw-sdk/src/planar-contours.js')
  for (const o of [0,99_000_000]) for (const s of [1/16,1,1024]) {
    for (let i=1;i<=6;i++) for (const [u,v] of [[1,0],[0,-1],[3,4],[-4,3]]) {
      const k=2**-i, h=1-k*k, r=1+k*k
      const map=rows=>rows.map(([x,y,b])=>[o+s*(x*u-y*v),-o+s*(x*v+y*u),b])
      const arch=map([[-r,0,0],[r,0,1]]), clip=map(box(-2,h,2,2))
      for (const rings of [[arch,clip],[reverse(clip),reverse(arch)]]) {
        const req={operation:'intersection',contours:rings.map(ring),tolerance:1e-7}
        const out=await computePlanarContours(req)
        assert.deepEqual(out.contours.flatMap(r=>r.vertices.map(p=>p.bulge).filter(Boolean)),[k])
        expect(req,out.contours,'verified_exact',[o,s,i,u,v].join('/'))
      }
    }
  }
})
