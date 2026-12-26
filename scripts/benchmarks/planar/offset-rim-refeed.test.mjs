import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', tolerance, contours, distance })
const ring = (points, bulge = 0) => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge })),
})

// The box start, signed unit radius and contour order determine the actual
// first writeback. Vertical diameters are islands in the reversed square.
function layout([x, y], [dx, dy], sites, boxLast = false) {
  const sign = dy ? 1 : -1
  const box = ring([
    [x, y],
    [sign * y, -sign * x],
    [-x, -y],
    [-sign * y, sign * x],
  ])
  const disks = sites.map(([u, v]) =>
    ring(
      [
        [u - dx, v - dy],
        [u + dx, v + dy],
      ],
      sign,
    ),
  )
  const frame = [box]
  if (dy) {
    const r = boxLast ? -24 : 24
    frame.unshift(
      ring(
        [
          [0, -r],
          [0, r],
        ],
        1,
      ),
    )
  }
  const contours = boxLast ? [...disks, ...frame.reverse()] : [...frame, ...disks]
  return { sign, sites, contours }
}

const layouts = {
  g01: layout(
    [-10, -10],
    [0, 1],
    [
      [4, 3],
      [3, -4],
      [-3, -4],
      [0, 5],
    ],
  ),
  g11: layout(
    [10, -10],
    [0, 1],
    [
      [4, -3],
      [3, 4],
      [-3, 4],
      [0, -5],
    ],
    true,
  ),
  g22: layout(
    [10, 10],
    [-1, 0],
    [
      [-4, 3],
      [4, 3],
      [4, -3],
      [-5, 0],
    ],
  ),
  g30: layout(
    [10, 10],
    [-1, 0],
    [
      [-5, 0],
      [4, -3],
      [5, 0],
      [4, 3],
    ],
  ),
  g32: layout(
    [10, -10],
    [-1, 0],
    [
      [-5, 0],
      [-4, -3],
      [4, -3],
      [4, 3],
    ],
    true,
  ),
  g48: layout(
    [-10, -10],
    [1, 0],
    [
      [5, 0],
      [0, 5],
      [-5, 0],
      [4, -3],
    ],
  ),
  g50: layout(
    [-10, 10],
    [1, 0],
    [
      [-4, -3],
      [3, -4],
      [4, 3],
      [-5, 0],
    ],
    true,
  ),
  g60: layout(
    [-10, -10],
    [1, 0],
    [
      [5, 0],
      [4, 3],
      [0, 5],
      [-5, 0],
      [-3, -4],
    ],
  ),
  g68: layout(
    [10, -10],
    [-1, 0],
    [
      [-4, 3],
      [-4, -3],
      [0, -5],
      [4, -3],
      [5, 0],
    ],
    true,
  ),
}

// Group, first distance, terminal step index and first shrinking ring count.
const cases = [
  ['g01', 3.75, 3, 2],
  ['g11', 3.125, 3, 6],
  ['g11', 3.125, 4, 6],
  ['g11', 3.75, 4, 2],
  ['g22', 3.75, 3, 3],
  ['g30', 3.75, 4, 3],
  ['g32', 3.75, 4, 3],
  ['g48', 3.75, 3, 4],
  ['g50', 3.75, 4, 2],
  ['g60', 3.125, 4, 4],
  ['g68', 3.75, 3, 2],
]

const sub = ([x, y], [u, v]) => [x - u, y - v]
const dot = ([x, y], [u, v]) => x * u + y * v
const cross = ([x, y], [u, v]) => x * v - y * u
const norm2 = (v) => dot(v, v)
const unit = 1n << 192n
const lift = (x) => BigInt(x * Number(unit))

