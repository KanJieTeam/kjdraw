import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2**-29, tolerance = 1e-7
const ring = row => ({ closed:true, vertices:row.map(([x,y]) =>
  ({ point:[origin+x*ulp,origin+y*ulp,0], bulge:0 })) })
const rotate = (row,k) => row.slice(k).concat(row.slice(0,k))
const reorder = contours => contours.toReversed().map(({vertices,...rest},i) =>
  ({ ...rest, vertices:rotate(vertices,1+i%3) }))

// The last point of each double tooth is (6,2). Specify the witness in
// local ulps independently of the solver's allocation and graph ordering.
const a = [[3,-4],[-7,3],[4,-4]]
const rows = [[[-2,-1],[-1,-1],[-1,0],[-2,0]]]
const first = [[[1,1],[2,0],[3,1],[2,2]], [[3,2],[4,1],[5,2],[4,3]]]
const middle = [[[1,1],[1,0],[2,1],[2,2]], [[3,2],[3,1],[4,2],[4,3]]]
const pairs = [first,first,middle,middle,middle,
  [[[1,2],[2,0],[3,1],[2,2]], [[3,2],[4,2],[5,3],[4,3]]],
  [[[1,2],[1,0],[2,1],[2,2]], [[3,2],[3,1],[5,3],[4,3]]],
]
const starts = [0]
for (const [i,pair] of pairs.entries()) {
  const move = row => row.map(([x,y]) => [x+20*(i+1),y+10*(i+1)])
  starts.push(a.length,a.length+2)
  a.push(...move([[4,0],[-4,3],[5,1],[-2,3],[6,2]]))
  rows.push(...pair.map(move))
}
a.push([150,64],[7,-12])
const b = [[-20,-10],[160,80],[161,81],[-19,-9]]
const input = { operation:'intersection', tolerance, contours:[ring(a),ring(b)] }
const witness = rows.map(ring)

// The strip cuts each tooth at 2y-x = 0 and 1. Prices are in ulp/D.
const D = 600600n, scale = D << 29n
const price = 569n*(D/200n) + (2n*133808n + 3n*138944n + 161160n + 172120n)*(D/20020n)
const second = price + D/150n
const toleranceUnits = BigInt(tolerance*2**76)
const limit = toleranceUnits*D >> 47n
function cut(i,h) {
  const p = a[i], q = a[i+1], f = ([x,y]) => 2*y-x
  const n = BigInt(h-f(p))*D, d = BigInt(f(q)-f(p))
  assert.equal(n%d,0n)
  assert.ok(0n < n/d && n/d < D)
  return p.map((x,k) => BigInt(x)*D + BigInt(q[k]-x)*(n/d))
}

test('one square and seven pairs have two legal motions straddling the cumulative limit', async () => {
  const source = starts.flatMap(i => [cut(i,1),cut(i,0),cut(i+1,0),cut(i+1,1)])
  const edges = source.map((_,from) => ({ from, to:from%4 === 3 ? from-3 : from+1 }))
  for (const [start,cost] of [[3,price],[0,second]]) {
    const target = rows.with(0,rotate(rows[0],start)).flat().map(p => p.map(x => BigInt(x)*D))
    const gaps = target.flatMap((p,i) => p.map((x,k) => x-source[i][k]))
    assert.ok(gaps.every(x => -D < x && x < D))
    assert.equal(gaps.reduce((s,x) => s+(x < 0n ? -x : x),0n),cost)
    assert.ok(checkReplayMotion(source,target,edges))
  }
  assert.ok(price <= limit && limit < second)
  const graph = await computeAlgebraicBoolean(input)
  assert.equal(graph.points.length,60)
  const proof = checkRoundingReplay(graph,witness,tolerance,'cumulative')
  assert.equal(proof.status,'verified_checked',proof.reason)
  assert.deepEqual(proof.cumulativeDistanceUpper,{n:'10746849',d:'107481556582400'})
  assert.deepEqual(checkRoundingReplay(graph,reorder(witness),tolerance,'cumulative'),proof)
  const ambiguous = {status:'refused',reason:'ambiguous-replay'}
  const relaxed = Number((second << 47n)/D + 1n)*2**-76
  assert.deepEqual(checkRoundingReplay(graph,witness,relaxed,'cumulative'),ambiguous)
  assert.deepEqual(checkRoundingReplay(graph,witness,tolerance,'boundary'),ambiguous)
})

for (const swapped of [false,true]) {
  test(`public 1+7 solution replays after reordering at 1e-7 (swapped=${swapped})`, async t => {
    const request = swapped ? {...input,contours:input.contours.toReversed()} : input
    const options = {budget:'cumulative'}
    const selected = await computePlanarContourApproximation(request,options)
    assert.equal(selected.status,'verified_checked',selected.reason)
    assert.equal(selected.contours.length,15)
    const changed = reorder(selected.contours)
    const other = {...request,contours:request.contours.toReversed()}
    const reopened = await verifyPlanarContourApproximation(other,changed,options)
    const graph = await computeAlgebraicBoolean(other)
    const replay = checkRoundingReplay(graph,changed,tolerance,'cumulative')
    for (const proof of [selected,reopened]) {
      assert.equal(proof.status,'verified_checked',proof.reason)
      assert.equal(proof.budget,'cumulative')
      assert.equal(proof.tolerance,tolerance)
    }
    assert.equal(replay.status,'verified_checked',replay.reason)
    for (const key of ['maxDistanceUpper','cumulativeDistanceUpper','symmetricDifferenceUpper']) {
      assert.deepEqual(selected[key],replay[key])
      assert.deepEqual(reopened[key],replay[key])
    }
    // Compare prices without requiring the solver to choose a particular optimum.
    const {n,d} = selected.cumulativeDistanceUpper
    assert.ok(BigInt(d) > 0n && BigInt(n) > 0n)
    assert.ok((BigInt(n) << 76n) <= toleranceUnits*BigInt(d))
    const delta = BigInt(n)*scale - price*BigInt(d)
    t.diagnostic(`Witness ${Number(price)/Number(D)} ulps, selected minus witness ${Number(delta)/Number(D*BigInt(d))} ulps`)
  })
}
