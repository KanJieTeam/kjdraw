import { test } from 'node:test'
import assert from 'node:assert/strict'
import { certifyPlanarBoolean } from '../packages/kjdraw-sdk/src/index.js'

const ring = rows => ({ closed:true, vertices:rows.map(([x,y,bulge=0])=>({point:[x,y,0],bulge})) })
const disk = (x,y,r) => ring([[x-r,y,1],[x+r,y,1]])
const box = (l,b,r,t) => ring([[l,b],[r,b],[r,t],[l,t]])
const request = (a,b=a,operation='intersection') => ({operation,contours:[a,b]})

function mismatch(req, candidate) {
  const proof=certifyPlanarBoolean(req,candidate)
  assert.equal(proof.status,'unverified')
  assert.equal(proof.reason,'cell-disagreement')
  assert.equal(proof.symmetricDifferenceAreaBound,undefined)
  assert.ok(Object.isFrozen(proof.differenceArea))
  const {cells,lowerCoefficient,upperCoefficient,exponent}=proof.differenceArea
  assert.ok(cells>0 && BigInt(upperCoefficient)>=BigInt(lowerCoefficient))
  assert.ok(BigInt(lowerCoefficient)>0n)
  return {lo:Number(lowerCoefficient)*2**exponent,hi:Number(upperCoefficient)*2**exponent,
    lowerCoefficient,upperCoefficient,exponent}
}

test('a missing linear strip has an exact area even below binary64 range',()=>{
  for(const power of [-1074,-500,0,512]) {
    const x=2**power
    const a=box(-x,-x,0,x), b=box(0,-x,x,x)
    const p=mismatch(request(a,b,'union'),[a])
    assert.equal(p.lowerCoefficient,'1')
    assert.equal(p.upperCoefficient,'1')
    assert.equal(p.exponent,2*power+1)
  }
})

test('differing cells enclose closed-form areas independent of ring metadata',()=>{
  const a=disk(0,0,5)
  const big=box(-9,-9,9,9)
  const right=ring([[-9,-9],[9,-9],[9,9]])
  const lens=2*25*Math.acos(3/5)-24
  const cases=[
    [request(a),[],25*Math.PI],
    [request(big,a,'difference'),[{...big,area:-17}],25*Math.PI],
    [request(a,right),[],12.5*Math.PI],
    [request(a,disk(0,6,5)),[],lens],
    [request(a,disk(6,0,5)),[],lens],
    [request(a),[disk(0,0,3)],16*Math.PI],
    [request(a),[disk(0,1,2)],21*Math.PI],
    [request(a),[disk(6,0,5)],2*(25*Math.PI-lens)],
    [request(a),[disk(0,6,5)],2*(25*Math.PI-lens)],
    [request(a),[ring([[-4,3,2],[4,3,0]])],lens/2],
    [request(a),[ring([[-4,3,0],[4,3,0.5]])],25*Math.PI-lens/2],
  ]
  for (const [req,answer,area] of cases) {
    const {lo,hi}=mismatch(req,answer)
    assert.ok(lo<=area && area<=hi,JSON.stringify({lo,area,hi}))
    assert.ok(hi<2*area)
  }
})

test('a correct dyadic bulge and a one-ulp perturbation give distinct proofs',()=>{
  const req=request(disk(0,0,5),box(-6,3,6,6))
  const cap=k=>ring([[-4,3],[4,3,k]])
  const exact=certifyPlanarBoolean(req,[cap(0.5)])
  assert.equal(exact.status,'verified_exact')
  assert.equal(exact.symmetricDifferenceAreaBound,0)
  assert.equal(exact.differenceArea,undefined)
  for(const k of [0.5-2**-54,0.5+2**-53]){
    const p=mismatch(req,[cap(k)])
    assert.ok(p.lo>0 && p.hi<1e-13)
  }
})

