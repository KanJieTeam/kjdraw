// A constructive integer witness for the synthetic angle/random/198 network.
// Bulges are signed multiples of 1/32. Coordinates require far more than
// 53 significant bits. This test makes no binary64 realization claim.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mixedAngleCases } from './algebraic-arc-cases.mjs'
import { computeAlgebraicNetwork } from '../../../packages/kjdraw-sdk/src/index.js'

const mul = ([x, y], [u, v]) => [x * u - y * v, x * v + y * u]
const neg = ([x, y]) => [-x, -y]
const conj = ([x, y]) => [x, -y]
const det = ([x, y], [u, v]) => x * v - y * u
const dot = ([x, y], [u, v]) => x * u + y * v
const norm = (d) => dot(d, d),
  rot = ([x, y]) => [-y, x]
const abs = (x) => (x < 0n ? -x : x)
const lcm = (x, y) => (x / gcd(x, y)) * y
const plus = ([x, y], [a, b]) => [x + a, y + b],
  sub = ([x, y], [a, b]) => [x - a, y - b],
  times = ([x, y], k) => [x * k, y * k]
const gcd = (a, b) => (b ? gcd(b, a % b) : a < 0n ? -a : a)
const primitive = ([x, y]) => {
  const g = gcd(x, y)
  return [x / g, y / g]
}
const sq = (z) => mul(z, z),
  pow4 = (z) => sq(sq(z))
const sgn = (x) => (x > 0n ? 1 : x < 0n ? -1 : 0)
// Exact sign of a + b sqrt(r).
function sign(a, b, r) {
  if (!b || !r) return sgn(a)
  if (sgn(a) * sgn(b) >= 0) return sgn(a) || sgn(b)
  return sgn(a) * sgn(a * a - r * b * b)
}

const lower = (x, y) => Number(y < 0 || (!y && x < 0))
const cmp = (a, b) => lower(...a) - lower(...b) || -sgn(det(a, b))

// Vertex ranks along each strand. Traverse source 2 CCW starting at
// the contact. Sources 1 and 6 reuse arcs of source 0 in reverse.
const rows = {
  0: [21, 23, 25, 29, 28, 24, 22, 10, 11],
  2: [9, 2, 3, 4, 8, 9],
  3: [34, 37, 38],
  4: [20, 26, 36],
  5: [16, 17, 18, 19, 14, 9, 5, 4, 6, 7],
  7: [35, 36, 37, 39],
  8: [1, 3, 5, 8, 12, 14, 23, 27, 28, 30, 26, 13],
  9: [32, 33, 17, 15, 12, 9, 27, 29],
  10: [0, 6, 15, 18, 31],
}

const numerators = {
  0: [1, 2, 6, 3, 3, 2, 19, 1],
  2: [40, 8, 1, 9, 4],
  5: [1, 2, 3, 9, 4, 12, 1, 6, 5],
  8: [3, 1, 2, 1, 1, 3, 2, 1, 1, 2, 6],
  9: [-6, -20, -1, -4, -2, -13, -1],
}
const tangent = {
  0: [54, 35],
  2: [0, 1],
  3: [2, 1],
  4: [6, 1],
  5: [4, 5],
  7: [1, 0],
  8: [125, -27],
  9: [0, 1],
  10: [6, 1],
}

