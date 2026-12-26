import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const far = 400000
const ring = (points, bulge = 0) => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge })),
})
const disk = (x) =>
  ring(
    [
      [x, -1],
      [x, 1],
    ],
    1,
  )
const source = {
  A: disk(0.1),
  B: disk(far),
  S: ring([
    [-far - 1, -1],
    [-far + 1, -1],
    [-far + 1, 1],
    [-far - 1, 1],
  ]),
}
const orders = ['ABS', 'ASB', 'BAS', 'BSA', 'SAB', 'SBA']
const offset = (rings, d) =>
  computePlanarContours({
    operation: 'offset',
    distance: -d,
    tolerance,
    contours: rings.map(({ closed, vertices }) => ({ closed, vertices })),
  })

// All binary64 inputs in these chains are exact on this grid. Decide
// survival before rounding any square root or subtracting nearly equal radii.
const unit = 1n << 256n
const scale = Number(unit)
const fixed = (x) => BigInt(x * scale)
const real = (x) => Number(x) / scale
const sub = ([x, y], [u, v]) => [x - u, y - v]
const cross = ([x, y], [u, v]) => x * v - y * u
const norm2 = ([x, y]) => x * x + y * y

function isqrt(n) {
  assert.ok(n > 0n)
  let a = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const b = (a + n / a) / 2n
    if (b >= a) return a
    a = b
  }
}

// Two equal positive minor arcs bound a lens. With half chord a and
// bulge b, the actual inradius is ab and the support centers are at
// +/-h = +/-a(1-b^2)/(2b). Each support radius shrinks to h + (ab-d).
function lens(points, vertices, d) {
  const b = fixed(vertices[0].bulge)
  assert.ok(b > 0n && b <= unit && b === fixed(vertices[1].bulge))
  const length2 = norm2(sub(points[1], points[0]))
  if (length2 * b * b <= 4n * d * d * unit * unit) return null
  const a = isqrt(length2) / 2n
  const w = real((a * b) / unit - d)
  const h = real((a * (unit * unit - b * b)) / (2n * b * unit))
  const half = Math.sqrt(w * (w + 2 * h))
  const area = 2 * ((h + w) ** 2 * Math.atan2(half, h) - h * half)
  const center = points[0].map((x, i) => real((x + points[1][i]) / 2n))
  assert.ok(area > 0)
  return { area, span: 2 * half, center }
}

// The west square can return with slightly sloping edges. Use its four
// actual inward half-planes, including any width lost at world writeback.
function quadrilateral(points, d) {
  const center = [0, 1].map((i) => points.reduce((s, p) => s + p[i], 0n) / 4n)
  const lines = []
  for (const [i, p] of points.entries()) {
    const edge = sub(points[(i + 1) % 4], p)
    const l2 = norm2(edge)
    const side = (q) => cross(edge, sub(q, p))
    const projections = points.map(side)
    assert.ok(
      projections.every((t) => t >= 0n),
      'convex CCW walls',
    )
    const width = projections.reduce((a, b) => (a > b ? a : b))
    if (width * width <= 4n * d * d * l2) return null
    const t = side(center)
    lines.push({ edge, level: cross(edge, p) + d * isqrt(l2), clear: t > 0n && t * t > d * d * l2 })
  }
  assert.ok(
    lines.every((l) => l.clear),
    'strict interior witness in the returned quadrilateral',
  )
  const tips = lines.map(({ edge: a, level: u }, i) => {
    const { edge: b, level: v } = lines.at(i - 1)
    const det = cross(a, b)
    return a.map((x, j) => (u * b[j] - v * x) / det)
  })
  const twice = tips.reduce((s, p, i) => s + cross(tips.at(i - 1), p), 0n)
  assert.ok(twice > 0n)
  const lengths = tips.map((p, i) => real(isqrt(norm2(sub(p, tips.at(i - 1))))))
  return {
    area: Number(twice) / (2 * scale * scale),
    span: Math.min(...lengths),
    tips: tips.map((p) => p.map(real)),
  }
}

function reference({ vertices }, distance) {
  const points = vertices.map(({ point: [x, y] }) => [fixed(x), fixed(y)])
  if (points.length === 2) return lens(points, vertices, fixed(distance))
  assert.ok(points.length === 4 && vertices.every((v) => v.bulge === 0))
  return quadrilateral(points, fixed(distance))
}

// Integrate the returned boundary about a local origin, independently
// of both the support intersections and the SDK's signed area.
function integral(vertices) {
  const origin = vertices[0].point
  return vertices.reduce((sum, { point: p, bulge: b }, i) => {
    const q = vertices[(i + 1) % vertices.length].point
    const angle = 4 * Math.atan(b)
    const r2 = b ? (norm2(sub(p, q)) * (1 + b * b) ** 2) / (16 * b * b) : 0
    return sum + (cross(sub(p, origin), sub(q, origin)) + r2 * (angle - Math.sin(angle))) / 2
  }, 0)
}

