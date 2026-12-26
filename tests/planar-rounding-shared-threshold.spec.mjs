import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29
const a = [[5,-1],[0,3],[5,1],[2,3],[6,1],[5,3],[13,4],[20,7],[21,5]]
const shift = ([x,y],i) => [x+56*i,y+16*i]
const ring = row => ({
  closed:true, vertices:row.map(([x,y]) => ({point:[origin+x*ulp,origin+y*ulp,0],bulge:0})),
})
function request(count,tolerance) {
  const teeth = Array.from({length:count},(_,i) => a.map(p => shift(p,i))).flat()
  const [x,y] = teeth.at(-1)
  teeth.push([x+8,y-28],[13,-29])
  const strip = [[-1,0],shift([27,8],count-1),shift([28,9],count-1),[0,1]]
  return {operation:'intersection',tolerance,contours:[ring(teeth),ring(strip)]}
}

const single = await computePlanarContourApproximation(request(1,1e-7),{budget:'boundary'})
assert.equal(single.status,'verified_checked',single.reason)
const numerator = 4n*BigInt(single.cumulativeDistanceUpper.n)
const denominator = BigInt(single.cumulativeDistanceUpper.d)
// Pin the original threshold even if the single-cluster solver changes.
assert.equal(numerator*4712652865536n,330907n*denominator)
const tolerance = Number(numerator)/Number(denominator)*1.001
const input = request(4,tolerance), options = {budget:'cumulative'}
const witness = [2,0,3,1].flatMap(i => single.contours.map(({vertices}) =>
  ring(vertices.map(({point:[x,y]}) => shift([(x-origin)/ulp,(y-origin)/ulp],i)))))
// The exact price lies strictly between two binary64 values in [2^-24,2^-23).
const ticks = numerator << 76n, lo = ticks/denominator
assert.ok(lo >= 2n**52n && lo+1n < 2n**53n && ticks%denominator !== 0n)
const below = Number(lo)*2**-76, first = Number(lo+1n)*2**-76
function checkPrice(proof) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  const {n,d} = proof.cumulativeDistanceUpper
  assert.equal(BigInt(n)*denominator,BigInt(d)*numerator)
}

// The first cut is (2.5,1) in local ulps. Both adjacent corners cost half an ulp.
const alternative = structuredClone(witness)
const corner = alternative.flatMap(r => r.vertices).filter(({point:[x,y]}) =>
  (x === origin+2*ulp || x === origin+3*ulp) && y === origin+ulp)
assert.equal(corner.length,1)
corner[0].point[0] += corner[0].point[0] === origin+2*ulp ? ulp : -ulp

// Ignore only the ring order and cyclic starts. Reversal changes the key.
function cycles(rows) {
  return rows.map(({closed,hole=false,vertices}) => {
    const points = vertices.map(({point,bulge}) => [point,bulge])
    return points.map((_,i) => JSON.stringify([closed,hole,points.slice(i).concat(points.slice(0,i))]))
      .sort()[0]
  }).sort()
}
const candidates = [witness,alternative].map(rows => ({rows,keys:cycles(rows)}))
assert.equal(candidates[0].keys.filter(key => candidates[1].keys.includes(key)).length,15)

test('both equal-price witnesses fit at the first double above their cost and fail below', async () => {
  const graph = await computeAlgebraicBoolean(input)
  assert.equal(graph.loops.length,16)
  assert.equal(graph.points.length,60)
  const replay = (rows,limit) => checkRoundingReplay(graph,rows,limit,'cumulative')
  for (const rows of [witness,alternative]) {
    assert.equal(replay(rows,below).status,'refused')
    checkPrice(replay(rows,first))
    checkPrice(replay(rows,tolerance))
  }
  const split = structuredClone(witness)
  const copies = split.flatMap(r => r.vertices).filter(({point:[x,y]}) =>
    x === origin+13*ulp && y === origin+4*ulp)
  assert.equal(copies.length,2)
  copies[0].point[0] += ulp
  assert.equal(replay(split,tolerance).status,'refused')
})

test('public solve refuses the double immediately below the four-cluster price', async () => {
  const result = await computePlanarContourApproximation(request(4,below),options)
  assert.equal(result.status,'refused')
})

for (const [label,limit] of [['the first affordable double',first],['0.1% cumulative slack',tolerance]]) {
  test(`four clusters solve and reopen at ${label}`, async () => {
    const req = request(4,limit)
    const result = await computePlanarContourApproximation(req,options)
    checkPrice(result)
    assert.equal(result.budget,'cumulative')
    assert.equal(result.tolerance,limit)
    assert.equal(result.contours.length,16)
    const changed = result.contours.toReversed().map(({vertices,...rest}) =>
      ({...rest,vertices:vertices.slice(1).concat(vertices[0])}))
    const keys = cycles(result.contours)
    assert.deepEqual(cycles(changed),keys)
    const match = candidates.findIndex(c => c.keys.every((key,i) => key === keys[i]))
    assert.notEqual(match,-1)
    const verify = rows => verifyPlanarContourApproximation(req,rows,options)
    const reopened = await verify(changed)
    checkPrice(reopened)
    assert.deepEqual(cycles(reopened.contours),keys)
    assert.deepEqual(await verify(candidates[1-match].rows),{status:'refused',reason:'readback-mismatch'})
  })
}

test('the four half-ulp cuts alone exceed a one-ulp cumulative budget', async () => {
  // Each first tooth meets 7y-2x = 2 at the translated (2.5,1) in local ulps.
  const result = await computePlanarContourApproximation(request(4,ulp),options)
  assert.equal(result.status,'refused')
})
