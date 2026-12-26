import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2**-29
const base = [[5,-1],[0,3],[5,1],[3,2],[6,1],[5,3],[13,4],[20,7],[21,5]]
const teeth = {
  A:base.with(3,[2,3]), B:base.with(3,[4,3]),
  C:base.with(7,[18,7]), D:base.with(7,[19,8]),
}
const shift = (row,i) => row.map(([x,y]) => [x+56*i,y+16*i])
const ring = row => ({closed:true,vertices:row.map(([x,y]) =>
  ({point:[origin+x*ulp,origin+y*ulp,0],bulge:0}))})

// Independent enumeration of the four-ring motions gives these minimizers.
// A and B share a target geometry even though their exact cuts differ.
const ab = [
  [[2,2],[2,1],[4,1],[3,2]], [[4,2],[5,1],[5,2],[4,3]],
  [[5,3],[6,2],[13,4],[9,4]], [[18,7],[13,4],[20,6],[20,7]],
]
const cd = [
  [[1,2],[2,1],[3,1],[2,2]], [[3,2],[4,1],[5,1],[4,2]],
  [[5,2],[6,2],[13,4],[8,3]], [[15,5],[13,4],[20,6],[19,6]],
]
const targets = {A:ab, B:ab, C:cd, D:cd.with(3,[[15,5],[13,4],[20,6],[20,7]])}

// The disjoint translated groups contribute their minima additively.
// The exact sum lies between successive binary64 values spaced by 2^-76.
const numerator = 771493n, denominator = 10282151706624n
const ticks = numerator << 76n, floor = ticks/denominator
assert.ok(floor >= 2n**52n && floor+1n < 2n**53n && ticks%denominator !== 0n)
const below = Number(floor)*2**-76, above = Number(floor+1n)*2**-76
const options = {budget:'cumulative'}
function checkPrice(proof) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  const {n,d} = proof.cumulativeDistanceUpper
  assert.equal(BigInt(n)*denominator,BigInt(d)*numerator)
}

for (const order of ['ABCD','ACBD','DCBA']) {
  const a = [...order].flatMap((key,i) => shift(teeth[key],i))
  const [x,y] = a.at(-1)
  a.push([x+8,y-28],[13,-29])
  const b = [[-1,0],...shift([[27,8],[28,9]],3),[0,1]]
  const input = {operation:'intersection',tolerance:above,contours:[ring(a),ring(b)]}
  const witness = [...order].flatMap((key,i) => targets[key].map(row => ring(shift(row,i))))

  test(`${order} straddles the exact minimum at adjacent cumulative budgets`, async () => {
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length,60)
    assert.equal(graph.loops.length,16)
    checkPrice(checkRoundingReplay(graph,witness,above,'cumulative'))
    assert.deepEqual(checkRoundingReplay(graph,witness,below,'cumulative'),
      {status:'refused',reason:'unverified-replay'})
    const denied = await computePlanarContourApproximation({...input,tolerance:below},options)
    assert.deepEqual(denied,{status:'refused',reason:'tolerance'})
  })

  test(`${order} solves and reopens at the first affordable cumulative budget`, async () => {
    const result = await computePlanarContourApproximation(input,options)
    checkPrice(result)
    assert.equal(result.contours.length,16)
    // Equal-price alternatives exist. Reorder the actual selected cycles.
    const changed = result.contours.toReversed().map(({vertices,...rest}) =>
      ({...rest,vertices:vertices.slice(1).concat(vertices[0])}))
    const reopened = await verifyPlanarContourApproximation(input,changed,options)
    checkPrice(reopened)
    assert.equal(reopened.budget,'cumulative')
    assert.equal(reopened.tolerance,above)
  })
}