function topology(graph, raw) {
  const { edges, walks, faces, points } = graph
  assert.equal(graph.exponent, 0)
  assert.deepEqual([points.length, edges.length, walks.length, faces.length], [40, 51, 13, 13])
  const at = (h) => edges[h >> 1][h % 2 ? 'to' : 'from']
  const link = (v, w) => {
    const hits = edges.flatMap(({ from: a, to: b }, i) =>
      a === v && b === w ? [2 * i] : a === w && b === v ? [2 * i + 1] : [],
    )
    assert.equal(hits.length, 1)
    return hits[0]
  }
  const path = (vs) => vs.slice(1).map((v, i) => link(vs[i], v))
  const ids = Object.keys(rows).map(Number),
    paths = Object.fromEntries(ids.map((j) => [j, path(rows[j])]))
  assert.deepEqual(
    Object.values(paths)
      .flat()
      .map((h) => h >> 1)
      .sort((a, b) => a - b),
    [...edges.keys()],
  )
  for (const [i, vs] of Object.entries({
    ...rows,
    1: [22, 24],
    2: [2, 9, 8, 4, 3, 2],
    6: [22, 24, 28, 29, 25],
  })) {
    const hs = edges.flatMap((e, j) =>
      e.uses.filter((u) => u.source === +i).map((u) => j * 2 + Number(u.reverse)),
    )
    assert.deepEqual(
      hs.sort((a, b) => a - b),
      path(vs).sort((a, b) => a - b),
    )
  }
  const fans = points.map(() => []),
    ccw = []
  for (const w of walks)
    for (const [i, h] of w.entries()) {
      ccw[h] = w.at(i - 1) ^ 1
      fans[at(h)].push(h)
    }
  assert.deepEqual(
    fans.flat().sort((a, b) => a - b),
    Array.from({ length: 2 * edges.length }, (_, h) => h),
  )

  // Independently recover the input rays from source radii or line
  // directions, using the exact quadratic coordinates at each crossing.
  function ray(h) {
    const v = at(h),
      rawId = edges[h >> 1].uses[0].source,
      source = raw[rawId]
    const f = BigInt(Boolean(h % 2) === edges[h >> 1].uses[0].reverse ? 1 : -1)
    if (Array.isArray(source))
      return [[BigInt(source[3] - source[0]) * f, BigInt(source[4] - source[1]) * f], [0n, 0n], 0]
    const { x, y, u, v: vertical, w, r } = points[v]
    const X = BigInt(x) - BigInt(source.center[0]) * BigInt(w),
      Y = BigInt(y) - BigInt(source.center[1]) * BigInt(w)
    const U = BigInt(u),
      V = BigInt(vertical),
      d = f * (source.clockwise ? -1n : 1n)
    if (fans[v].length > 2) {
      assert.equal(
        X * X + Y * Y + BigInt(r) * (U * U + V * V),
        BigInt(source.radius) ** 2n * BigInt(w) ** 2n,
      )
      if (BigInt(r)) assert.equal(X * U + Y * V, 0n)
    }
    return [[-Y * d, X * d], [-V * d, U * d], Number(d) / source.radius]
  }
  const orig = ccw.map((_, h) => ray(h))
  const op = (h, j, fn) => {
    const [a, b] = orig[h],
      [c, d] = orig[j],
      r = BigInt(points[at(h)].r)
    return sign(fn(a, c) + r * fn(b, d), fn(a, d) + fn(b, c), r)
  }
  const same = (h, j) => op(h, j, det) === 0
  const labs = ccw.map((_, h) => {
    const j = Math.min(...fans[at(h)].filter((t) => same(h, t)))
    return (j + 1) * op(j, h, dot)
  })

  for (const [v, fan] of fans.entries()) {
    const r = BigInt(points[v].r)
    const lo = (h) => lower(...orig[h][0].map((a, i) => sign(a, orig[h][1][i], r)))
    const order = fan.toSorted((h, j) => lo(h) - lo(j) || -op(h, j, det) || orig[h][2] - orig[j][2])
    for (const [i, h] of order.entries()) assert.equal(ccw[h], order[(i + 1) % order.length])
  }

  assert.equal(new Set(labs.map(Math.abs)).size, 58)
  assert.deepEqual(
    [27, 2, 5, 8, 12, 14].map((x) => ccw[link(9, x)]).map((h) => at(h ^ 1)),
    [2, 5, 8, 12, 14, 27],
  )
  return { edges, walks, faces, at, link, paths, fans, ccw, labs }
}

