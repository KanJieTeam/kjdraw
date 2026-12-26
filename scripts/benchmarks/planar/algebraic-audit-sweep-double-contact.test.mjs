// Synthetic angle/random/122. Exact integer realization only. The
// coordinates below do not establish binary64 realizability.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computeAlgebraicNetwork } from '../../../packages/kjdraw-sdk/src/index.js'
import { mixedAngleCases } from './algebraic-arc-cases.mjs'
import { auditNetwork } from './algebraic-network-audit.mjs'
import { originalLabels } from './algebraic-audit-tangent-labels.mjs'
import { verifyOriginalLabels } from './algebraic-audit-tangent-proof.mjs'
import { chord, covers, intersections, lex, point } from './algebraic-audit-geometry.mjs'
import { auditTopology } from './algebraic-audit-topology.mjs'
import { auditFaces } from './algebraic-audit-faces.mjs'

// Vertex ranks, signed bulge numerators over 1024, anchor index and
// outgoing tangent there. Both strands at 31 use the same tangent line.
const strands = [
  [
    [19, 17, 13, 8, 1, 4, 5, 24, 25, 26, 27, 23, 22],
    [-32, -32, -64, -416, -32, -50, -768, -8, -50, -16, -160, -32],
    6,
    [3, 10],
  ],
  [[21, 26, 33, 34, 39], [0, 0, 0, 0], 0, [6, 1]],
  [[16, 17, 18, 37, 33, 31, 25, 16], [32, 128, 768, 288, 132, 128, 256], 5, [-1, 0]],
  [[8, 14, 18, 20], [288, 96, 32], 0, [1, -2]],
  [[3, 6, 28], [0, 0], 0, [1, 0]],
  [
    [36, 38, 12, 8, 9, 10, 24, 31, 34, 35],
    [-32, -32, -128, -64, -32, -192, -96, -112, -32],
    7,
    [1, 0],
  ],
  [[30, 6, 2, 5, 7, 9, 11, 16, 23, 29], [32, 32, 32, 64, 192, 32, 32, 96, 32], 5, [25, -6]],
  [
    [0, 1, 7, 10, 11, 13, 14, 15, 12, 0],
    [-392, -32, -218, -8, -118, -50, -32, -132, -752],
    4,
    [23, -33],
  ],
  [[32, 40], [0], 0, [2, 1]],
]

// Integer multipliers on primitive chord vectors, indexed by edge.
// An offline search reduced a basis of the 41 non-bridge coefficients
// satisfying 34 face equations and rounded a positive real solution in
// that basis. Seven multipliers suffice to recover the rest exactly.
const free = new Map([
  [0, 7101021894180760084863208872171952556346461121953078492266064843750n],
  [1, 1402968071950206249579640801993776005830189621782387603926919365416015625n],
  [5, 1837588364868856306221700724623745893954539061464033601455n],
  [21, 124077047092160096507562557283368673900140461783308266169504506232257435972205n],
  [35, 3222998992325855645062301740112390539374136811362519742391852997736601955844n],
  [48, 104430202166724888423255876205385981490880434239831028778259712380000n],
  [52, 16856561405018260538369234373444553237140751504624781252622n],
])
const unit = 1n << 262n

const abs = (x) => (x < 0n ? -x : x)
function gcd(a, b) {
  while (b) [a, b] = [b, a % b]
  return abs(a)
}
const mul = ([x, y], [u, v]) => [x * u - y * v, x * v + y * u]
const sq = (z) => mul(z, z)
function primitive([x, y]) {
  const g = gcd(x, y)
  return [x / g, y / g]
}

function plan({ edges }) {
  // For z = 1024 + i p, multiplication by z² turns the initial
  // tangent to the chord, and the chord to the final tangent.
  const dirs = [],
    bulges = []
  for (const [vs, p, anchor, t] of strands) {
    assert.equal(vs.length, p.length + 1)
    if (vs.at(-1) === vs[0]) {
      // Positive real part before each multiplication excludes extra
      // turns. The product ends on +i for both rings after orienting CCW.
      assert.ok(p.every((k) => k * p[0] > 0))
      let prod = [1n, 0n]
      for (const k of p) {
        assert.ok(prod[0] > 0n)
        prod = mul(prod, [1024n, abs(BigInt(k))])
      }
      assert.equal(prod[0], 0n)
      assert.ok(prod[1] > 0n)
    }
    for (const s of [1, -1]) {
      let ray = t.map((x) => BigInt(s * x))
      for (let j = anchor; j + s >= 0 && j + s < vs.length; j += s) {
        const i = Math.min(j, j + s),
          a = vs[i],
          b = vs[i + 1]
        const id = edges.findIndex((e) => e.from === a && e.to === b)
        assert.ok(id >= 0 && !dirs[id])
        const f = sq([1024n, BigInt(s * p[i])])
        const d = primitive(mul(ray, f))
        dirs[id] = d.map((x) => BigInt(s) * x)
        bulges[id] = p[i] / 1024
        ray = primitive(mul(d, f))
      }
    }
  }
  assert.equal(dirs.filter(Boolean).length, edges.length)
  return { dirs, bulges }
}