function checkRing({ vertices, closed, hole, area }, ref) {
  assert.ok(closed && !hole && area > 0, 'surviving CCW island')
  const measured = integral(vertices)
  assert.ok(measured > 0 && Math.abs(area / measured - 1) < 1e-12, 'reported signed area')
  if (ref.center) {
    assert.ok(vertices.length === 2 && vertices.every((v) => v.bulge > 0), 'two native arcs')
    const [p, q] = vertices.map((v) => v.point)
    for (const [i, x] of ref.center.entries()) assert.ok(Math.abs((p[i] + q[i]) / 2 - x) < 1e-12)
    const span = Math.hypot(...sub(p, q))
    // Unit-scale input rounding is amplified as the chord shrinks. Cap
    // the relative error so even a 1e-18 area has a meaningful check.
    const relative = Math.min(1e-7, (16 * Number.EPSILON) / ref.span)
    assert.ok(Math.abs(span / ref.span - 1) < relative, 'surviving lens chord')
    assert.ok(Math.abs(measured / ref.area - 1) < relative, `lens area ${measured} vs ${ref.area}`)
  } else {
    assert.ok(vertices.length === 4 && vertices.every((v) => v.bulge === 0))
    const tips = [...ref.tips]
    for (const { point } of vertices) {
      const [x, y] = point
      const j = tips.findIndex(([u, v]) => Math.abs(x - u) <= 2 ** -34 && Math.abs(y - v) < 1e-15)
      assert.ok(j >= 0, 'intersection of shifted walls')
      tips.splice(j, 1)
    }
    // The two x coordinates are rounded on the 2^-34 world grid.
    assert.ok(Math.abs(measured - ref.area) < 2 ** -33 * Math.sqrt(ref.area), 'west island area')
  }
}

function site({ vertices }) {
  const x = vertices[0].point[0]
  return x < -far / 2 ? 'S' : x > far / 2 ? 'B' : 'A'
}

async function chain(t, steps, start, allowShort) {
  let current = source
  for (const [i, d] of steps.entries()) {
    const order = [...orders[(start + i) % orders.length]].filter((key) => current[key])
    const input = order.map((key) => current[key])
    const refs = order.map((key) => [key, reference(current[key], d)]).filter(([, r]) => r)
    const shortest = Math.min(...refs.map(([, r]) => r.span))
    if (i < steps.length - 1) assert.equal(refs.length, 3, 'all three islands still have clearance')
    let out
    try {
      out = await offset(input, d)
    } catch (e) {
      if (!allowShort || shortest >= tolerance) throw e
      assert.ok(e instanceof KJValidationError)
      assert.equal(e.details?.status, 'refused')
      assert.ok(['validation_failed', 'precision_exhausted'].includes(e.details.code))
      assert.match(
        e.message,
        /collapsed a boundary edge|cannot preserve a surviving circular boundary|lost a surviving island/i,
      )
      t.diagnostic(`short chord refused at step ${i + 1}, length ${shortest}, ${e.details.code}`)
      return
    }
    const keys = out.contours.map(site).sort()
    assert.deepEqual(
      keys,
      refs.map(([key]) => key).sort(),
      `surviving islands at step ${i + 1}, d=${d}`,
    )
    current = Object.fromEntries(out.contours.map((c) => [site(c), c]))
    for (const [key, ref] of refs) checkRing(current[key], ref)
    const total = out.contours.reduce((sum, c) => sum + integral(c.vertices), 0)
    if (!refs.length) assert.equal(out.area, 0)
    else assert.ok(Math.abs(out.area / total - 1) < 1e-12, 'net area of actual boundaries')
  }
}

// Stop just before nominal extinction, then feed the actual tiny islands
// back once more. The 0.1 and 0.25 prefixes need not produce the same b.
const residual = (prefix, remaining, k) => [...prefix, remaining - 2 ** -k, 2 ** (1 - k)]
const regular = [
  [0.1, 0.9],
  [0.5, 0.5],
  [0.1, 0.91],
  [0.1, 0.4, 0.5],
  [0.125, 0.375, 0.5],
  [0.1, 0.8, 0.11],
  [0.25, 0.25, 0.25, 0.25],
  [0.1, 0.1, 0.1, 0.75],
  ...[27, 28, 29, 30].map((k) => residual([0.1], 0.9, k)),
  residual([0.25], 0.75, 30),
  residual([0.1, 0.4], 0.5, 30),
  residual([0.1, 0.4], 0.5, 27),
]
const critical = [
  [0.1, 0.8, 0.1],
  [0.1, 0.2, 0.3, 0.4],
  [0.1, 0.1, 0.1, 0.7],
  [0.5, 0.5 - 2 ** -54],
  residual([0.1], 0.9, 31),
]
for (const [label, cases, allowShort] of [
  ['three islands', regular, false],
  ['short chord check', critical, true],
]) {
  for (const steps of cases) {
    for (const [start, order] of orders.entries()) {
      test(`${label}, ${order}, inset ${steps.join(' + ')}`, (t) =>
        chain(t, steps, start, allowShort))
    }
  }
}
