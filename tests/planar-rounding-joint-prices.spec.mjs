import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const cases = [
  {
    a: 5, b: 1, lo: -1, hi: 1, P: [[2,0],[-4,1],[3,0],[-3,2],[5,0]],
    q: [[0,0],[1,0],[1,1],[0,1]], t: [[2,1],[2,0],[3,0],[3,1]],
  },
  {
    a: 6, b: 1, lo: -2, hi: 1, P: [[4,0],[1,1],[5,0],[-2,3],[7,0]],
    q: [[2,0],[3,0],[3,1],[2,1]], t: [[4,1],[4,0],[5,0],[5,1]],
  },
  {
    a: 7, b: 2, lo: 2, hi: 7, P: [[5,-1],[0,3],[5,1],[3,2],[6,1]],
    q: [[2,2],[2,1],[3,1],[3,2]], t: [[4,1],[5,1],[5,2],[4,2]],
  },
]
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin + x*ulp, origin + y*ulp, 0], bulge: 0 })),
})
function sample({ a, b, lo, hi, P }, copies = 1) {
  function end(h, k) {
    for (let x = 0; x < a; x++) if ((b*x+h) % a === 0) return [x+k*a, (b*x+h)/a+k*b]
  }
  const A = Array.from({ length: copies }, (_,i) =>
    P.map(([x,y]) => [x+4*i*a,y+4*i*b])).flat()
  const last = A.at(-1)
  A.push([last[0]+2*b,last[1]-2*a], [P[0][0]+2*b,P[0][1]-2*a])
  const B = [end(lo,-5),end(lo,4*copies+3),end(hi,4*copies+3),end(hi,-5)]
  return { operation: 'intersection', tolerance, contours: [ring(A),ring(B)] }
}

const abs = x => x < 0n ? -x : x
const rotate = (row, i) => row.slice(i).concat(row.slice(0, i))
const cycle = row => row.map((_, i) => rotate(row, i).join('|')).sort()[0]
const pair = (x,y) => [x,y].sort().join(';')
const edges = Array.from({ length: 4 }, (_, from) => ({ from, to: (from+1)%4 }))
const both = edges.concat(edges.map(({ from, to }) => ({ from: from+4, to: to+4 })))

// Each copy sits in a separate x interval throughout the motion. A second
// mapping inside any copy would give a second mapping of the whole file.
// The cumulative budget has room for changing one entire copy, even at
// the optimum. The cheapest uniquely readable cost is therefore additive.
for (const [index,copies,divisor] of [[0,5,1],[1,8,2]]) {
  test(`${copies} separated pairs retain the cheapest joint motions`, async () => {
    const c = cases[index], { minimum,scale } = oracle(c)
    const total = minimum*BigInt(copies), denominator = scale*BigInt(divisor)
    assert.ok(Number(total)/Number(denominator) + 16*ulp/divisor < tolerance)
    const input = sample(c,copies)
    const witnesses = []
    for (let i=0; i<copies; i++) for (const row of [c.q,c.t])
      witnesses.push(ring(row.map(([x,y]) => [x+4*i*c.a,y+4*i*c.b])))
    for (const row of [...input.contours,...witnesses]) for (const v of row.vertices)
      v.point = v.point.map(x => x/divisor)
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length,8*copies)
    assert.equal(graph.loops.length,2*copies)
    for (const budget of ['boundary','cumulative']) {
      const witness = checkRoundingReplay(graph,witnesses,tolerance,budget)
      assert.equal(witness.status,'verified_checked',witness.reason)
      const result = await computePlanarContourApproximation(input,{budget})
      assert.equal(result.status,'verified_checked',result.reason)
      const changed = result.contours.toReversed().map(({vertices,...rest},i) =>
        ({...rest,vertices:rotate(vertices,(i+1)%4)}))
      const reopened = await verifyPlanarContourApproximation(input,changed,{budget})
      for (const proof of [witness,result,reopened]) {
        assert.equal(proof.status,'verified_checked',proof.reason)
        const {n,d} = proof.cumulativeDistanceUpper
        assert.equal(BigInt(n)*denominator,total*BigInt(d))
      }
      assert.deepEqual(reopened.maxDistanceUpper,result.maxDistanceUpper)
      assert.deepEqual(reopened.symmetricDifferenceUpper,result.symmetricDifferenceUpper)
    }
  })
}

