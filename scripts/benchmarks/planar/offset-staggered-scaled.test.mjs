import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const s = 2 ** 15
const tolerance = 1e-9
const triple = [
  [-3, -4],
  [3, -4],
  [0, 5],
]
const quad = [
  [-4, -3],
  [3, -4],
  [4, 3],
  [-3, 4],
]
const length = ([x, y], [u, v]) => Math.hypot(x - u, y - v)
const cross = ([x, y], [u, v]) => x * v - y * u

function source(centers, hole) {
  const ring = (rows) => ({
    closed: true,
    vertices: rows.map(([x, y, bulge = 0]) => ({ point: [s * x, s * y, 0], bulge })),
  })
  const box = (w) => [
    [-w, -w],
    [w, -w],
    [w, w],
    [-w, w],
  ]
  const contours = [ring(hole ? box(10).reverse() : box(10))]
  for (const [x, y] of centers) {
    contours.push(ring([-1, 1].map((dx) => [x + dx, y, hole ? 1 : -1])))
  }
  // At this scale a radius-24s circular frame exceeds the input precision budget.
  if (hole) contours.unshift(ring(box(16)))
  return contours
}

// Every center is L from the origin. Compute L²-R² before rounding R.
// Tangents at the nearest points bound an inscribed triangle or square.
function reference(n, gap) {
  const L = 5 * s
  const power = gap * (2 * L - gap)
  let tips, lower
  if (n === 4) {
    // In the orthonormal basis (4,3)/5, (-3,4)/5 the tips are (±t,±t).
    // The near root satisfies 2t(L-t) = power.
    const t = power / (L + Math.sqrt(L * L - 2 * power))
    tips = [
      [1, 7],
      [-7, 1],
      [-1, -7],
      [7, -1],
    ].map(([x, y]) => [(x * t) / 5, (y * t) / 5])
    lower = 4 * gap ** 2
  } else {
    // On the two oblique bisectors x=±3y. The bottom tip is (0,-v).
    const y = power / (5 * s + Math.sqrt(25 * s * s - 10 * power))
    const v = power / (4 * s + Math.sqrt(16 * s * s - power))
    tips = [
      [0, -v],
      [3 * y, y],
      [-3 * y, y],
    ]
    lower = (27 / 4) * gap ** 2
  }
  const radius = L - gap
  let area = 0
  const chords = tips.map((p, i) => {
    const q = tips[(i + 1) % n]
    const chord = length(p, q)
    const angle = 2 * Math.asin(chord / (2 * radius))
    // The sweeps are below 1e-8. Direct angle - sin(angle) rounds to zero.
    area += cross(p, q) / 2 - (radius * radius * angle ** 3) / 12
    return chord
  })
  const shortest = Math.min(...chords)
  assert.ok(shortest > tolerance, `all central chords writable, shortest ${shortest}`)
  assert.ok(area >= lower * (1 - 1e-14) && area <= lower * (1 + 1e-7))
  return { tips, lower, area, shortest, radius }
}

function near(value, expected, limit, label) {
  assert.ok(Math.abs(value - expected) <= limit, `${label} got ${value}, expected ${expected}`)
}

function checkIsland(ring, { tips, lower, area, shortest, radius }) {
  const n = tips.length
  assert.equal(ring.vertices.length, n, 'one native arc per disk')
  const rows = ring.vertices.map(({ point: [x, y], bulge }, i) => [
    x,
    y,
    ring.hole ? -ring.vertices.at(i - 1).bulge : bulge,
  ])
  if (ring.hole) rows.reverse()
  const reported = ring.hole ? -ring.area : ring.area
  near(reported, area, area * 2e-12, 'central area')
  const limit = shortest * 2e-12
  const start = rows.findIndex((p) => length(p, tips[0]) <= limit)
  assert.ok(start >= 0, 'first central intersection')
  let measured = 0
  for (const [i, tip] of tips.entries()) {
    const p = rows[(start + i) % n]
    const q = rows[(start + i + 1) % n]
    const chord = length(p, q)
    near(length(p, tip), 0, limit, `tip ${i}`)
    assert.ok(chord > tolerance && p[2] < 0, 'writable clockwise arc')
    const sine = chord / (2 * radius)
    const k = sine / (1 + Math.sqrt(1 - sine * sine))
    near(-p[2], k, k * 1e-6, `bulge ${i}`)
    // Signed segment integral from the returned bulge, relative error O(b²).
    measured += cross(p, q) / 2 + (chord ** 2 * p[2]) / 3
  }
  assert.ok(Math.min(reported, measured) >= lower * (1 - 2e-12), 'inscribed area bound')
  near(measured, area, area * 2e-12, 'integrated central area')
}

for (const [centers, counts] of [
  [quad, [39, 41, 43, 2 ** 24]],
  [triple, [27, 33, 2 ** 24]],
]) {
  for (const m of counts) {
    for (const hole of [false, true]) {
      test(`scaled staggered ${centers.length} disks m=${m} ${hole ? 'complement' : 'inset'}`, async () => {
        const gap = m * 2 ** -36
        const d = 4 * s - gap
        const ref = reference(centers.length, gap)
        const out = await computePlanarContours({
          operation: 'offset',
          contours: source(centers, hole),
          distance: hole ? d : -d,
          tolerance,
        })
        assert.equal(out.receipt.backendTolerance, tolerance)
        const parts = out.contours.filter((c) => c.hole === hole)
        assert.equal(out.contours.length - parts.length, Number(hole), 'enclosing frame count')
        if (hole) {
          const frame = out.contours.find((c) => c.hole === false)
          assert.ok(frame?.closed && frame.area > 0, 'closed counterclockwise outer frame')
          // The expanded square adds four strips and four quarter disks.
          const expected = (32 * s) ** 2 + 128 * s * d + Math.PI * d ** 2
          const limit = 32 * Number.EPSILON * expected
          near(frame.area, expected, limit, 'reported frame area')
          near(measuredArea(frame.vertices), expected, limit, 'signed frame area from native arcs')
        }
        assert.equal(parts.length, centers.length === 4 ? 1 : 3, `central area >= ${ref.lower}`)
        assert.ok(parts.every((c) => c.closed && (hole ? c.area < 0 : c.area > 0)))
        if (centers.length === 3) {
          // The two upper corners survive separately. Their areas swamp the island.
          const w = 10 * s - d
          for (const side of [-1, 1]) {
            const index = parts.findIndex((c) =>
              c.vertices.some((v) => length(v.point, [side * w, w]) <= tolerance),
            )
            assert.ok(index >= 0, 'distinct upper corner')
            parts.splice(index, 1)
          }
        }
        checkIsland(parts[0], ref)
        if (!hole && centers.length === 4) near(out.area, ref.area, ref.area * 2e-12, 'filled area')
      })
    }
  }
}
