import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const u = 2 ** -53
const winding = (j) => (j % 2 === 0 ? 1 : -1)
const radius = (n, j) => 20 * (n - j)
const ring = (x, y, bulge) => ({
  closed: true,
  vertices: [-1, 1].map((s) => ({ point: [s * x, s * y, 0], bulge })),
})

// This grid represents k, the actual binary64 offset and the tolerance
// exactly. In particular, 5(1-u) exceeds its rounded product by 3u.
const unit = 1n << 96n
const fixed = (x) => BigInt(x * Number(unit))

// The two support centers are h from the origin. After shrinking both
// disks, the residual sagitta is g = 5k-d and the squared half chord is
// g(5/k-d). Compare the full chord to the cutoff before taking a root.
function lens(k, d) {
  const b = fixed(k)
  const delta = fixed(d)
  const gap = 5n * b - delta
  assert.equal(5n * b - fixed(5 * k), k === 1 - u ? 3n * fixed(u) : 0n)
  if (gap <= 0n) return { state: 'extinct' }
  const product = gap * (5n * unit * unit - delta * b)
  if (4n * product < b * fixed(tolerance) ** 2n) return { state: 'short chord' }

  const a = Math.sqrt(Number(product) / Number(b)) / Number(unit)
  const g = Number(gap) / Number(unit)
  const h = (5 * (1 - k) * (1 + k)) / (2 * k)
  // Expand the two circular segments for a shallow lens to avoid
  // cancellation between the sector and its inscribed triangle.
  let area
  if (a < 1e-3 * h) {
    const z = (a / h) ** 2
    area = ((4 * a ** 3) / (3 * h)) * (1 - z / 5 + (3 * z * z) / 35)
  } else {
    area = 2 * ((h + g) ** 2 * Math.atan2(a, h) - h * a)
  }
  return { state: 'live', half: a, bulge: g / a, area }
}

// With two vertices the chord contributions cancel. Integrate each
// directed arc from the actual chord and bulge, including very small sweeps.
function segment(chord, b) {
  const r = (chord * (1 + b * b)) / (4 * b)
  const theta = 4 * Math.atan(b)
  const excess =
    Math.abs(theta) < 1e-3
      ? (theta ** 3 / 6) * (1 - theta ** 2 / 20 + theta ** 4 / 840)
      : theta - Math.sin(theta)
  return (r * r * excess) / 2
}

function near(actual, expected, label) {
  assert.ok(Math.abs(actual / expected - 1) < 1e-12, `${label} got ${actual}, expected ${expected}`)
}

function checkRing(c, j, ref) {
  const sign = winding(j)
  assert.ok(c.closed)
  assert.equal(c.hole, sign < 0, `depth ${j} hole flag`)
  assert.equal(c.vertices.length, 2, `depth ${j} native arcs`)
  const [p, q] = c.vertices.map((v) => v.point)
  const chord = Math.hypot(p[0] - q[0], p[1] - q[1])
  near(chord, 2 * ref.half, `depth ${j} chord`)
  assert.ok(Math.hypot(p[0] + q[0], p[1] + q[1]) < 1e-12 * chord, 'opposite endpoints')
  // Only a noncircular lens has a unique chord direction.
  if (ref.bulge !== 1) {
    assert.ok(Math.abs(4 * p[0] - 3 * p[1]) < 1e-12 * chord, 'inclined lens chord')
  }
  let measured = 0
  for (const { bulge } of c.vertices) {
    near(bulge, sign * ref.bulge, `depth ${j} directed bulge`)
    measured += segment(chord, bulge)
  }
  near(measured, sign * ref.area, `depth ${j} integrated area`)
  near(c.area, sign * ref.area, `depth ${j} reported area`)
  return sign * ref.area
}

for (let n = 2; n <= 13; n++) {
  for (const k of [1, 1 - u, 0.75]) {
    for (const m of [29, 30, 31, Infinity]) {
      const d = 5 * k - 2 ** -m
      const distance = -winding(n - 1) * d
      const inner = lens(k, d)
      test(`nested lens n=${n} k=${k} m=${m}, ${inner.state}`, async () => {
        const contours = Array.from({ length: n - 1 }, (_, j) => ring(radius(n, j), 0, winding(j)))
        contours.push(ring(3, 4, winding(n - 1) * k))
        const result = computePlanarContours({ operation: 'offset', distance, tolerance, contours })
        if (inner.state === 'short chord') {
          await assert.rejects(result, (e) => {
            assert.ok(e instanceof KJValidationError)
            assert.equal(e.details?.status, 'refused')
            assert.equal(e.details.code, 'validation_failed')
            assert.match(e.message, /World writeback collapsed a boundary edge/)
            return true
          })
          return
        }

        // Even after opposite offsets, neighbouring outer radii differ
        // by at least 10. Recover depth geometrically, independent of SDK order.
        const out = await result
        assert.equal(out.contours.length, inner.state === 'live' ? n : n - 1)
        const extent = (c) => Math.hypot(...c.vertices[0].point)
        const rings = out.contours.toSorted((a, b) => extent(b) - extent(a))
        let net = 0
        for (let j = 0; j < n - 1; j++) {
          const r = radius(n, j) + winding(j) * distance
          net += checkRing(rings[j], j, { half: r, bulge: 1, area: Math.PI * r * r })
        }
        if (inner.state === 'live') net += checkRing(rings[n - 1], n - 1, inner)
        near(out.area, net, 'net area of nested contours')
      })
    }
  }
}
