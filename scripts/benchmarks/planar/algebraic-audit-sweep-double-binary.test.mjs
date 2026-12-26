// Synthetic angle/random/122. An exact binary64 embedding with internally
// tangent arcs at 31. No search or floating point fit is needed for replay.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computeAlgebraicNetwork } from '../../../packages/kjdraw-sdk/src/index.js'
import { mixedAngleCases } from './algebraic-arc-cases.mjs'
import { auditNetwork } from './algebraic-network-audit.mjs'
import { baseline } from './algebraic-audit-recovery.mjs'
import { verifyRecoveryBase } from './algebraic-audit-round-proof.mjs'
import { recoveryDrift } from './algebraic-audit-recovery-drift.mjs'
import { replaySweep } from './algebraic-audit-sweep.mjs'
import { bracketHausdorff, replayHausdorff } from './algebraic-audit-sweep-hausdorff.mjs'
import {doubleContact as strands} from './algebraic-audit-sweep-specimens.mjs'

const topology = { vertices: 41, edges: 56, halfEdges: 112, walks: 19, faces: 18, components: 2 }

const mul = ([x, y], [u, v]) => [x * u - y * v, x * v + y * u]
const dot = ([x, y], [u, v]) => x * u + y * v
const det = ([x, y], [u, v]) => x * v - y * u
const abs = (x) => (x < 0n ? -x : x)
function primitive([x, y]) {
  let a = abs(x),
    b = abs(y)
  while (b) [a, b] = [b, a % b]
  assert.ok(a)
  return [x / a, y / a]
}

// The chord and the outgoing tangent each advance by 2 atan(p/1024)
// relative to the preceding direction. Reduce only by positive factors.
function turn(p) {
  const z = [1024n, p]
  return mul(z, z)
}

function construct({ edges, walks, faces }) {
  const links = new Map(),
    steps = [],
    bulges = [],
    rings = []
  for (const [i, { from, to }] of edges.entries()) {
    links.set([from, to].join(), 2 * i)
    links.set([to, from].join(), 2 * i + 1)
  }
  assert.equal(links.size, topology.halfEdges)
  const half = (a, b) => links.get([a, b].join())
  for (const [vs, ks, first, weights] of strands) {
    assert.equal(vs.length, ks.length + 1)
    assert.equal(ks.length, weights.length)
    let d = first.map(BigInt)
    assert.deepEqual(primitive(d), d)
    const path = []
    for (const [j, k] of ks.entries()) {
      if (j) d = primitive(mul(d, mul(turn(BigInt(ks[j - 1])), turn(BigInt(k)))))
      const h = half(vs[j], vs[j + 1])
      assert.ok(Number.isInteger(h) && !steps[h])
      assert.ok(Number.isSafeInteger(weights[j]) && weights[j] > 0)
      steps[h] = d.map((x) => x * BigInt(weights[j]))
      steps[h ^ 1] = steps[h].map((x) => -x)
      bulges[h >> 1] = k ? (h % 2 ? -k : k) / 1024 : 0
      path.push(h)
    }
    if (vs[0] === vs.at(-1)) rings.push(path)
  }
  assert.deepEqual(
    rings.map((r) => r.length),
    [7, 9],
  )
  assert.equal(steps.filter(Boolean).length, topology.halfEdges)
  const add = ([x, y], [u, v]) => [x + u, y + v]
  for (const { shell } of faces)
    if (shell !== null)
      assert.deepEqual(
        walks[shell].reduce((p, h) => add(p, steps[h]), [0n, 0n]),
        [0n, 0n],
      )

  const grid = [],
    seen = new Set([31, 32])
  // Translate the two connected components independently in units
  // of 2^-49. Every chord and all scalar closure equations are unchanged.
  grid[31] = [55600n << 36n, 111161n << 36n]
  grid[32] = [7n << 49n, 16n << 49n]
  for (const a of seen)
    for (const [i, { from, to }] of edges.entries()) {
      if (a !== from && a !== to) continue
      const b = a === from ? to : from
      const p = add(grid[a], steps[2 * i + Number(a === to)])
      if (seen.has(b)) assert.deepEqual(grid[b], p)
      else {
        grid[b] = p
        seen.add(b)
      }
    }
  assert.equal(seen.size, topology.vertices)
  assert.equal(
    Math.max(...grid.flat().map((x) => abs(x).toString(2).replace(/0+$/, '').length)),
    53,
  )
  const points = grid.map((p) =>
    p.map((x) => {
      const y = Number(x) * 2 ** -49
      assert.equal(BigInt(y * 2 ** 49), x)
      return y
    }),
  )
  return { candidate: { points, bulges }, half, rings }
}