// Each chord rotates its starting tangent by 2 atan(k/32), and the
// tangent by 4 atan(k/32). Source 9 is anchored at its fifth join.
function construct({ paths, edges }, raw) {
  const T = [],
    K = []
  for (const [id, path] of Object.entries(paths)) {
    const j = Number(id),
      k = numerators[j] ?? path.map(() => 0)
    assert.equal(k.length, path.length)
    const z = k.map((p) => [32n, BigInt(p)])
    let a = tangent[j].map(BigInt)
    const start = j === 9 ? 5 : 0
    if (j === 2) {
      let product = [1n, 0n]
      for (const factor of z) {
        assert.ok(product[0] > 0n)
        product = mul(product, factor)
      }
      assert.deepEqual(product, [0n, 57990400n])
    }
    for (let i = start; i < path.length; i++) {
      const h = path[i]
      K[h] = k[i]
      K[h ^ 1] = -k[i]
      T[h] = a
      a = primitive(mul(a, pow4(z[i])))
      T[h ^ 1] = neg(a)
    }
    a = T[path[start]]
    for (let i = start - 1; i >= 0; i--) {
      const h = path[i]
      K[h] = k[i]
      K[h ^ 1] = -k[i]
      T[h ^ 1] = neg(a)
      a = primitive(mul(a, pow4(conj(z[i]))))
      T[h] = a
    }
  }

  for (const [i, edge] of edges.entries())
    for (const { source, reverse } of edge.uses) {
      const a = raw[source],
        s = Array.isArray(a) ? Math.sign(a[2]) : a.clockwise ? -1 : 1
      assert.equal(Math.sign(K[2 * i]) || 0, (reverse ? -s : s) || 0)
    }
  const dirs = edges.map((_, i) => primitive(mul(T[2 * i], sq([32n, BigInt(K[2 * i])]))))
  return { T, K, dirs }
}

// Free positive coefficients of primitive chord directions, identified
// by endpoints. These are the only length parameters from the original
// fit. Solve the remaining 24 coefficients from the bounded walks.
const free = [
  [21, 23, 0x13868b75a8c7b3n << 166n],
  [28, 24, 0x295670ba4eb19n << 101n],
  [24, 22, 0x43a46be6d957fn << 82n],
  [22, 10, 0x1c91c727170177n << 68n],
  [10, 11, 0x1542fec2c3e407n << 49n],
  [34, 37, 1n << 241n],
  [37, 38, 1n << 240n],
  [20, 26, 0x11ccdf0945cfb1n << 185n],
  [26, 36, 0x1b8cc83dae8c15n << 187n],
  [16, 17, 0x81f717a548ed7n << 177n],
  [6, 7, 0x6423dfe724613n << 78n],
  [35, 36, 1n << 241n],
  [36, 37, 1n << 240n],
  [37, 39, 3n << 240n],
  [1, 3, 0xc01a539f6c355n << 172n],
  [28, 30, 0x1443ed2a7ab43bn << 18n],
  [30, 26, 0x2292980d71c6dn << 4n],
  [26, 13, 0x50815b5475n],
  [32, 33, 0x66c83d61ab4c1n << 130n],
  [33, 17, 0xc0f7ab8e232c1n << 145n],
  [12, 9, 0x8a2a88bbf6fa1n << 180n],
  [9, 27, 0x7ef79c46f2ef3n << 180n],
  [27, 29, 0x11ea0b4d2836b5n << 154n],
  [0, 6, 0xbdb22aad94da5n << 187n],
  [6, 15, 0xe2f3a05abe041n << 186n],
  [15, 18, 0x14694772220e79n << 184n],
  [18, 31, 0x15fb75c4667f9bn << 186n],
]

