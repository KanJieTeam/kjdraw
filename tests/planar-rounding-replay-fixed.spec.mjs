import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicBoolean } from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin+x*ulp, origin+y*ulp, 0], bulge: 0 })),
})
const rotate = (row,k) => row.slice(k).concat(row.slice(0,k))
const shift = (row,i) => row.map(([x,y]) => [x+28*i,y+20*i])
const a = [], rows = []
for (let i=0; i<14; i++) {
  a.push(...shift([[9,1],[2,6],[11,1]],i))
  rows.push(shift([[4,4],[5,4],[5,5],[4,5]],i))
}
a.push(...shift([[-3,-5],[-1,1],[4,-3],[-6,6],[12,0]],14), [424,252], [29,-27])
rows.push(shift([[-2,0],[-1,0],[0,1],[-1,1]],14), shift([[1,0],[3,2],[2,3],[0,0]],14))
const b = [[-12,-8],[408,292],[406,291],[-14,-9]]
const graphAt = start => computeAlgebraicBoolean({
  operation: 'intersection', tolerance, contours: [ring(rotate(a,start)),ring(b)],
})
const witness = rows.map(ring)
const reordered = rows.toReversed().map((row,i) => ring(rotate(row,1+i%3)))

// Intersect the rising and falling edges of each tooth with 7y-5x = 4,7.
// All coordinates below are integer multiples of ulp/D.
const D = 16n*53n*113n*11n*35n, scale = D << 29n
const abs = x => x < 0n ? -x : x
function cut(i,h) {
  const p = a[i], q = a[i+1], f = ([x,y]) => 7*y-5*x
  const n = BigInt(h-f(p)), d = BigInt(f(q)-f(p))
  assert.ok(n*d > 0n && abs(n) < abs(d))
  return p.map((x,k) => {
    const delta = BigInt(q[k]-x)*n*D
    assert.equal(delta%d,0n)
    return BigInt(x)*D + delta/d
  })
}
const edges = n => Array.from({length:n}, (_,from) => ({ from, to:from%4 === 3 ? from-3 : from+1 }))
const minimum = 35366931n*(D/658790n)
const second = minimum + 13n*(D/280n)
const ticks = t => BigInt(t*2**76)*scale >> 76n
const below = Number((minimum << 76n)/scale)*2**-76
const relaxed = Number((second << 76n)/scale + 1n)*2**-76

test('the fixed neighbor rules out the cheaper rotation after fourteen independent teeth', () => {
  const source = [...Array.from({length:14},(_,i) => 3*i),42,44].map(i =>
    [cut(i,4),cut(i+1,4),cut(i+1,7),cut(i,7)])
  const targets = rows.map(row => row.map(pair => pair.map(x => BigInt(x)*D)))
  const choices = source.map((p,i) => targets.flatMap((row,j) => row.flatMap((_,k) => {
    const q = rotate(row,k)
    const gaps = p.flatMap((v,h) => v.map((x,axis) => abs(x-q[h][axis])))
    if (gaps.some(x => x >= D)) return []
    assert.equal(i,j)
    if (!checkReplayMotion(p,q,edges(4))) return []
    return [{ q, cost:gaps.reduce((x,y) => x+y) }]
  })).sort((x,y) => Number(x.cost-y.cost)))

  // Disjoint swept x intervals make the first fourteen choices independent.
  const swept = source.map((p,i) => p.concat(targets[i]))
  for (let i=0; i<14; i++) {
    assert.ok(swept[i].every(([x]) => swept.slice(i+1).every(row => row.every(([u]) => x < u))))
    assert.deepEqual(choices[i].map(x => x.cost), [893n*(D/280n),453n*(D/140n)])
  }
  assert.equal(choices[14].length,2)
  assert.equal(choices[15].length,1)
  const fixed = choices[15][0]
  const joint = choices[14].map(x => checkReplayMotion(
    source[14].concat(source[15]), x.q.concat(fixed.q), edges(8)))
  assert.deepEqual(joint,[false,true])
  // Switching any one of the fourteen squares gives the same smallest increase.
  const best = choices.map((row,i) => row[i === 14 ? 1 : 0])
  for (const [assignment,price] of [[best,minimum],[best.with(0,choices[0][1]),second]]) {
    assert.equal(assignment.reduce((sum,x) => sum+x.cost,0n),price)
    assert.ok(checkReplayMotion(source.flat(),assignment.flatMap(x => x.q),edges(64)))
  }
  assert.ok(ticks(below) < minimum && minimum <= ticks(tolerance))
  assert.ok(ticks(tolerance) < second && second <= ticks(relaxed))
})

// Check the supplied geometry directly. The public solver may choose other rings.
for (const start of [0,42]) {
  test(`the unique cumulative replay survives input start ${start} and reordered readback`, async () => {
    const graph = await graphAt(start)
    assert.equal(graph.points.length,64)
    const proof = checkRoundingReplay(graph,witness,tolerance,'cumulative')
    assert.equal(proof.status,'verified_checked',proof.reason)
    const {n,d} = proof.cumulativeDistanceUpper
    assert.ok(BigInt(d) > 0n)
    assert.equal(BigInt(n)*scale,minimum*BigInt(d))
    assert.deepEqual(checkRoundingReplay(graph,reordered,tolerance,'cumulative'),proof)
  })
}

test('the fixed neighbor preserves ambiguity at the second price and under boundary budget', async () => {
  const graph = await graphAt(0)
  const ambiguous = { status:'refused', reason:'ambiguous-replay' }
  assert.deepEqual(checkRoundingReplay(graph,witness,tolerance,'boundary'),ambiguous)
  assert.deepEqual(checkRoundingReplay(graph,reordered,relaxed,'cumulative'),ambiguous)
})

test('one binary64 step below the minimum cannot pay for the noncolliding rotation', async () => {
  const graph = await graphAt(0)
  assert.deepEqual(checkRoundingReplay(graph,witness,below,'cumulative'),
    { status:'refused', reason:'unverified-replay' })
})