function localAssignments(source, d) {
  function bracket(x) {
    const lo = x - (x % d + d) % d
    return lo === x ? [lo] : [lo, lo+d]
  }
  const options = source.map(([x,y]) => bracket(x).flatMap(u => bracket(y).map(v => [u,v])))
  const valid = []
  for (const a of options[0]) for (const b of options[1])
    for (const c of options[2]) for (const e of options[3]) {
      const target = [a,b,c,e]
      if (new Set(target.map(String)).size < 4 || !checkReplayMotion(source, target, edges)) continue
      const costs = target.map(([x,y], i) => abs(x - source[i][0]) + abs(y - source[i][1]))
      const key = cycle(target.map(p => p.map(x => x/d)))
      valid.push({ target, key, sum: costs.reduce((x,y) => x+y), max: costs.reduce((x,y) => x > y ? x : y) })
    }
  return valid
}

function oracle({ a, b, lo, hi, P }) {
  // Intersect each tooth directly with a*y - b*x = lo, hi on a common ulp/d grid.
  const f = P.map(([x,y]) => BigInt(a*y - b*x))
  const delta = f.slice(1).map((v,i) => v - f[i])
  const d = delta.reduce((s,v) => s * abs(v), 1n)
  function cut(i, h) {
    const t = (BigInt(h) - f[i]) * d / delta[i]
    assert.ok(0n < t && t < d)
    return P[i].map((x,j) => BigInt(x)*d + BigInt(P[i+1][j] - x)*t)
  }
  const [left,right] = [0,2].map(i => [cut(i,hi), cut(i,lo), cut(i+1,lo), cut(i+1,hi)])
  const source = left.concat(right), groups = new Map()
  const first = localAssignments(left,d), second = localAssignments(right,d)
  // Keep all rotations until both rings move together. Even the sum of
  // eight worst-case bracket distances is below the original tolerance.
  assert.ok(16*ulp < tolerance)
  for (const x of first) for (const y of second) {
    const key = pair(x.key,y.key)
    if (!groups.has(key)) groups.set(key, { local: 0, joint: [] })
    const group = groups.get(key)
    group.local++
    if (checkReplayMotion(source, x.target.concat(y.target), both))
      group.joint.push({ sum: x.sum + y.sum, max: x.max > y.max ? x.max : y.max })
  }
  const unique = [...groups.values()].filter(g => g.joint.length === 1)
  const minimum = unique.map(g => g.joint[0].sum).reduce((x,y) => x < y ? x : y)
  return { groups, minimum, scale: d << 29n }
}

for (const c of cases) {
  test(`joint motion determines the cheapest uniquely replayable pair for ${c.a}y - ${c.b}x`, async () => {
    const { groups, minimum, scale } = oracle(c)
    const witness = groups.get(pair(cycle(c.q), cycle(c.t)))
    assert.equal(witness.local, 2)
    assert.equal(witness.joint.length, 1)
    assert.equal(witness.joint[0].sum, minimum)

    const input = sample(c), graph = await computeAlgebraicBoolean(input)
    for (const budget of ['cumulative', 'boundary']) {
      const result = await computePlanarContourApproximation(input, { budget })
      assert.equal(result.status, 'verified_checked', result.reason)
      assert.equal(result.budget, budget)
      assert.equal(result.contours.length, 2)
      const keys = result.contours.map(({ vertices }) => cycle(vertices.map(({ point: [x,y] }) =>
        [(x-origin)/ulp, (y-origin)/ulp])))
      const chosen = groups.get(pair(...keys))
      assert.equal(chosen?.joint.length, 1)
      assert.equal(chosen.joint[0].sum, minimum)

      const changed = result.contours.toReversed().map(({ vertices, ...rest }, i) =>
        ({ ...rest, vertices: rotate(vertices, i+1) }))
      const replay = checkRoundingReplay(graph, changed, tolerance, budget)
      const reopened = await verifyPlanarContourApproximation(input, changed, { budget })
      for (const proof of [result, replay, reopened]) {
        assert.equal(proof.status, 'verified_checked', proof.reason)
        for (const [bound, cost] of [[proof.cumulativeDistanceUpper, minimum],
          [proof.maxDistanceUpper, chosen.joint[0].max]]) {
          assert.equal(BigInt(bound.n)*scale, BigInt(bound.d)*cost)
        }
        assert.deepEqual(proof.symmetricDifferenceUpper, replay.symmetricDifferenceUpper)
      }
    }
  })
}