function solve({ edges, link, walks, faces, fans, at }, dirs) {
  const seeds = new Map(free.map(([a, b, m]) => [link(a, b) >> 1, m]))
  assert.equal(seeds.size, 27)
  const n = edges.length
  const piv = faces
    .filter((f) => f.shell !== null)
    .flatMap((f) => [
      [walks[f.shell], 0],
      [walks[f.shell], 1],
    ])
  assert.equal(piv.length, 24)
  // Clear each pivot column over the integers before clearing denominators.
  const rows = piv.map(([w, i]) => {
    const r = edges.map(() => 0n)
    for (const h of w) r[h >> 1] += (h % 2 ? -1n : 1n) * dirs[h >> 1][i]
    return r
  })
  const keys = []
  for (const r of rows) {
    const k = r.findIndex((x, j) => x !== 0n && !seeds.has(j))
    assert(k !== -1)
    keys.push(k)
    for (const t of rows) {
      if (t === r || t[k] === 0n) continue
      const m = t[k],
        u = r[k]
      for (let j = 0; j < n; j++) t[j] = t[j] * u - r[j] * m
      const g = t.reduce(gcd, 0n)
      for (let j = 0; j < n; j++) t[j] /= g
    }
  }
  const den = rows.reduce((d, r, i) => lcm(d, abs(r[keys[i]])), 1n)
  const sol = edges.map((_, j) => (seeds.get(j) ?? 0n) * den)
  for (const [i, r] of rows.entries()) {
    const j = keys[i],
      t = r.reduce((s, x, k) => s - sol[k] * x, 0n)
    assert.equal(t % r[j], 0n)
    sol[j] = t / r[j]
  }
  const g = sol.reduce(gcd, 0n),
    ds = dirs.map((d, i) => times(d, sol[i] / g))
  assert(sol.every((n) => n > 0n))
  const P = []
  P[9] = [0n, 0n]
  const visit = new Set([9])
  for (const a of visit)
    for (const h of fans[a]) {
      const b = at(h ^ 1),
        p = plus(P[a], h % 2 ? neg(ds[h >> 1]) : ds[h >> 1])
      if (P[b]) assert.deepEqual(p, P[b])
      else P[b] = p
      visit.add(b)
    }
  assert.equal(visit.size, 40)
  assert.equal(new Set(P.map((p) => p.join())).size, 40)
  for (const w of walks)
    assert.deepEqual(
      w.reduce((a, h) => plus(a, h % 2 ? neg(ds[h >> 1]) : ds[h >> 1]), [0n, 0n]),
      [0n, 0n],
    )
  return P
}

// Recover each outgoing tangent from the actual coordinates. The only
// coincident rays are at 9, each pair with opposite curvature signs.
function checkRays({ fans, ccw, labs, walks, faces, at }, P, { K, T: expected }) {
  const T = expected.map((t, h) => {
    const dx = sub(P[at(h ^ 1)], P[at(h)])
    const ray = primitive(mul(dx, sq([32n, -BigInt(K[h])])))
    assert.deepEqual(ray, t)
    return ray
  })
  assert.equal(T.length, 102)
  for (const [v, fan] of fans.entries()) {
    const order = fan.toSorted((h, j) => cmp(T[h], T[j]) || Math.sign(K[h]) - Math.sign(K[j]))
    for (const [i, h] of order.entries()) {
      const ref = Math.min(...fan.filter((t) => !det(T[t], T[h])))
      assert.equal((ref + 1) * sgn(dot(T[h], T[ref])), labs[h], 'signed ray at ' + v)
      const j = order[(i + 1) % order.length]
      if (h !== j && !cmp(T[h], T[j])) assert.ok(v === 9 && K[h] < 0 && K[j] > 0)
      assert.equal(ccw[h], j)
    }
  }
  // Count crossings of the positive x axis. A retraced tip contributes
  // a clockwise half turn, an interior cusp a CCW half turn.
  const index = (a, b, d) => (d > 0 ? Number(cmp(a, b) > 0) : d < 0 ? -Number(cmp(a, b) < 0) : 0)
  const winds = walks.map((w) =>
    w.reduce((n, h, i) => {
      const j = w[(i + 1) % w.length],
        a = T[h],
        b = neg(T[h ^ 1]),
        c = T[j]
      const d = sgn(det(b, c)) || (dot(b, c) > 0n ? 0 : j === (h ^ 1) ? -1 : 1)
      return n + index(a, b, K[h]) + index(b, c, d)
    }, 0),
  )

  const exterior = faces.filter((f) => f.shell === null)
  assert.equal(exterior.length, 1)
  const holes = exterior[0].holes
  assert.equal(holes.length, 1)
  assert.deepEqual(
    winds,
    walks.map((_, i) => (i === holes[0] ? -1 : 1)),
  )
  assert.deepEqual(
    faces
      .flatMap((f) => (f.shell === null ? f.holes : [f.shell, ...f.holes]))
      .sort((a, b) => a - b),
    [...walks.keys()],
  )
}

