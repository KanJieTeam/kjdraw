import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const base = [[5,-1],[0,3],[5,1],[3,2],[6,1],[5,3],[13,4],[20,7],[21,5]]
const shift = ([x,y],i) => [x+56*i,y+16*i]
const ring = row => ({
  closed:true, vertices:row.map(([x,y]) => ({point:[origin+x*ulp,origin+y*ulp,0],bulge:0})),
})
function request(a,n) {
  const teeth = Array.from({length:n},(_,i) => a.map(p => shift(p,i))).flat()
  const [x,y] = teeth.at(-1)
  teeth.push([x+8,y-28],[13,-29])
  const strip = [[-1,0],shift([27,8],n-1),shift([28,9],n-1),[0,1]]
  return {operation:'intersection',tolerance,contours:[ring(teeth),ring(strip)]}
}

// Build the reordered witness from the single-cluster solution only.
// Translation preserves 7y-2x, the binary64 spacing and each displacement.
function repeat(contours) {
  return [2,0,3,1].flatMap(i => contours.toReversed().map(({vertices},j) => {
    const k = 1+(i+j)%3
    return ring(vertices.slice(k).concat(vertices.slice(0,k)).map(({point:[x,y]}) =>
      shift([(x-origin)/ulp,(y-origin)/ulp],i)))
  }))
}

const variants = [
  [7,[18,7],{n:'2536467',d:'29173565358080'}],
  [7,[19,8],{n:'2447053',d:'29173565358080'}],
  [3,[4,3],{n:'186383',d:'2570537926656'}],
]
for (const [index,point,price] of variants) {
  const label = `four clusters with a[${index}]=[${point}]`
  const a = base.with(index,point), input = request(a,4)
  const single = await computePlanarContourApproximation(request(a,1),{budget:'boundary'})
  assert.equal(single.status,'verified_checked',single.reason)
  const witness = repeat(single.contours)
  const split = structuredClone(witness)
  const vertices = split.flatMap(r => r.vertices)
  for (let i=0; i<4; i++) {
    const [x,y] = shift([13,4],i)
    const copies = vertices.filter(({point:[u,v]}) => u === origin+x*ulp && v === origin+y*ulp)
    assert.equal(copies.length,2)
    if (i === 2) copies[0].point[0] += ulp
  }

  test(`${label} admit the translated witness and reject a split junction`, async () => {
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.loops.length,16)
    assert.equal(graph.points.length,60)
    const {n,d} = single.cumulativeDistanceUpper
    assert.equal(4n*BigInt(n)*BigInt(price.d),BigInt(price.n)*BigInt(d))
    for (const budget of ['cumulative','boundary']) {
      const replay = rows => checkRoundingReplay(graph,rows,tolerance,budget)
      const proof = replay(witness)
      assert.equal(proof.status,'verified_checked',proof.reason)
      assert.deepEqual(proof.cumulativeDistanceUpper,price)
      assert.equal(replay(split).status,'refused')
    }
  })

  for (const budget of ['cumulative','boundary']) {
    test(`${label} preserve the price and reordered geometry (${budget})`, async () => {
      const result = await computePlanarContourApproximation(input,{budget})
      assert.equal(result.status,'verified_checked',result.reason)
      assert.equal(result.budget,budget)
      assert.deepEqual(result.cumulativeDistanceUpper,price)
      const verify = rows => verifyPlanarContourApproximation(input,rows,{budget})
      const checked = await verify(witness)
      assert.equal(checked.status,'verified_checked',checked.reason)
      assert.deepEqual(checked.cumulativeDistanceUpper,price)
      assert.deepEqual(await verify(split),{status:'refused',reason:'readback-mismatch'})
    })
  }
}
