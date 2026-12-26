import {test} from 'node:test'
import assert from 'node:assert/strict'
import {arcTrial} from './algebraic-audit-sweep-arc-cover.mjs'
import {traceTrial,verifyTraceCover} from './algebraic-audit-sweep-trace-cover.mjs'
import {verifySeparation} from './algebraic-audit-sweep-hausdorff.mjs'

// Direct three-point construction of homogeneous control triangles.
// The middle sample uses the signed sagitta of the source chord.
function triangle([[a,b],[c,d],k]) {
  const x=(a+c+k*(d-b))/2,y=(b+d-k*(c-a))/2
  const lift=(u,v,w)=>[u,v,u*u+v*v,1].map(z=>BigInt(z*w))
  const l=lift(a,b,32*(1+k*k)),h=lift(c,d,32*(1+k*k))
  return [l,lift(x,y,128).map((z,i)=>(z-l[i]-h[i])/2n),h]
}
function split([a,b,c]) {
  const l=a.map((x,i)=>2n*(x+b[i])),h=c.map((x,i)=>2n*(x+b[i]))
  const m=l.map((x,i)=>(x+h[i])/2n)
  return [[a.map(x=>4n*x),l,m],[m,h,c.map(x=>4n*x)]]
}
const g={edges:[0,2,4,6].map(from=>({from,to:from+1}))}
function image(edges) {
  return {points:edges.flatMap(([a,b])=>[a,b]),bulges:edges.map(e=>e[2])}
}
function radius(n) {
  const bit=n&-n
  return {mantissa:String(n/bit),exponent:bit.toString(2).length-1}
}
test('1200 arc sources against lines, points, major and minor targets',()=>{
  let seed=65719
  const next=n=>(seed=seed*48271%2147483647)%n
  const pt=()=>[next(29)-14,next(29)-14]
  const bulge=()=>[-4,-2,-1,-.5,.5,1,2,4][next(8)]
  let covers=0,misses=0,subdivided=0,changes=0,checks=0
  for (let i=0;i<1200;i++) {
    const a=pt(),b=pt()
    if (a[0]===b[0] && a[1]===b[1]) b[0]++
    const source=[a,b,bulge()]
    const target=Array.from({length:3},(_,j)=>[pt(),pt(),i%4===j?0:bulge()])
    const first=target[0][0],targets=[[first,first,0],...target]
    const base=image([source,...target]),other=image(targets)
    const n=BigInt(1+next(24)),r=radius(n)
    const trial=arcTrial(source,targets,n,triangle,split)
    if (trial.point) {
      verifySeparation(g,base,other,{side:0,edge:0,...trial.point},r)
      misses++
      continue
    }
    assert.ok(trial.bands)
    const {proof}=traceTrial(g,other,other,r)
    proof.sides[0][0]=trial
    proof.sides[1][0]=[[0,1]]
    verifyTraceCover(g,base,other,JSON.parse(JSON.stringify(proof)))
    covers++
    if (trial.bands.length>1) subdivided++
    if (trial.bands.some(([,l,h])=>Math.floor(l/3)!==Math.floor(h/3))) changes++
    for (let m=-8;m<=8;m++) {
      const witness={side:0,edge:0,numerator:m,denominator:8}
      const threshold={mantissa:String(1024n*n+1n),exponent:-10}
      assert.throws(()=>verifySeparation(g,base,other,witness,threshold),/unproved separation/)
      checks++
    }
  }
  assert.deepEqual({covers,misses,subdivided,changes,checks},
    {covers:675,misses:525,subdivided:148,changes:337,checks:11475})
})
