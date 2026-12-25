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