// Certify a whole box within distance d of one finite edge. A segment's
// strip and an arc's angular sector intersected with its expanded disk
// are convex. For the arc also bound the box outside the supporting disk.
function blocker(a, b, k, d) {
  const e = sub(b, a)
  if (!k) {
    return (box) =>
      box.every(
        (p) =>
          dot(sub(p, a), e) >= 0n &&
          dot(sub(p, b), e) <= 0n &&
          cross(e, sub(p, a)) ** 2n <= d * d * norm2(e),
      )
  }
  const den = 4n * k * unit
  const f = unit ** 2n - k * k
  const center = [(a[0] + b[0]) * (den / 2n) - e[1] * f, (a[1] + b[1]) * (den / 2n) + e[0] * f]
  const ray = ([x, y]) => [x * den - center[0], y * den - center[1]]
  const start = ray(a)
  const end = ray(b)
  const r2 = norm2(start)
  const d2 = (den * d) ** 2n
  return (box) => {
    const rays = box.map(ray)
    const nearest = rays[0].map((u, i) => {
      const v = rays[3][i]
      return u * v <= 0n ? 0n : u * u < v * v ? u : v
    })
    if (norm2(nearest) < r2) return false
    return rays.every((v) => {
      if (k * cross(start, v) < 0n || k * cross(v, end) < 0n) return false
      const excess = norm2(v) - r2 - d2
      return excess <= 0n || excess * excess <= 4n * r2 * d2
    })
  }
}

// Check the actual binary64 readback at the possible sub-tolerance events.
// On the nominal radius-5 circles, intersections are 0 and the sum of
// the two centers. Only sums on a wall can make a second vanishing pocket.
function excludePocket(vertices, anchor, step, sign) {
  const d = lift(step)
  const half = unit >> 10n
  const points = vertices.map(({ point }) => sub(point.map(lift), anchor.map(lift)))
  // Inward minor arcs keep the face inside the vertex hull. A ball of
  // radius d about a surviving point must fit inside its bounding box.
  assert.ok(vertices.every((v) => sign * v.bulge >= 0 && Math.abs(v.bulge) <= 1))
  for (const i of [0, 1]) {
    if (points.every((p) => p[i] >= half - d) || points.every((p) => p[i] <= d - half)) return
  }
  const blocks = points.map((a, i) =>
    blocker(a, points[(i + 1) % points.length], lift(vertices[i].bulge), d),
  )
  let visited = 0
  function cover(x, y, size) {
    assert.ok(++visited <= 4096 && size > 1n, `inconclusive clearance near ${anchor}`)
    const box = [
      [x, y],
      [x, y + size],
      [x + size, y],
      [x + size, y + size],
    ]
    if (blocks.some((blocked) => blocked(box))) return
    if (points.some((a) => box.every((p) => norm2(sub(p, a)) <= d * d))) return
    const h = size / 2n
    for (const u of [x, x + h]) for (const v of [y, y + h]) cover(u, v, h)
  }
  cover(-half, -half, 2n * half)
}

// Reflect each exposed corner to (+w,+w). The two nearest wall hits
// identify its limiting disks. Both centers have length 5, so their far
// intersection is a scalar multiple of their sum, even one ULP past 4.
function rims(sites, extra) {
  const w = 6 - extra
  const r = 5 + extra
  const expected = []
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const reflect = ([x, y]) => [sx * x, sy * y]
      const centers = sites.map(reflect)
      if (centers.some((c) => norm2(sub([w, w], c)) <= r * r)) continue
      const hit = (i) =>
        centers
          .map((c) => ({
            c,
            t: c[i] + Math.sqrt(r * r - (w - c[1 - i]) ** 2),
          }))
          .filter((h) => Number.isFinite(h.t))
          .sort((a, b) => b.t - a.t)[0]
      const top = hit(0)
      const right = hit(1)
      const sum = top.c.map((x, i) => x + right.c[i])
      const scale = (1 + Math.sqrt(1 + (4 * extra * (10 + extra)) / norm2(sum))) / 2
      const [u, v] = sum.map((x) => x * scale)
      const tips = [
        [w, w],
        [top.t, w],
        [u, v],
        [w, right.t],
      ]
      const segment = ([x, y]) => {
        const angle = 2 * Math.asin(Math.hypot(u - x, v - y) / (2 * r))
        return (r * r * (angle - Math.sin(angle))) / 2
      }
      const quad = ((w - top.t) * (w - v) + (w - right.t) * (w - u)) / 2
      expected.push({ tips: tips.map(reflect), area: quad - segment(tips[1]) - segment(tips[3]) })
    }
  }
  return expected
}

