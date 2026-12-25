import assert from 'node:assert/strict'
import test from 'node:test'
import { certifyPlanarBoolean } from '../packages/kjdraw-sdk/src/index.js'

const box = (x,y,u,v) => [[x,y],[u,y],[u,v],[x,v]]
const diamond = [[0,-6],[6,0],[0,6],[-6,0]]
const center = box(-3,-4,3,4)
const octagon = [[-2,-4],[2,-4],[3,-3],[3,3],[2,4],[-2,4],[-3,3],[-3,-3]]
const notch = [[0,0],[10,0],[10,9],[7,9],[7,3],[3,3],[3,9],[0,9]]
const band = box(-2,5,12,8)
const outer = box(0,0,12,8)
const inner = [[2,2],[10,2],[6,6]]
const cut = [[2,0],[8,0],[5,4]]
const corner = [[12,8],[14,7],[14,9]]
const shared = box(12,2,14,5)
const left = box(0,0,1,1)
const half = [[0,0],[1,2],[-1,2]]
const clip = box(-1,-1,1,1)

// Expected regions are hand-constructed. The final two lists are exteriors
// and holes. A closed vertex list omits the repeated first point.
const fixtures = [
  ['oblique intersection','intersection',diamond,center,[octagon]],
  ['oblique union','union',diamond,center,[[[0,-6],[2,-4],[3,-4],[3,-3],[6,0],
    [3,3],[3,4],[2,4],[0,6],[-2,4],[-3,4],[-3,3],[-6,0],[-3,-3],[-3,-4],[-2,-4]]]],
  ['four fragments','difference',diamond,center,[
    [[-2,-4],[0,-6],[2,-4]],[[3,-3],[6,0],[3,3]],
    [[2,4],[0,6],[-2,4]],[[-3,3],[-6,0],[-3,-3]]]],
  ['reverse subtraction','difference',center,diamond,[
    [[2,-4],[3,-4],[3,-3]],[[3,3],[3,4],[2,4]],
    [[-2,4],[-3,4],[-3,3]],[[-3,-3],[-3,-4],[-2,-4]]]],
  ['notch splits band','intersection',notch,band,[box(0,5,3,8),box(7,5,10,8)]],
  ['notch encloses a hole','union',notch,band,[[[0,0],[10,0],[10,5],[12,5],[12,8],
    [10,8],[10,9],[7,9],[7,8],[3,8],[3,9],[0,9],[0,8],[-2,8],[-2,5],[0,5]]],
    [box(3,3,7,5)]],
  ['detached shoulders','difference',notch,band,[
    [[0,0],[10,0],[10,5],[7,5],[7,3],[3,3],[3,5],[0,5]],
    box(0,8,3,9),box(7,8,10,9)]],
  ['interior triangular hole','difference',outer,inner,[outer],[inner]],
  ['shared base opens a notch','difference',outer,cut,[
    [[0,0],[2,0],[5,4],[8,0],[12,0],[12,8],[0,8]]]],
  ['touching corner','intersection',outer,corner,[]],
  ['touching pieces','union',outer,corner,[outer,corner]],
  ['partial common edge','intersection',outer,shared,[]],
  ['common edge cancels','union',outer,shared,[
    [[0,0],[12,0],[12,2],[14,2],[14,5],[12,5],[12,8],[0,8]]]],
  ['boundary-only subtraction','difference',outer,shared,[outer]],
  ['identical operands','difference',inner,inner,[]],
  ['coincident slopes','intersection',inner,inner,[inner]],
  ['contained triangle','union',outer,inner,[outer]],
  ['disconnected union','union',left,inner,[left,inner]],
  ['dyadic halves','intersection',half,clip,[[[0,0],[0.5,1],[-0.5,1]]]],
]

function area(points) {
  const [x,y] = points[0]
  return points.reduce((s,[a,b],i) => {
    const [c,d] = points[(i+1)%points.length]
    return s+(a-x)*(d-y)-(b-y)*(c-x)
  },0)/2
}

const ring = points => ({closed:true,vertices:points.map(([x,y]) => ({point:[x,y,0],bulge:0}))})
function boundary(points,hole=false) {
  const signed = area(points)
  assert.ok(Number.isFinite(signed) && signed!==0)
  const oriented = (signed<0)===hole ? points : [...points].reverse()
  return {...ring(oriented),hole,area:area(oriented)}
}
const request = (operation,a,b) => ({operation,contours:[ring(a),ring(b)],tolerance:1e-7})
const split = (points,n=2) => points.flatMap(([x,y],i) => {
  const [u,v] = points[(i+1)%points.length]
  return Array.from({length:n},(_,j) => [x+(u-x)*j/n,y+(v-y)*j/n])
})
const shift = (points,x,y) => points.map(([u,v]) => [u+x,v+y])

