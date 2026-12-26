import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, exportPlanarContourApproximation,
  verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingTopology } from '../packages/kjdraw-sdk/src/geometry/rounding-topology.js'
import { checkReplayMotion } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 50_000_000, ulp = 2 ** -27
const unit = ulp / 16
const world = ([x, y]) => [origin + x, y, 0]

// The turn near (origin,0) is followed by 2^36 independent bracket
// combinations at 18 teeth. None can repair a bad choice at that turn.
function comb(n, k) {
  const h = k * unit, left = -5 - 4 * n
  const a = [[left,-6],[5,-6],[5,4-h],[4,4-h],[0,-h],[-2,-4],[2,4],[left,4]]
  const b = [[left-1,-9],[-2,-8-4*h],[2,8-4*h],[-5,8]]
  for (let j = 0; j < n; j++) b.push([-7-4*j,1],[-9-4*j,8])
  b.push([left-1,8])
  const input = {
    operation: 'intersection', tolerance: 1e-7,
    contours: [a,b].map(row => ({
      closed: true, vertices: row.map(p => ({point: world(p), bulge: 0})),
    })),
  }
  // The four turn cuts lie at -1.5+h, h, 2h and 1+h. At y=4
  // each tooth crosses 8/7 from either end. The nearest grid distance
  // for each of those two independent cuts is exactly one seventh ulp.
  const expected = [[left,-6],[-1.5,-6],[ulp,0],[0,-h],[-2,-4],[k === 7 ? ulp : 0,4*h],[1,4]]
  const gap = Number((8n << 27n) / 7n) * ulp
  for (let j = 0; j < n; j++) expected.push([-5-4*j-gap,4],[-7-4*j,1],[-9-4*j+gap,4])
  expected.push([left,4])
  const turnCost = k + (16 - k) + Math.abs((k === 7 ? 16 : 0) - 2*k) + k
  return { input, expected: expected.map(world), cost: BigInt(7 * turnCost + 32 * n) }
}

function check(result, expected, cost) {
  assert.equal(result.status, 'verified_checked', result.reason)
  assert.equal(result.contours.length, 1)
  const row = result.contours[0].vertices.map(v => v.point)
  const start = row.findIndex(p => p[0] === expected[0][0] && p[1] === expected[0][1])
  assert.notEqual(start, -1)
  assert.deepEqual(row.slice(start).concat(row.slice(0,start)), expected)
  const { n, d } = result.cumulativeDistanceUpper
  assert.equal(BigInt(n) * (7n << 31n), cost * BigInt(d))
  assert.ok(result.checksPassed.includes('independent-motion-and-bounds'))
}

for (const k of [5,6,7]) {
  test(`a local turn conflict skips remote tooth choices at k=${k}`, async () => {
    for (const n of [4,18]) {
      const {input, expected, cost} = comb(n,k)
      check(await computePlanarContourApproximation(input), expected, cost)
      input.contours.reverse()
      for (const {vertices} of input.contours) {
        vertices.reverse()
        vertices.push(...vertices.splice(0,3))
      }
      check(await computePlanarContourApproximation(input,{budget:'boundary'}), expected, cost)
    }
  })

  test(`the last cumulative tick is charged after conflict pruning at k=${k}`, async () => {
    const {input, expected, cost} = comb(14,k)
    assert.equal(cost % 7n, 0n)
    const tolerance = Number(cost / 7n) * unit
    check(await computePlanarContourApproximation({...input,tolerance}),expected,cost)
    const below = tolerance - 2 ** -77
    assert.equal((await computePlanarContourApproximation({...input,tolerance:below})).status, 'refused')
  })
}

test('62 directed vertices round-trip with the same world error bound', async () => {
  const {input, expected, cost} = comb(18,6)
  for (const format of ['JSON','KJD','DXF']) {
    const file = await exportPlanarContourApproximation(input,format,'meter')
    assert.equal(file.status,'verified_checked',file.reason)
    check(file.geometry,expected,cost)
    check(await verifyPlanarContourApproximationFile(input,file.data,format,'meter'),expected,cost)
  }
})

test('conflicts identify actual graph vertices, including nonconsecutive neighbors', () => {
  function witness(source,target,edges,reason,ids) {
    let failed
    const points = row => row.map(p => p.map(BigInt))
    assert.equal(checkRoundingTopology(points(source),points(target),
      edges.map(([from,to]) => ({from,to})), row => { failed = row }),reason)
    assert.deepEqual(new Set(failed),new Set(ids))
  }
  const fixed = [5,7]
  witness([fixed,[0,0],[2,0]],[fixed,[2,0],[0,0]],[],'vertex-collision',[1,2])
  witness([[-1,1],fixed,[0,0],[1,0]],[[-1,-1],fixed,[0,0],[1,0]],
    [[2,3],[0,2]],'turn',[0,2,3])
  witness([[1,1],fixed,[0,0],[2,0]],[[1,-1],fixed,[0,0],[2,0]],
    [[2,3]],'separation-unproved',[0,2,3])
})

// All inputs lie within a few ulps of (+origin,-origin). Enumerate both
// enclosing integers per coordinate on that local grid, in graph order.
// No search pruning or conflict masks are used by this reference.
test('pruned search agrees with exhaustive independent motion replay on two-dimensional cuts', async () => {
  let seed = 16343, total = 0, safe = 0
  function random(n) {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0
    return (seed >>> 5) % n
  }
  function triangle() {
    const x = random(9)-4, y = random(9)-4
    const row = [[x-1-random(6),y-1-random(6)],[x+1+random(6),y-1-random(6)],[x,y+1+random(6)]]
    if (random(2)) row.reverse()
    return {closed:true, vertices:row.map(([a,b]) => ({point:[origin+a*ulp,-origin+b*ulp,0],bulge:0}))}
  }
  const abs = n => n < 0n ? -n : n
  for (let i = 0; i < 160; i++) {
    const operation = ['union','intersection','difference'][random(3)]
    const input = {operation,tolerance:1e-7,contours:[triangle(),triangle()]}
    const {points,edges,exponent} = await computeAlgebraicBoolean(input)
    const d = points.reduce((m,p) => m*BigInt(p.w),1n) << BigInt(Math.max(0,-27-exponent))
    const scale = d << 27n
    const source = points.map(p => ['x','y'].map((axis,k) => {
      const exact = (BigInt(p[axis])*d << BigInt(27+exponent))/BigInt(p.w)
      return exact - BigInt(k ? -origin : origin)*scale
    }))
    const grid = x => {
      const r = (x%d+d)%d
      return r ? [x-r,x-r+d] : [x]
    }
    const pairs = source.map(([x,y]) => grid(x).flatMap(a => grid(y).map(b => [a,b])))
    assert.ok(pairs.reduce((n,row) => n*row.length,1) <= 1024)
    const target = []
    let best
    function enumerate(j,cost) {
      if (j === pairs.length) {
        total++
        if (checkReplayMotion(source,target,edges)) {
          safe++
          if (best === undefined || cost < best) best = cost
        }
        return
      }
      const [x,y] = source[j]
      for (const p of pairs[j]) {
        target[j] = p
        enumerate(j+1,cost+abs(p[0]-x)+abs(p[1]-y))
      }
    }
    enumerate(0,0n)
    assert.notEqual(best,undefined)
    const found = await computePlanarContourApproximation(input)
    assert.equal(found.status,'verified_checked',found.reason)
    const {n,d:denominator} = found.cumulativeDistanceUpper
    assert.equal(BigInt(n)*scale,best*BigInt(denominator), 'triangle pair '+i)
  }
  assert.deepEqual({total,safe},{total:6443,safe:3293})
})
