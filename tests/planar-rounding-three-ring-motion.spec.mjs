import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const a = [[5,-1],[0,3],[5,1],[3,2],[6,1],[5,3],[9,0]]
const b = [[-1,0],[13,4],[14,5],[0,1]]
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin+x*ulp,origin+y*ulp,0], bulge: 0 })),
})
const input = { operation:'intersection', tolerance, contours:[ring(a),ring(b)] }
const winner = [
  [[2,2],[2,1],[3,1],[3,2]],
  [[4,1],[5,1],[5,2],[4,2]],
  [[5,3],[6,2],[7,2],[6,3]],
]
const runnerUp = winner.with(0,[[1,2],[2,1],[3,1],[3,2]])
const minimum = { n:'13581039', d:'676826716307456' }
const higher = { n:'14443615', d:'676826716307456' }
const rotate = (row,i) => row.slice(i).concat(row.slice(0,i))
const cycle = row => row.map((_,i) => rotate(row,i).join(';')).sort()[0]
const geometry = rows => rows.map(cycle).sort().join('|')

// B cuts the six consecutive tooth edges at 7y-2x = 2 and 7.
// Derive all twelve vertices in ulp/D without using the SDK graph.
const D = 19n * 3n * 16n * 11n * 13n * 29n, scale = D << 29n
const level = ([x,y]) => 7*y-2*x
function cut(i,h) {
  const p = a[i], q = a[i+1]
  const n = BigInt(h-level(p))*D, d = BigInt(level(q)-level(p))
  assert.equal(n%d,0n)
  assert.ok(0n < n/d && n/d < D)
  return p.map((x,j) => BigInt(x)*D + BigInt(q[j]-x)*(n/d))
}
const exact = [0,2,4].map(i => [cut(i,7),cut(i,2),cut(i+1,2),cut(i+1,7)])
const edges = n => Array.from({length:n}, (_,from) => ({ from, to:from%4 === 3 ? from-3 : from+1 }))
const single = edges(4), triple = edges(12)
const abs = x => x < 0n ? -x : x
function bracket(x) {
  const lo = x - (x%D+D)%D
  return lo === x ? [lo] : [lo,lo+D]
}
function assignments(source) {
  let rows = [[]]
  for (const [x,y] of source) {
    const corners = bracket(x).flatMap(u => bracket(y).map(v => [u,v]))
    rows = rows.flatMap(row => corners.map(p => [...row,p]))
  }
  return rows.filter(row => checkReplayMotion(source,row,single)).map(target => ({
    target,
    key: cycle(target.map(p => p.map(x => Number(x/D)))),
    cost: target.reduce((sum,[x,y],i) => sum+abs(x-source[i][0])+abs(y-source[i][1]),0n),
  }))
}

test('joint motion leaves 34 assignments and eight uniquely replayable geometries', () => {
  // Even the sum of all twelve worst-case bracket moves fits both budgets.
  assert.ok(24*ulp < tolerance)
  const options = exact.map(assignments), source = exact.flat()
  assert.deepEqual(options.map(row => row.length),[18,10,18])
  const groups = new Map()
  let passed = 0
  for (const x of options[0]) for (const y of options[1]) for (const z of options[2]) {
    const key = [x.key,y.key,z.key].sort().join('|')
    const group = groups.get(key) ?? { local:0, prices:[] }
    groups.set(key,group)
    group.local++
    const target = x.target.concat(y.target,z.target)
    if (new Set(target.map(String)).size !== source.length) continue
    if (!checkReplayMotion(source,target,triple)) continue
    passed++
    group.prices.push(x.cost+y.cost+z.cost)
  }
  assert.equal(passed,34)
  const unique = [...groups.values()].filter(g => g.prices.length === 1)
    .sort((x,y) => Number(x.prices[0]-y.prices[0]))
  assert.equal(unique.length,8)
  // The first square has two locally valid rotations. Only one avoids
  // its neighbor. Discarding the square locally forces the higher price.
  const rotations = options.map((row,i) => row.filter(o => o.key === cycle(winner[i])))
  assert.deepEqual(rotations.map(row => row.length),[2,1,1])
  const pair = exact[0].concat(exact[1])
  const clear = rotations[0].filter(o =>
    checkReplayMotion(pair,o.target.concat(rotations[1][0].target),edges(8)))
  assert.equal(clear.length,1)
  assert.equal(unique[0],groups.get(geometry(winner)))
  assert.equal(unique[0].local,2)
  assert.equal(unique[1],groups.get(geometry(runnerUp)))
  assert.equal(unique[1].local,1)
  assert.ok(unique[0].prices[0] < unique[1].prices[0])
  for (const [i,bound] of [minimum,higher].entries())
    assert.equal(unique[i].prices[0]*BigInt(bound.d),BigInt(bound.n)*scale)
})

for (const budget of ['cumulative','boundary']) {
  test(`three-ring minimum survives permutation and cyclic starts (${budget})`, async () => {
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length,12)
    assert.equal(graph.loops.length,3)
    const alternate = checkRoundingReplay(graph,runnerUp.map(ring),tolerance,budget)
    assert.equal(alternate.status,'verified_checked',alternate.reason)
    assert.deepEqual(alternate.cumulativeDistanceUpper,higher)
    const result = await computePlanarContourApproximation(input,{budget})
    assert.equal(result.status,'verified_checked',result.reason)
    assert.equal(result.budget,budget)
    assert.deepEqual(result.cumulativeDistanceUpper,minimum)
    const rows = result.contours.map(r => r.vertices.map(({point:[x,y]}) =>
      [(x-origin)/ulp,(y-origin)/ulp]))
    assert.equal(geometry(rows),geometry(winner))
    const reordered = result.contours.toReversed().map(({vertices,...rest},i) =>
      ({...rest,vertices:rotate(vertices,i+1)}))
    const replay = checkRoundingReplay(graph,reordered,tolerance,budget)
    const reopened = await verifyPlanarContourApproximation(input,reordered,{budget})
    for (const proof of [replay,reopened]) {
      assert.equal(proof.status,'verified_checked',proof.reason)
      assert.deepEqual(proof.cumulativeDistanceUpper,minimum)
      assert.deepEqual(proof.maxDistanceUpper,result.maxDistanceUpper)
      assert.deepEqual(proof.symmetricDifferenceUpper,result.symmetricDifferenceUpper)
    }
  })
}