function drawing([name,op,a,b,exteriors,holes=[]],round) {
  const [m,n,p,q,x,y,s] = frame(round)
  const transform = pts => pts.map(([u,v]) => [x+s*(m*u+n*v),y+s*(p*u+q*v)])
  const reorder = (pts,i) => pts.slice(i%pts.length).concat(pts.slice(0,i%pts.length))
  const input = (points,bit) => {
    const contour = reorder(transform(points),round)
    return round & bit ? contour.reverse() : contour
  }
  const output = (points,hole) => {
    const moved = reorder(transform(points),round+1)
    return boundary(round%3===1 ? split(moved) : moved,hole)
  }
  const contours = [...exteriors.map(r=>output(r,false)),...holes.map(r=>output(r,true))]
  if (round%2) contours.reverse()
  const operands = [input(a,1),input(b,2)]
  if (op!=='difference' && round%2) operands.reverse()
  return {label:name+' @ '+round,request:request(op,...operands),contours}
}

// Binary fractions remain exactly representable in these affine frames.
// Each integer round is reproducible independently. Include reflections.
function frame(i) {
  if (i===0) return [1,0,0,1,0,0,1]
  const u = i%11-5, v = (i*7)%13-6, sign = i%2 ? -1 : 1
  const origin = [0,99_000_000,-99_000_000][i%3]
  return [sign,u,sign*v,1+u*v,origin+(i%29),-origin-(i%19),2**(i%8-4)]
}

function expect(input,contours,status,label) {
  const verdict = certifyPlanarBoolean(input,contours)
  assert.equal(verdict.status,status,label+' '+JSON.stringify(verdict))
}

test('exact planar Boolean results survive affine frames, winding, cyclic shifts and edge splits', () => {
  const rounds = Number(process.env.KJDRAW_EXACT_STRESS ?? 4)
  assert.ok(Number.isSafeInteger(rounds) && rounds>0 && rounds<=10000)
  for (let i=0;i<rounds;i++) {
    for (const fixture of fixtures) {
      const {label,request:input,contours} = drawing(fixture,i)
      expect(input,contours,'verified_exact',label)
      // Preserve every area, perimeter and ring count while translating the
      // entire answer. For a truly empty result, inject an extra island.
      const forged = contours.length ? contours.map(r=>boundary(
        shift(r.vertices.map(v=>v.point),1/1024,-1/2048),r.hole)) : [boundary(left)]
      expect(input,forged,'unverified','forged '+label)
    }
  }
})

test('the checker rejects missing pieces, moved holes and an equal-area reflected answer', () => {
  const punched = request('difference',outer,inner)
  expect(punched,[boundary(outer)],'unverified','lost hole')
  expect(punched,[boundary(outer),boundary(shift(inner,0,1),true)],'unverified','moved hole')
  expect(punched,[boundary(outer),boundary(inner,true),boundary(box(5,3,7,4))],'unverified','extra island')
  expect(request('intersection',notch,band),[boundary(box(0,5,3,8))],'unverified','lost component')
  expect(request('intersection',outer,inner),[boundary([[2,6],[6,2],[10,6]])],'unverified','reflected')
  expect(request('difference',outer,inner),[],'unverified','wrong empty result')
  expect(request('union',outer,shared),[boundary(outer)],'unverified','unmerged extension')
})

test('a one-ulp gap, sliver and writeback perturbation remain distinguishable', () => {
  const x = 99_000_000
  const ulp = 2**-26
  const subject = box(x,0,x+1,1)
  const near = box(x+1-ulp,0,x+2,1)
  const far = box(x+1+ulp,0,x+2,1)
  const small = request('intersection',subject,near)
  expect(small,[boundary(box(x+1-ulp,0,x+1,1))],'verified_exact','one-ulp intersection')
  expect(small,[],'unverified','discarded sliver')
  expect(request('intersection',subject,far),[],'verified_exact','positive gap')
  expect(request('union',subject,far),[boundary(box(x,0,x+2,1))],'unverified','filled gap')
  const perturbed = [[x,0],[x+1,0],[x+1+ulp,1],[x,1]]
  expect(request('union',subject,subject),[boundary(perturbed)],'unverified','one changed endpoint')
})

test('a non-dyadic intersection cannot be certified as an exact polygon', () => {
  for (const denominator of [3,5,7,9,11,13]) {
    const triangle = [[0,0],[1,denominator],[-1,denominator]]
    const ratio = 1/denominator
    const rounded = [[0,0],[ratio,1],[-ratio,1]]
    expect(request('intersection',triangle,clip),[boundary(rounded)],'unverified','rounded 1/'+denominator)
  }
})

