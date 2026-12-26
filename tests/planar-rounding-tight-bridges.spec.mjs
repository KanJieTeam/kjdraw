import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const ring = row => ({
  closed: true,
  vertices: row.map(([x, y]) => ({ point: [origin + x * ulp, origin + y * ulp, 0], bulge: 0 })),
})

// The two sides of B are 6y - 5x = -1 and -2 in local ulps.
// Compute the cuts on A directly, in units of ulp/D, without using graph order.
const D = 43n * 75n * 49n
function cut(p, q, level) {
  const f = ([x, y]) => 6*y - 5*x
  const num = BigInt(level - f(p)) * D, den = BigInt(f(q) - f(p))
  assert.equal(num % den, 0n)
  return p.map((x, i) => BigInt(x) * D + BigInt(q[i] - x) * (num / den))
}

function sample(n, remote = false) {
  const a = [], witness = [], source = [], target = []
  function add(p, q, r, s, row) {
    source.push(cut(p,q,-1), cut(p,q,-2), cut(r,s,-2), cut(r,s,-1))
    target.push(...row.map(point => point.map(x => BigInt(x) * D)))
    witness.push(ring(row))
  }
  for (let i = 0; i < n; i++) {
    const shift = row => row.map(([x, y]) => [x + 6*i, y + 5*i])
    const [p, q, r] = shift([[2,-1],[-3,2],[6,-3]])
    a.push(p, q, r)
    add(p, q, q, r, shift([[0,0],[1,-1],[1,0],[0,1]]))
    if (i + 1 < n) {
      // The bridge takes (1,1), a corner also available to the preceding ring.
      const [u, v, next] = shift([[1,1],[5,5],[8,4]])
      a.push(u, v)
      add(r, u, v, next, shift([[1,1],[2,1],[6,4],[5,5]]))
    }
  }
  if (remote) {
    const shift = row => row.map(([x,y]) => [x+6*(n+2),y+5*(n+2)])
    const [p,q,r] = shift([[2,-1],[-3,2],[6,-3]])
    a.push(p,q,r)
    add(p,q,q,r,shift([[0,0],[1,-1],[1,0],[0,1]]))
  }
  const end = remote ? n+3 : n
  a.push([6*end,5*end-20],[0,-20])
  const b = [[-2,-2],[6*end-2,5*end-2],[6*end-1,5*end-1],[-1,-1]]
  const input = { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }
  return { input, witness, source, target }
}

for (const n of [3, 8]) {
  const { input, witness, source, target } = sample(n)
  const label = `${2*n-1} quadrilaterals with tight bridges`

  test(`joint motion and independent witness replay for ${label}`, async () => {
    const edges = source.map((_, from) => ({ from, to: from % 4 === 3 ? from - 3 : from + 1 }))
    assert.equal(checkReplayMotion(source, target, edges), true)
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length, source.length)
    assert.deepEqual(graph.loops.map(loop => loop.length), Array(2*n-1).fill(4))
    // Small rings cost 11998/3225 ulps each, bridges 458/147 each.
    const cost = BigInt(n) * 11998n * (D / 3225n) + BigInt(n-1) * 458n * (D / 147n)
    for (const budget of ['boundary', 'cumulative']) {
      const proof = checkRoundingReplay(graph, witness, tolerance, budget)
      assert.equal(proof.status, 'verified_checked', proof.reason)
      const { n: num, d } = proof.cumulativeDistanceUpper
      assert.equal(BigInt(num) * (D << 29n), cost * BigInt(d))
    }
  })

  for (const budget of ['boundary', 'cumulative']) {
    test(`public solve and reordered readback for ${label} (${budget})`, async () => {
      const selected = await computePlanarContourApproximation(input, { budget })
      assert.equal(selected.status, 'verified_checked', selected.reason)
      assert.equal(selected.contours.length, 2*n-1)
      const changed = selected.contours.toReversed().map(({ vertices, ...rest }, i) => {
        const start = 1 + i % 3
        return { ...rest, vertices: vertices.slice(start).concat(vertices.slice(0, start)) }
      })
      const opened = await verifyPlanarContourApproximation(input, changed, { budget })
      assert.equal(opened.status, 'verified_checked', opened.reason)
      for (const result of [selected, opened]) {
        assert.equal(result.budget, budget)
        assert.equal(result.tolerance, tolerance)
      }
      const graph = await computeAlgebraicBoolean(input)
      const replay = checkRoundingReplay(graph, changed, tolerance, budget)
      assert.equal(replay.status, 'verified_checked', replay.reason)
      for (const key of ['maxDistanceUpper', 'cumulativeDistanceUpper', 'symmetricDifferenceUpper']) {
        assert.deepEqual(opened[key], replay[key])
        assert.deepEqual(selected[key], replay[key])
      }
    })
  }
}