function solve({ edges, walks, faces, points }, dirs) {
  const size = dirs.map(([x, y]) => (abs(x) > abs(y) ? abs(x) : abs(y)))
  const rows = faces
    .filter((f) => f.shell !== null)
    .flatMap(({ shell }) =>
      [0, 1].map((axis) => {
        const r = edges.map(() => 0n)
        for (const h of walks[shell]) r[h >> 1] += (h % 2 ? -1n : 1n) * dirs[h >> 1][axis]
        return r
      }),
    )
  assert.equal(rows.length, 34)
  // Eliminate over the integers, removing the common divisor of
  // each updated row. No floating-point solve enters the witness.
  const pivots = []
  for (const r of rows) {
    const i = r.findIndex((x, j) => x && !free.has(j))
    assert.ok(i >= 0)
    pivots.push(i)
    for (const a of rows) {
      if (a === r || !a[i]) continue
      const m = a[i]
      for (let j = 0; j < a.length; j++) a[j] = a[j] * r[i] - m * r[j]
      const g = a.reduce(gcd, 0n)
      for (let j = 0; j < a.length; j++) a[j] /= g
    }
  }
  // The remaining non-pivots are bridges. Give each a short chord.
  const sol = dirs.map((_, i) => free.get(i) ?? (pivots.includes(i) ? 0n : unit / (100n * size[i])))
  for (const [j, r] of rows.entries()) {
    const i = pivots[j]
    const n = r.reduce((s, x, k) => s - x * sol[k], 0n)
    assert.equal(n % r[i], 0n)
    sol[i] = n / r[i]
  }
  assert.ok(sol.every((w) => w > 0n))
  const P = []
  P[31] = [0n, 0n]
  P[32] = [10n * unit, 0n]
  for (const root of [31, 32]) {
    const todo = new Set([root])
    for (const a of todo)
      for (const [i, { from, to }] of edges.entries()) {
        if (a !== from && a !== to) continue
        const b = a === from ? to : from
        const q = P[a].map((v, j) => v + dirs[i][j] * (a === from ? sol[i] : -sol[i]))
        if (P[b]) assert.deepEqual(P[b], q)
        else P[b] = q
        todo.add(b)
      }
  }
  assert.equal(P.filter(Boolean).length, points.length)
  assert.equal(new Set(P.map((p) => p.join())).size, points.length)
  return P
}