test('the exact verifier respects its combined 128-edge budget', () => {
  const big = box(0,0,15,15)
  const small = box(2,2,10,10)
  const contours = [boundary(big)]
  expect(request('union',split(big,15),split(small,16)),contours,'verified_exact','128 edges')
  expect(request('union',split(big,15),split(small,32)),contours,'unverified','over budget')
})

// A comb crossed by a strip has n disjoint intersection components and
// n-1 holes in the union. At n=10 the union uses exactly 128 input and
// output edges together. No sampling or geometry engine supplies truth.
function comb(n) {
  const w = 2*n-1
  const crown = low => {
    const vertices = []
    for (let i=n-1;i>=0;i--) {
      vertices.push([2*i+1,3],[2*i,3])
      if (i) vertices.push([2*i,low],[2*i-1,low])
    }
    return vertices
  }
  const a = [[0,0],[w,0],...crown(1)]
  const b = box(-1,1.5,w+1,2.5)
  const outside = [[0,0],[w,0],[w,1.5],[w+1,1.5],[w+1,2.5],[w,2.5],
    ...crown(2.5),[0,2.5],[-1,2.5],[-1,1.5],[0,1.5]]
  const teeth = Array.from({length:n},(_,i)=>box(2*i,1.5,2*i+1,2.5))
  const windows = Array.from({length:n-1},(_,i)=>box(2*i+1,1,2*i+2,1.5))
  return [
    ['comb pieces '+n,'intersection',a,b,teeth],
    ['comb holes '+n,'union',a,b,[outside],windows]
  ]
}

test('disjoint islands and multiple holes remain distinct at the edge limit', () => {
  for (const n of [2,5,8,10]) {
    for (const fixture of comb(n)) {
      for (const round of [0,2,3,5]) {
        const {label,request:input,contours} = drawing(fixture,round)
        const count = [...input.contours,...contours].reduce((sum,c)=>sum+c.vertices.length,0)
        assert.ok(count<=128)
        if (n===10 && input.operation==='union') assert.equal(count,128)
        expect(input,contours,'verified_exact',label)
        const forged = contours.filter((_,i)=>i!==Math.floor(contours.length/2))
        expect(input,forged,'unverified','missing island or hole '+label)
      }
    }
  }
})

test('plain data only and no custom map substitution during certification',()=>{
  const big=box(-3,-3,3,3), small=box(-1,-1,1,1)
  const input=request('intersection',big,small), r=boundary(big)
  r.vertices.map = fn => boundary(small).vertices.map(fn)
  expect(input,[r],'unverified','overridden map')
  let count=0
  Object.defineProperty(input,'operation',{get(){count++;return 'union'}})
  expect(input,[boundary(big)],'unverified','getter')
  assert.equal(count,0)
})

test('exact dyadic area uses the source coordinates even below binary64 area range',()=>{
  const tiny=ring(box(0,0,Number.MIN_VALUE,Number.MIN_VALUE))
  const cert=certifyPlanarBoolean({operation:'intersection',contours:[tiny,tiny]},[tiny])
  assert.equal(cert.status,'verified_exact')
  assert.equal(cert.symmetricDifferenceAreaBound,0)
  assert.deepEqual(cert.area,{coefficient:'1',exponent:-2148})
})

test('two-semicircle disks have exact centre, relation, role and symbolic area',()=>{
  const d=(x,r,k=1)=>({closed:true,vertices:[x-r,x+r].map(u=>({point:[u,0,0],bulge:k}))})
  const subject=d(0,5), inner=d(3,2), other=d(7,2)
  const diff={operation:'difference',contours:[subject,inner]}
  const cert=certifyPlanarBoolean(diff,[subject,d(3,2,-1)])
  assert.equal(cert.status,'verified_exact')
  assert.deepEqual(cert.area,{coefficient:'21',exponent:0,multiplier:'pi'})
  expect(diff,[subject,inner],'unverified','wrong winding')
  expect(diff,[subject,d(3,2-2**-50,-1)],'unverified','moved radius')
  expect({operation:'union',contours:[subject,other]},[subject,other],'verified_exact','external tangency')
  expect({operation:'intersection',contours:[subject,other]},[],'verified_exact','external contact')
  expect({operation:'intersection',contours:[subject,d(7-2**-49,2)]},[],'unverified','positive lens')
  expect({operation:'difference',contours:[subject,subject]},[],'verified_exact','same disk')
})
