import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const first = 2 + 2 ** -24
const control = 1.24
const tolerance = 1e-9
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

function source(sign) {
  const ring = (rows) => ({
    closed: true,
    vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
  })
  const box = [
    [-8, -8],
    [8, -8],
    [8, 8],
    [-8, 8],
  ]
  const contours = [ring(sign < 0 ? box : box.reverse())]
  const disk = (x, y, r, bulge) => ring([-r, r].map((dx) => [x + dx, y, bulge]))
  if (sign > 0) contours.unshift(disk(0, 0, 16, 1))
  for (const x of [-3, 3]) {
    for (const y of [-3, 3]) contours.push(disk(x, y, 1, sign))
  }
  return contours
}

function near(value, expected, limit, label) {
  assert.ok(
    Math.abs(value - expected) <= limit,
    `${label} got ${value}, expected ${expected} within ${limit}`,
  )
}

// Work in fixed point until the near-cancelling circle intersections have
// been formed. The endpoints, bulges and distances here are dyadic.
const unit = 1n << 160n
const lift = (x) => BigInt(x * Number(unit))
const real = (x) => Number(x) / Number(unit)
const abs = (x) => (x < 0n ? -x : x)
const sub = ([x, y], [a, b]) => [x - a, y - b]
const cross = ([x, y], [a, b]) => x * b - y * a
const norm2 = ([x, y]) => x * x + y * y
const point = ({ point: [x, y] }) => [lift(x), lift(y)]

function floorRoot(n) {
  assert.ok(n > 0n, 'positive radicand')
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const y = (x + n / x) / 2n
    if (y >= x) return x
    x = y
  }
}

function support(a, b, step, sign) {
  const A = point(a)
  const B = point(b)
  const [dx, dy] = sub(B, A)
  const k = lift(sign * a.bulge)
  assert.ok(k > 0n && k < unit, 'native concave minor arc')
  const den = 4n * k * unit
  const f = BigInt(sign) * (unit ** 2n - k ** 2n)
  // C-A = (B-A)/2 + (1-bulge²) J(B-A)/(4 bulge).
  const numerator = [(den * dx) / 2n - f * dy, (den * dy) / 2n + f * dx]
  const center = A.map((v, i) => (v * den + numerator[i]) / den)
  const radius = floorRoot(norm2(numerator)) / den + lift(step)
  // For u=(sign Cx,sign Cy), the expanded disk lies in
  // u.P >= |Cx|+|Cy|-sqrt(2)*R. Truncate the center toward zero and
  // round the radius and the last square root outward.
  const bound = abs(center[0]) + abs(center[1]) - floorRoot(2n * (radius + 1n) ** 2n) - 1n
  assert.ok(bound > 0n, 'origin strictly clears the expanded disk')
  for (const coordinate of center) near(real(abs(coordinate)), 3, 1e-12, 'first arc center')
  return { A, B, center, radius, bound }
}

function intersection(a, b, turn) {
  // The centers follow the winding of the pocket. Choose the near root.
  assert.ok(turn * cross(a.center, b.center) > 0n, 'cyclic support order')
  const [x, y] = a.center
  const v = sub(b.center, a.center)
  const [dx, dy] = v
  const z = norm2(v)
  const p = z + a.radius ** 2n - b.radius ** 2n
  const q = turn * floorRoot(4n * z * a.radius ** 2n - p ** 2n)
  const tip = [x + (dx * p - dy * q) / (2n * z), y + (dy * p + dx * q) / (2n * z)]
  for (const { A, B, center } of [a, b]) {
    const ray = sub(tip, center)
    assert.ok(
      turn * cross(sub(A, center), ray) < 0n && turn * cross(ray, sub(B, center)) < 0n,
      'intersection inside finite arcs',
    )
  }
  return tip
}

function segment(t) {
  if (Math.abs(t) > 0.01) return t - Math.sin(t)
  const u = t * t
  return t * u * (1 / 6 - u * (1 / 120 - u / 5040))
}

function reference(vertices, step, sign) {
  const arcs = vertices.map((v, i) => support(v, vertices[(i + 1) % 4], step, sign))
  const turn = BigInt(-sign)
  const tips = arcs.map((arc, i) => intersection(arcs.at(i - 1), arc, turn))
  // Four inward half-planes enclose a rectangle in (x+y,x-y). It lies
  // inside the surviving pocket. The change of coordinates doubles area.
  const [a, b, c, d] = arcs.map((arc) => arc.bound)
  // Round down as well when converting the integer product to binary64.
  const lower = (Number((a + c) * (b + d)) / Number(2n * unit ** 2n)) * (1 - Number.EPSILON)
  // Independently integrate the four chords minus the circular segments.
  let area = 0
  const lengths = tips.map((v, i) => {
    const w = tips[(i + 1) % 4]
    const chord = Math.hypot(...sub(w, v).map(real))
    const radius = real(arcs[i].radius)
    const angle = 2 * Math.asin(chord / (2 * radius))
    area +=
      Number(turn * cross(v, w)) / Number(2n * unit ** 2n) - (radius ** 2 * segment(angle)) / 2
    return chord
  })
  assert.ok(lower > 0 && lower <= area * (1 + 8 * Number.EPSILON), 'positive inscribed area')
  assert.ok(lower >= area * (step === control ? 0.999 : 1 - 1e-9), 'tight area lower bound')
  return {
    area,
    lower,
    tips: tips.map((p) => p.map(real)),
    lengths,
    radii: arcs.map((a) => real(a.radius)),
  }
}