// A separate four-vertex output must not delay the checks inside the
// other component until all of its 52 or 60 vertices have been assigned.
for (const n of [7,8]) {
  test(`a remote square beside ${2*n-1} quarter-turned linked rings`, async () => {
    const {input,witness} = sample(n,true)
    const rotate = ({vertices}) => ({
      closed:true, vertices:vertices.map(({point:[x,y]}) => ({point:[2*origin-y,x,0],bulge:0})),
    })
    const request = {...input,contours:input.contours.map(rotate)}
    const graph = await computeAlgebraicBoolean(request)
    assert.equal(graph.points.length,8*n)
    const rotated = witness.map(rotate)
    // At 64 vertices this witness only fits the per-vertex budget.
    for (const budget of n===8 ? ['boundary'] : ['cumulative','boundary']) {
      const proof = checkRoundingReplay(graph,rotated,tolerance,budget)
      assert.equal(proof.status,'verified_checked',proof.reason)
      const result = await computePlanarContourApproximation(request,{budget})
      assert.equal(result.status,'verified_checked',result.reason)
      const read = await verifyPlanarContourApproximation(request,result.contours.toReversed(),{budget})
      assert.equal(read.status,'verified_checked',read.reason)
      for (const key of ['maxDistanceUpper','cumulativeDistanceUpper','symmetricDifferenceUpper'])
        assert.deepEqual(result[key],read[key])
    }
  })
}

test('tight bridges rotated 90 degrees at a negative origin with reversed and swapped inputs', async () => {
  const { input, witness } = sample(8)
  // (origin + dx, origin + dy) becomes (-origin - dy, -origin + dx).
  const rotate = contour => ({
    ...contour,
    vertices: contour.vertices.map(({ point: [x, y], bulge }) => ({
      point: [-y, x - 2*origin, 0], bulge,
    })),
  })
  const contours = input.contours.map((contour, i) => {
    const vertices = rotate(contour).vertices.reverse()
    const start = i === 0 ? 18 : 2
    return { ...contour, vertices: vertices.slice(start).concat(vertices.slice(0, start)) }
  }).reverse()
  const request = { ...input, contours }
  const graph = await computeAlgebraicBoolean(request)
  const rotatedWitness = witness.map(rotate)
  for (const budget of ['boundary', 'cumulative']) {
    const proof = checkRoundingReplay(graph, rotatedWitness, tolerance, budget)
    assert.equal(proof.status, 'verified_checked', `${budget}: ${proof.reason}`)
    const selected = await computePlanarContourApproximation(request, { budget })
    assert.equal(selected.status, 'verified_checked', `${budget}: ${selected.reason}`)
    assert.equal(selected.contours.length, 15)
    const replay = checkRoundingReplay(graph, selected.contours, tolerance, budget)
    assert.equal(replay.status, 'verified_checked', `${budget}: ${replay.reason}`)
    assert.deepEqual(selected.cumulativeDistanceUpper, replay.cumulativeDistanceUpper)
  }
})