function verify(graph, P, bulges, labels) {
  const nodes = P.map(([x, y]) => point(x, y))
  const fans = nodes.map(() => []),
    rays = [],
    curves = []
  const refs = graph.edges.map(({ from, to }, i) => {
    const a = nodes[from],
      b = nodes[to],
      k = bulges[i],
      s = chord(a, b, k)
    const dir = k ? Math.sign(k) : -lex(a, b)
    const dx = b.x - a.x,
      dy = b.y - a.y
    curves.push(k ? { cx: s.cx, cy: s.cy, d: s.d, turn: dir } : { dx, dy })
    const n = BigInt(k * 1024)
    rays.push(primitive(mul([dx, dy], sq([1024n, -n]))), primitive(mul([-dx, -dy], sq([1024n, n]))))
    fans[from].push(2 * i)
    fans[to].push(2 * i + 1)
    return { s, dir, lo: dir > 0 ? a : b, hi: dir > 0 ? b : a }
  })
  // At 31 both sides are internally tangent. The left pair heads
  // toward 25 and 24, the right pair toward 33 and 34. Check the
  // two radii on each side separately, before checking all fans.
  assert.deepEqual(fans[31], [41, 42, 69, 70])
  for (const [inner, outer] of [
    [42, 69],
    [41, 70],
  ]) {
    assert.deepEqual(rays[inner], rays[outer], 'split contact at 31')
    const a = refs[inner >> 1].s,
      b = refs[outer >> 1].s
    assert.ok(a.rr * b.d ** 2n < b.rr * a.d ** 2n, 'wrong curvature at 31')
  }
  // The least incident half-edge along a tangent line determines
  // its label. Recover all signs from the solved endpoints.
  for (const fan of fans)
    for (const h of fan) {
      const [x, y] = rays[h]
      const j = fan.find((t) => x * rays[t][1] === y * rays[t][0])
      assert.equal(
        (j + 1) * (x * rays[j][0] + y * rays[j][1] > 0n ? 1 : -1),
        labels[h],
        'tangent ' + h,
      )
    }
  let pairs = 0,
    contacts = 0
  for (const [i, a] of refs.entries())
    for (let j = 0; j < i; j++) {
      const b = refs[j]
      const common = [a.lo, a.hi].filter((p) => p === b.lo || p === b.hi)
      const msg = 'intersection ' + i + ' ' + j
      if (a.s.key === b.s.key) {
        // Only line pieces may share a support here. Their closed
        // intervals must be disjoint or touch at a common endpoint.
        assert.ok(!a.s.d, msg)
        assert.ok(lex(a.hi, b.lo) <= 0 || lex(b.hi, a.lo) <= 0, msg)
      } else {
        const hits = intersections(a.s, b.s).filter((p) => covers(a.s, a, p) && covers(b.s, b, p))
        assert.equal(hits.length, common.length, msg)
        for (const p of hits) assert.ok(!lex(p, common[0]), msg)
      }
      pairs++
      contacts += common.length
    }
  assert.deepEqual([pairs, contacts], [1540, 137])
  assert.deepEqual(auditTopology(graph, nodes, curves), {
    vertices: 41,
    edges: 56,
    halfEdges: 112,
    walks: 19,
    faces: 18,
    components: 2,
  })
  auditFaces(
    graph,
    nodes,
    refs,
    refs.map((r) => r.s),
  )
}

test('angle/random/122 exact integer embedding with a double contact at vertex 31', async () => {
  const { raw, id } = Array.from(mixedAngleCases(123)).at(-1)
  assert.equal(id, 'angle/random/122')
  const graph = await computeAlgebraicNetwork(
    raw.map((a) =>
      Array.isArray(a)
        ? { start: [a[0], a[1], 0], bulge: a[2], end: [a[3], a[4], 0] }
        : structuredClone(a),
    ),
  )
  const network = auditNetwork(raw, graph)
  const labels = originalLabels(raw, graph, network)
  verifyOriginalLabels(raw, graph, network, labels)
  assert.equal(new Set(labels.map(Math.abs)).size, 62)
  const { dirs, bulges } = plan(graph)
  for (const [i, e] of graph.edges.entries())
    for (const { source, reverse } of e.uses) {
      const a = raw[source]
      const k = Array.isArray(a) ? a[2] : a.clockwise ? -1 : 1
      assert.equal(Math.sign(bulges[i]), Math.sign(reverse ? -k : k) || 0)
    }
  const P = solve(graph, dirs)
  const bits = P.flat().map((x) => abs(x).toString(2).replace(/0+$/, '').length)
  assert.equal(Math.max(...bits), 265)
  verify(graph, P, bulges, labels)

  for (const i of [20, 21, 34, 35]) {
    const damaged = bulges.with(i, bulges[i] + 1 / 1024)
    assert.throws(() => verify(graph, P, damaged, labels), /split contact at 31/)
  }
  // Break an interior join on each of the four strands of at least
  // nine arcs, leaving the contact at 31 intact.
  for (const i of [2, 33, 41, 50]) {
    const damaged = bulges.with(i, bulges[i] + 1 / 1024)
    assert.throws(() => verify(graph, P, damaged, labels), /tangent [0-9]+/)
  }
  // Cross the disjoint line 32->40 with 21->26 at their shared
  // midpoint. All tangent labels survive this displacement.
  const delta = [1n, 2n]
  const crossed = P.map((q) => q.map((x) => 2n * x))
  for (const [v, s] of [
    [32, -1n],
    [40, 1n],
  ]) {
    crossed[v] = delta.map((x, j) => P[21][j] + P[26][j] + s * x)
  }
  assert.throws(() => verify(graph, crossed, bulges, labels), /intersection 55 10/)
})
