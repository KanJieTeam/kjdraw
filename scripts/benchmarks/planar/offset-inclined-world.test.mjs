import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const source = [
  [2, -6],
  [6, -2],
  [3, 1],
  [1, -1],
  [-1, 1],
  [1, 3],
  [-2, 6],
  [-6, 2],
]
// Limiting positions as d approaches sqrt(2) from below. The open neck
// joins vertices 4 and 5 opposite the closing edge from 9 to 0.
const limit = [
  [2, -4],
  [4, -2],
  [3, -1],
  [2, -2],
  [0, -2],
  [-2, 0],
  [-2, 2],
  [-1, 3],
  [-2, 4],
  [-4, 2],
]

// Exact for these world coordinates, distances and quarter-turn bulges.
const unit = 1n << 54n
const lift = (x) => BigInt(x * Number(unit))
const sub = ([x, y], [u, v]) => [x - u, y - v]
const dot = ([x, y], [u, v]) => x * u + y * v

function checkClearance(vertices, ulp) {
  const points = vertices.map(({ point: [x, y] }) => [lift(x), lift(y)])
  const wall = sub(points[0], points[9])
  const length2 = dot(wall, wall)
  const height = (p) => {
    const [x, y] = sub(p, points[9])
    return wall[0] * y - wall[1] * x
  }
  for (const i of [4, 5]) {
    const along = dot(wall, sub(points[i], points[9]))
    const h = height(points[i])
    assert.ok(along > 0n && along < length2, 'foot on the finite back wall')
    assert.ok(h > 0n && h * h <= length2 * lift(2 * ulp) ** 2n, 'strict world opening')
  }
  // With clockwise bulge -b the center is the chord midpoint minus
  // (1-b²)/(4b) times its left normal. Clear the denominator and prove
  // even the full supporting disk lies strictly inside the actual wall.
  for (const i of [3, 5]) {
    const p = points[i]
    const q = points[i + 1]
    const chord = sub(q, p)
    const b = -lift(vertices[i].bulge)
    const h = 2n * b * unit * (height(p) + height(q)) - (unit ** 2n - b ** 2n) * dot(wall, chord)
    const radius2 = (unit ** 2n + b ** 2n) ** 2n * dot(chord, chord)
    assert.ok(h > 0n && h * h > length2 * radius2, 'entire corner arc clears the wall')
  }
}

for (const origin of [1024, 100_000, 1_000_000, 2 ** 20]) {
  const ulp = 2 ** (Math.floor(Math.log2(origin)) - 52)
  for (const mirror of [false, true]) {
    const world = (rows) =>
      (mirror ? rows.toReversed() : rows).map(([x, y]) => [origin + (mirror ? -x : x), origin + y])
    const expected = world(limit)
    for (const d of [1.414213562373095, Math.SQRT2 - 2 * Number.EPSILON]) {
      test(`inclined world channel origin=${origin} mirror=${mirror} d=${d}`, async () => {
        assert.ok(lift(d) ** 2n < 2n * unit ** 2n, 'source gap 2(sqrt(2) - d) is positive')
        const vertices = world(source).map(([x, y]) => ({ point: [x, y, 0], bulge: 0 }))
        const out = await computePlanarContours({
          operation: 'offset',
          tolerance: 1e-9,
          distance: -d,
          contours: [{ closed: true, vertices }],
        })
        assert.equal(out.contours.length, 1)
        const [ring] = out.contours
        assert.ok(ring.closed && !ring.hole)
        assert.equal(ring.vertices.length, expected.length)
        const start = ring.vertices.findIndex(
          (v) => Math.hypot(...sub(v.point, expected[0])) <= 2 * ulp,
        )
        assert.ok(start >= 0, 'back wall end')
        const cycle = ring.vertices.slice(start).concat(ring.vertices.slice(0, start))
        for (const [i, v] of cycle.entries()) {
          assert.ok(Math.hypot(...sub(v.point, expected[i])) <= 2 * ulp, `world vertex ${i}`)
          if (i === 3 || i === 5) assert.ok(Math.abs(v.bulge + Math.tan(Math.PI / 8)) < 2e-15)
          else assert.equal(Math.abs(v.bulge), 0)
        }
        checkClearance(cycle, ulp)
        const area = measuredArea(cycle)
        assert.ok(Math.abs(area - (12 - Math.PI)) < 12 * ulp, 'two lobes and open neck')
        assert.ok(Math.abs(out.area - area) < 1e-13, 'reported world area')
      })
    }
  }
}