function integrate({ vertices }) {
  let area = 0
  for (const [i, { point, bulge: k }] of vertices.entries()) {
    const [x, y] = point
    const [a, b] = vertices[(i + 1) % vertices.length].point
    const radius = (Math.hypot(a - x, b - y) * (1 + k * k)) / (4 * k)
    area += (x * b - y * a + radius ** 2 * segment(4 * Math.atan(k))) / 2
  }
  return area
}

function regions(out, sign, depth) {
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(out.receipt.backendTolerance, tolerance)
  const complement = sign > 0
  const parts = out.contours.filter((c) => c.hole === complement)
  const frames = out.contours.filter((c) => c.hole !== complement)
  assert.equal(frames.length, Number(complement), 'enclosing frame count')
  if (complement) {
    assert.ok(frames[0].closed)
    near(frames[0].area, Math.PI * (16 + depth) ** 2, 2e-11, 'enclosing circle')
  }
  return parts
}

function firstPocket(out, sign) {
  const parts = regions(out, sign, first)
  assert.equal(parts.length, 9, 'four corners, four side regions and the central pocket')
  const pockets = parts.filter(
    (c) => c.vertices.length === 4 && c.vertices.every((v) => sign * v.bulge > 0),
  )
  assert.equal(pockets.length, 1, 'one four-arc pocket')
  const [ring] = pockets
  assert.ok(ring.closed)
  const r = 1 + first
  const t = 3 - Math.sqrt((first - 2) * (first + 4))
  const theta = 2 * Math.asin(t / (Math.SQRT2 * r))
  const area = -sign * 2 * (t * t - r * r * segment(theta))
  for (const [x, y] of [
    [t, 0],
    [0, t],
    [-t, 0],
    [0, -t],
  ]) {
    assert.ok(
      ring.vertices.some(({ point: [a, b] }) => Math.hypot(x - a, y - b) < 1e-12),
      'first pocket tip',
    )
  }
  near(ring.area, area, 2e-12, 'first pocket area')
  near(integrate(ring), area, 2e-12, 'integrated first pocket')
  return ring.vertices
}

function check(out, sign, step, { area, lower, tips, lengths, radii }) {
  // In a peripheral cell the nearest disk center is at most 3 away on
  // one axis and 5-first-step on the other. Only the pocket survives.
  assert.ok(Math.hypot(3, 5 - first - step) < 1 + first + step)
  const parts = regions(out, sign, first + step)
  assert.equal(parts.length, 1, `missing or extra region, central area >= ${lower}`)
  const [ring] = parts
  assert.ok(ring.closed && -sign * ring.area > 0, 'positive central region')
  assert.equal(ring.vertices.length, 4, 'four native arcs after refeed')
  const measured = -sign * integrate(ring)
  // Test the hole independently because subtracting its area from the
  // enclosing circle can leave the binary64 total completely unchanged.
  const chord = Math.min(...lengths)
  const relative = Math.min(1e-6, 4e-12 / chord)
  for (const value of [-sign * ring.area, measured]) {
    assert.ok(value >= lower * (1 - relative), `area ${value} below inscribed bound ${lower}`)
    near(value, area, relative * area, 'central area')
  }
  near(measured, -sign * ring.area, area * 1e-12, 'integrated vs reported area')
  if (sign < 0) near(out.area, area, relative * area, 'filled area')
  else near(out.area, Math.PI * (16 + first + step) ** 2 - area, 2e-11, 'filled complement')

  const limit = Math.min(1e-12, chord * 1e-6)
  const distance = (p, q) => Math.hypot(...sub(p, q))
  const start = ring.vertices.findIndex((v) => distance(v.point, tips[0]) <= limit)
  assert.ok(start >= 0, 'first intersection on returned supports')
  for (const [i, tip] of tips.entries()) {
    const { point: p, bulge } = ring.vertices[(start + i) % 4]
    const q = ring.vertices[(start + i + 1) % 4].point
    near(distance(p, tip), 0, limit, `tip ${i}`)
    const expected = Math.tan(Math.asin(distance(p, q) / (2 * radii[i])) / 2)
    assert.ok(sign * bulge > 0, 'native arc orientation')
    near(sign * bulge, expected, expected * 1e-6, 'bulge from written chord')
  }
}

for (const sign of [-1, 1]) {
  for (const [step, short] of [
    [control, false],
    [1.2426406256519957, false],
    [1.2426406275146267, true],
  ]) {
    test(`axial grid ${sign < 0 ? 'inset' : 'complement'} refeed ${step}`, async (t) => {
      const initial = await offset(source(sign), sign * first)
      const expected = reference(firstPocket(initial, sign), step, sign)
      assert.ok(
        expected.lengths.every((length) => (short ? length < tolerance : length > tolerance)),
        'predicted chord lengths relative to the short-edge threshold',
      )
      const feed = initial.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      let out
      try {
        out = await offset(feed, sign * step)
      } catch (error) {
        if (!short) throw error
        assert.equal(error.name, 'KJValidationError')
        assert.equal(error.details?.status, 'refused')
        assert.match(error.message, /^Contour operation refused: .+/)
        t.diagnostic(error.message)
        return
      }
      check(out, sign, step, expected)
    })
  }
}