test('invalid winding, self-intersection and malformed data do not get area bounds',()=>{
  const req=request(disk(0,0,5))
  for(const bad of [ring([[-2,0,-1],[2,0,-1]]),ring([[0,0],[2,2],[2,0],[0,2]]),ring([[0,0],[1,0,NaN]])]){
    const proof=certifyPlanarBoolean(req,[bad])
    assert.equal(proof.status,'unverified')
    assert.equal(proof.differenceArea,undefined)
  }
})

// These bounds locate the differing cells. They are neither an exact
// certificate nor a distance claim about every emitted boundary point.
test('a displaced cap stays unverified and encloses its true discrepancy',()=>{
  const a = [[-4,0,0],[4,0,1]]
  const request={operation:'union',contours:[ring(a),ring(a)]}
  const d=2**-25
  const moved=ring(a.map(([x,y,k])=>[x,y+d,k]))
  const report=certifyPlanarBoolean(request,[moved])
  assert.equal(report.status,'unverified')
  assert.ok(report.checksPassed.includes('difference-cell-boundary-bands'))
  const b=report.differenceBand
  // At the top centre the output cap lies d above the source.
  // At the bottom centre the original base lies d below the result.
  for(const c of [b.sourceCoefficient,b.outputCoefficient]){
    assert.ok(BigInt(c)>=(1n<<BigInt(-25-b.exponent)))
    assert.ok(BigInt(c)<=(1n<<BigInt(-24-b.exponent)))
  }
  assert.ok(!certifyPlanarBoolean(request,[]).differenceBand)
  assert.ok(!certifyPlanarBoolean(request,[ring(a)]).differenceBand)
})

test('vertical side witness bounds a strip beyond the source abscissas',()=>{
  const a = [[-2,-2,0],[2,-2,1],[2,2,0],[-2,2,0]]
  const request={operation:'intersection',contours:[ring(a),ring(a)]}
  const moved=ring([[-2.25,-2,0],[2,-2,1],[2,2,0],[-2.25,2,0]])
  const report=certifyPlanarBoolean(request,[moved])
  const b=report.differenceBand
  assert.equal(report.status,'unverified')
  assert.equal(BigInt(b.sourceCoefficient),1n<<BigInt(-2-b.exponent))
  // The vertical-gap bound is conservative for this thin, tall cell.
  assert.ok(BigInt(b.outputCoefficient)>=(1n<<BigInt(-2-b.exponent)))
})

test('distance to a displaced diagonal segment is never rounded down',()=>{
  const src=[[0,0,0],[4,4,0],[-4,4,1]]
  const displaced=[[0,-1,0],[4,3,0],[4,4,0],[-4,4,1]]
  const r=certifyPlanarBoolean({operation:'union',contours:[ring(src),ring(src)]},[ring(displaced)])
  assert.equal(r.status,'unverified')
  const b=r.differenceBand
  // Near (2,1) the distance to y=x tends to 1/sqrt(2).
  assert.ok(2n*BigInt(b.sourceCoefficient)**2n>=(1n<<BigInt(-2*b.exponent)))
})

test('exhausting the difference-band budget omits the entire band',()=>{
  const n=14
  const points=[[0,-1,0],[2*n+1,-1,0],[2*n+1,0,0]]
  for(let i=n;i>=1;i--){
    points.push([2*i,0,0],[2*i,2*n+1,0],[2*i-1,2*n+1,0],[2*i-1,0,0])
  }
  points.push([0,0,0])
  const tilted=points.map(([x,y])=>[y+x/256,2*n+1-x+y/128,0])
  const result=certifyPlanarBoolean({operation:'union',contours:[ring(points),ring(tilted)]},
    [ring([[60,0,1],[61,0,1]])])
  assert.equal(result.status,'unverified')
  assert.equal(result.reason,'cell-disagreement')
  assert.ok(result.differenceArea.cells>1000)
  assert.equal(result.differenceBand,undefined)
  assert.ok(!result.checksPassed.includes('difference-cell-boundary-bands'))
})