// Recover the signed classes from the actual binary64 endpoints.
// At vertex 31 the two pairs of equal rays must retain their curvature
// order. Compare squared curvatures, cancelling the common scale.
function signature(graph, { points, bulges }, half) {
  const grid = points.map((p) => p.map((x) => BigInt(x * 2 ** 49)))
  const rays = [],
    fans = grid.map(() => []),
    labels = []
  for (const [i, { from, to }] of graph.edges.entries())
    for (const s of [1, -1]) {
      const [a, b] = s > 0 ? [from, to] : [to, from]
      const h = half(a, b),
        p = BigInt(s * bulges[i] * 1024)
      const d = grid[b].map((x, k) => x - grid[a][k])
      rays[h] = { t: mul(d, turn(-p)), p, den: dot(d, d) * (1024n ** 2n + p * p) ** 2n }
      fans[a].push(h)
    }
  for (const fan of fans)
    for (const h of fan) {
      const t = rays[h].t
      const j = Math.min(...fan.filter((v) => det(t, rays[v].t) === 0n))
      labels[h] = (j + 1) * (dot(t, rays[j].t) > 0n ? 1 : -1)
    }
  assert.equal(labels.length, topology.halfEdges)
  assert.equal(new Set(labels.map(Math.abs)).size, 62)
  for (const [vs] of strands) {
    for (let j = vs[0] === vs.at(-1) ? 0 : 1; j < vs.length - 1; j++) {
      const a = j ? vs[j - 1] : vs.at(-2)
      assert.equal(labels[half(vs[j], a)], -labels[half(vs[j], vs[j + 1])])
    }
  }
  assert.equal(fans[31].length, 4)
  for (const [inner, outer] of [
    [25, 24],
    [33, 34],
  ]) {
    const a = rays[half(31, inner)],
      b = rays[half(31, outer)]
    assert.equal(det(a.t, b.t), 0n)
    assert.ok(dot(a.t, b.t) > 0n && a.p * b.p > 0n)
    assert.ok(a.p * a.p * b.den > b.p * b.p * a.den)
  }
  return labels
}

function flip(a) {
  if (Array.isArray(a)) return [a[3], a[4], -a[2] || 0, a[0], a[1]]
  const b = { ...a, clockwise: !a.clockwise }
  return 'startAngle' in a ? { ...b, startAngle: a.endAngle, endAngle: a.startAngle } : b
}

const { raw: rows } = Array.from(mixedAngleCases(123)).find((c) => c.id === 'angle/random/122')
for (const reverse of [false, true])
  test('angle/random/122 binary64 double contact at 31, reversed ' + reverse, async () => {
    const raw = reverse ? rows.toReversed().map(flip) : rows
    const graph = await computeAlgebraicNetwork(
      raw.map((a) =>
        Array.isArray(a)
          ? { start: [a[0], a[1], 0], bulge: a[2], end: [a[3], a[4], 0] }
          : structuredClone(a),
      ),
    )
    const network = auditNetwork(raw, graph),
      base = baseline(raw, graph, network)
    const { upper } = verifyRecoveryBase(raw, graph, network, base)
    const { candidate, half, rings } = construct(graph)
    const labels = signature(graph, candidate, half)
    const drift = recoveryDrift(graph, base, candidate, upper)
    function replay(image, path = rings[0]) {
      const result = { status: 'constructed', size: path.length, topology, drift }
      const proof = { base, labels, path, bound: null, candidate: image, result }
      assert.deepEqual(replaySweep(raw, graph, JSON.parse(JSON.stringify(proof))), proof)
      return proof
    }
    const [proof] = rings.map((path) => replay(candidate, path))
    const band = bracketHausdorff(raw, graph, proof)
    assert.deepEqual(replayHausdorff(raw, graph, proof, JSON.parse(JSON.stringify(band))), band)
    assert.ok(BigInt(band.lower.mantissa) > (4n << BigInt(-band.lower.exponent)))
    assert.ok(1000n * BigInt(band.upper.mantissa) < (5452n << BigInt(-band.upper.exponent)))

    // One ulp on either side of either strand splits the common tangent.
    for (const v of [25, 24, 33, 34]) {
      const bad = structuredClone(candidate),
        i = half(31, v) >> 1
      const x = Float64Array.of(bad.bulges[i])
      new BigUint64Array(x.buffer)[0]++
      bad.bulges[i] = x[0]
      assert.throws(() => replay(bad), /tangent label mismatch after/)
    }
    // Extending the tip 23->22 keeps every ray but cuts the seven-arc ring.
    const crossed = structuredClone(candidate)
    crossed.points[22] = candidate.points[22].map((x, j) => {
      const a = candidate.points[23][j]
      return a + 4 * (x - a)
    })
    assert.deepEqual(signature(graph, crossed, half), labels)
    assert.throws(
      () => replay(crossed),
      (error) => {
        assert.equal(error.message, 'rounded non-vertex contact')
        assert.deepEqual(
          new Set(error.witness.edges),
          new Set([half(23, 22) >> 1, half(16, 17) >> 1]),
        )
        return true
      },
    )
  })