// Clear all center denominators with one positive scale. A circular
// atom lies on the side of its chord selected by the signed bulge.
function intersections(edges, P, K) {
  const D = 128n * K.filter(Boolean).reduce((s, p) => lcm(s, abs(BigInt(p))), 1n)
  const pieces = edges.map(({ from, to }, i) => {
    const a = times(P[from], D),
      b = times(P[to], D),
      v = sub(b, a),
      k = BigInt(K[2 * i])
    if (!k) return { a, b, v, k }
    const o = plus(
      times(plus(P[from], P[to]), D / 2n),
      times(rot(sub(P[to], P[from])), (D / (128n * k)) * (1024n - k * k)),
    )
    const r = norm(sub(a, o))
    assert.equal(r, norm(sub(b, o)))
    return { a, b, v, k, o, r }
  })
  function count(a, b) {
    if (!a.k && b.k) return count(b, a)
    if (!a.k) {
      const d = det(a.v, b.v),
        z = sub(b.a, a.a)
      if (d) {
        const inRange = (t) => t * d >= 0n && abs(t) <= abs(d)
        return Number(inRange(det(z, b.v)) && inRange(det(z, a.v)))
      }
      if (det(z, a.v)) return 0
      const f = dot(z, a.v),
        g = dot(sub(b.b, a.a), a.v)
      const left = f < g ? f : g,
        right = f < g ? g : f
      const l = left < 0n ? 0n : left,
        r = right > norm(a.v) ? norm(a.v) : right
      assert.ok(l >= r, 'overlapping segments')
      return Number(l === r)
    }
    // The radical axis (or line) is n dot (X-a.o) = c. Both roots
    // are (x +/- y sqrt(s))/w. Test closed arcs and segments exactly.
    let n, c
    if (b.k) {
      const u = sub(b.o, a.o)
      if (!norm(u)) {
        assert.notEqual(a.r, b.r, 'coincident circle supports')
        return 0
      }
      n = times(u, 2n)
      c = a.r - b.r + norm(u)
    } else {
      n = rot(b.v)
      c = dot(n, sub(b.a, a.o))
    }
    const w = norm(n),
      s = w * a.r - c * c
    if (s < 0n) return 0
    const x = plus(times(a.o, w), times(n, c)),
      y = rot(n)
    let hits = 0
    for (const h of s ? [y, neg(y)] : [y]) {
      const on = (p) => {
        const z = sub(x, times(p.a, w))
        if (p.k) return sgn(p.k) * sign(det(p.v, z), det(p.v, h), s) <= 0
        const t = dot(z, p.v),
          b = dot(h, p.v)
        return sign(t, b, s) >= 0 && sign(t - w * norm(p.v), b, s) <= 0
      }
      if (on(a) && on(b)) hits++
    }
    return hits
  }

  let checked = 0,
    meet = 0
  for (const [i, p] of pieces.entries())
    for (let j = 0; j < i; j++) {
      const a = edges[i],
        b = edges[j]
      const want = Number([a.from, a.to].some((x) => x === b.from || x === b.to))
      assert.equal(
        count(p, pieces[j]),
        want,
        'unexpected intersection count on edges ' + i + ' and ' + j,
      )
      checked++
      meet += want
    }
  assert.deepEqual([checked, meet], [1275, 119])
}

test('angle/random/198 exact large integer closure and contacts beyond binary64 precision', async () => {
  const { raw, id } = Array.from(mixedAngleCases(199)).at(-1)
  const graph = await computeAlgebraicNetwork(
    raw.map((a) =>
      Array.isArray(a)
        ? { start: [a[0], a[1], 0], bulge: a[2], end: [a[3], a[4], 0] }
        : structuredClone(a),
    ),
  )

  assert.equal(id, 'angle/random/198')
  const data = topology(graph, raw)
  const plan = construct(data, raw)
  const points = solve(data, plan.dirs)
  const bits = points.flat().map((x) => abs(x).toString(2).replace(/0+$/, '').length)
  assert.equal(Math.max(...bits), 986)
  checkRays(data, points, plan)
  intersections(graph.edges, points, plan.K)

  // Move a line tip so the midpoint of 35->36 coincides with the
  // midpoint of the disjoint segment 0->6. Incidence stays unchanged.
  const crossed = points.with(35, sub(plus(points[0], points[6]), points[36]))
  assert.throws(() => intersections(graph.edges, crossed, plan.K), /unexpected intersection count/)
})