// Green's integral of the returned chords plus signed circular segments.
function integral(vertices) {
  const origin = vertices[0].point
  return vertices.reduce((sum, { point: p, bulge: k }, i) => {
    const q = vertices[(i + 1) % vertices.length].point
    const l2 = norm2(sub(q, p))
    assert.ok(l2 > tolerance ** 2, 'noncollapsed chord')
    const theta = 4 * Math.atan(k)
    const segment =
      Math.abs(k) < 1e-4
        ? k * (1 / 3 + (k * k) / 15)
        : ((1 + k * k) ** 2 * (theta - Math.sin(theta))) / (32 * k * k)
    return sum + cross(sub(p, origin), sub(q, origin)) / 2 + l2 * segment
  }, 0)
}

function near(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-10, `${label}: ${actual} vs ${expected}`)
}

function parts({ contours, area }, sign, count, depth) {
  const hole = sign > 0
  const shrinking = contours.filter((c) => c.hole === hole)
  assert.equal(shrinking.length, count, 'shrinking regions')
  assert.equal(contours.length, count + Number(hole), 'only the complement has a frame')
  let total = 0
  for (const c of contours) {
    assert.ok(c.closed && (c.hole ? c.area < 0 : c.area > 0), 'closed and oriented')
    const measured = integral(c.vertices)
    near(measured, c.area, 'integrated ring')
    total += measured
    if (hole && !c.hole) near(measured, Math.PI * (24 + depth) ** 2, 'outer circle')
  }
  near(total, area, 'integrated net area')
  return shrinking
}

for (const [group, first, j, count] of cases) {
  test(`rim refeed ${group}-f${first}-j${j}`, async () => {
    const { contours, sites, sign } = layouts[group]
    const extra = j === 4 ? 2 ** -50 : 0
    const step = 4 - first + extra
    const initial = await offset(contours, sign * first)
    const anchors = [[0, 0]]
    for (const [i, [x, y]] of sites.entries()) {
      for (const [u, v] of sites.slice(0, i)) {
        if (Math.max(Math.abs(x + u), Math.abs(y + v)) === 6) anchors.push([x + u, y + v])
      }
    }
    for (const c of parts(initial, sign, count, first)) {
      for (const p of anchors) excludePocket(c.vertices, p, step, sign)
    }

    const expected = rims(sites, extra)
    const feed = initial.contours.map(({ closed, vertices }) => ({ closed, vertices }))
    const out = await offset(feed, sign * step)
    const remaining = parts(out, sign, expected.length, 4 + extra)
    let net = sign > 0 ? Math.PI * (28 + extra) ** 2 : 0
    for (const { tips, area } of expected) {
      const has = (c, p) => c.vertices.some((v) => norm2(sub(v.point, p)) < tolerance ** 2)
      const i = remaining.findIndex((c) => has(c, tips[0]))
      assert.ok(i >= 0, `missing corner ${tips[0]}`)
      const [rim] = remaining.splice(i, 1)
      assert.ok(
        tips.every((p) => has(rim, p)),
        'both wall hits and the disk intersection',
      )
      const arcs = rim.vertices.filter((v) => v.bulge !== 0)
      assert.ok(arcs.length >= 2 && arcs.every((v) => sign * v.bulge > 0), 'native inward arcs')
      near(-sign * rim.area, area, 'analytic corner area')
      net -= sign * area
    }
    near(out.area, net, 'analytic net area')
  })
}
