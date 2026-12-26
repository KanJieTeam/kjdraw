import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const sites = [
  [0, -5],
  [4, 3],
  [0, 5],
  [-4, 3],
]
const nominal = 0.875
const ulp = 2 ** -53
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance: 1e-9 })

function source(sign) {
  const ring = (rows) => ({
    closed: true,
    vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
  })
  const box = [
    [-10, -10],
    [10, -10],
    [10, 10],
    [-10, 10],
  ]
  const disk = (x, y, r) => ring([-r, r].map((dx) => [x + dx, y, sign]))
  const contours = [ring(sign > 0 ? box.reverse() : box), ...sites.map(([x, y]) => disk(x, y, 1))]
  if (sign > 0) contours.unshift(disk(0, 0, 24))
  return contours
}

const unit = 1n << 192n
const lift = (x) => BigInt(x * Number(unit))
const square = (x, y) => x * x + y * y
const abs = (x) => (x < 0n ? -x : x)

// Test the actual connected face, including its straight edges. For a
// surviving probe outside every support disk the chord winding is unchanged.
function certify(vertices, sign, step) {
  const probe = lift(2 ** -57)
  const live = step <= nominal
  const active = new Set()
  let winding = 0
  for (const [i, { point, bulge }] of vertices.entries()) {
    const [x, y] = point.map(lift)
    const [u, v] = vertices[(i + 1) % vertices.length].point.map(lift)
    const side = (u - x) * (probe - y) + (v - y) * x
    if (y <= probe && v > probe && side > 0n) winding++
    if (v <= probe && y > probe && side < 0n) winding--
    if (!bulge) {
      assert.ok(side * side > lift(step) ** 2n * square(u - x, v - y), 'probe clears wall')
      continue
    }
    assert.ok(sign * bulge > 0 && Math.abs(bulge) <= 1)
    // The lifted center is (cx,cy)/q. Clear q² before comparing the
    // distance to the center with the sum of radius and step.
    const k = lift(bulge)
    const q = 4n * k * unit
    const f = unit * unit - k * k
    const cx = (x + u) * (q / 2n) - (v - y) * f
    const cy = (y + v) * (q / 2n) + (u - x) * f
    const r2 = square(x * q - cx, y * q - cy)
    const power = (py, d) => {
      const s2 = (q * lift(d)) ** 2n
      const e = square(cx, cy - py * q) - r2 - s2
      return e > 0n ? e * e - 4n * r2 * s2 : -1n
    }
    if (live) assert.ok(power(probe, step) > 0n, 'strict clearance at (0,2^-57)')

    // Both angular tests are affine. Checking the four corners proves
    // the radial feet stay on this finite arc throughout the local box.
    const spans = (a, b) => {
      const X = lift(a / 8) * q - cx
      const Y = lift(b / 8) * q - cy
      return (
        k * ((x * q - cx) * Y - (y * q - cy) * X) > 0n &&
        k * (X * (v * q - cy) - Y * (u * q - cx)) > 0n
      )
    }
    if (![-1, 1].every((a) => spans(a, -1) && spans(a, 1))) continue
    const scale = q * unit
    const site = sites.findIndex(
      ([a, b]) => 100n * (abs(cx - BigInt(a) * scale) + abs(cy - BigInt(b) * scale)) < abs(scale),
    )
    assert.ok(site >= 0 && r2 < 25n * scale * scale)
    assert.ok(
      power(0n, 0.5) > 0n && power(0n, nominal + ulp) < 0n,
      'expanded support covers origin after',
    )
    active.add(site)
  }
  assert.equal(winding, -sign)
  // For z=||p||∞ <= 1/8 some center C has C.p >= .99z. Survival
  // requires 1.73z <= 2C.p-|p|² <= |C|²-(R+step)². The last bound is
  // negative after, and < 12*2 ulps before or at nominal (R<5).
  // Thus any surviving central component is isolated and sub-tolerance.
  assert.equal(active.size, 4, 'four finite supports bound the central passage')
}

// The two surviving regions are reflections. Their far circle intersection
// is (4,-2) and the other endpoints are the cuts on the bottom and side.
function cornerArea() {
  const a = Math.sqrt(24)
  const b = 3 - Math.sqrt(21)
  const segment = (x, y) => {
    const angle = 2 * Math.asin(Math.hypot(x - 4, y + 2) / 10)
    return 12.5 * (angle - Math.sin(angle))
  }
  return ((6 - a) * 4 + 2 * (b + 6)) / 2 - segment(a, -6) - segment(6, b)
}

for (const sign of [-1, 1]) {
  for (const [label, step] of [
    ['before', nominal - ulp],
    ['nominal', nominal],
    ['after', nominal + ulp],
  ]) {
    test(`connected four-hole ${sign < 0 ? 'inset' : 'complement'} ${label} step=${step}`, async () => {
      const initial = await offset(source(sign), sign * 3.125)
      const hole = sign > 0
      const faces = initial.contours.filter((c) => c.hole === hole)
      assert.equal(faces.length, 3)
      const main = faces.reduce((a, b) => (Math.abs(a.area) > Math.abs(b.area) ? a : b))
      assert.ok(main?.closed)
      certify(main.vertices, sign, step)
      const feed = initial.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      if (step <= nominal) {
        await assert.rejects(
          offset(feed, sign * step),
          (error) =>
            error instanceof KJValidationError &&
            error.details?.status === 'refused' &&
            ['validation_failed', 'precision_exhausted'].includes(error.details.code) &&
            error.message === 'Contour operation refused: Offset result lost a surviving island',
          'live sub-tolerance island requires explicit refusal',
        )
        return
      }
      const out = await offset(feed, sign * step)
      const ends = out.contours.filter((c) => c.hole === hole)
      assert.equal(out.contours.length, 2 + Number(hole))
      assert.equal(ends.length, 2)
      const area = cornerArea()
      for (const side of [-1, 1]) {
        const end = ends.find((c) => c.vertices.every(({ point }) => side * point[0] > 0))
        assert.ok(end?.closed && end.vertices.some((v) => sign * v.bulge > 0))
        assert.ok(end.vertices.some(({ point: [x, y] }) => Math.hypot(x - side * 6, y + 6) < 1e-12))
        for (const value of [end.area, measuredArea(end.vertices)])
          assert.ok(Math.abs(value + sign * area) < 1e-12, 'surviving corner area')
      }
      const frame = hole ? Math.PI * 28 ** 2 : 0
      assert.ok(Math.abs(out.area - (frame - sign * 2 * area)) < 1e-11, 'filled area')
    })
  }
}
