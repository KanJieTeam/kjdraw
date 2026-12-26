import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const sides = [-1, 1]
const axis = (n) => Array.from({ length: n }, (_, i) => 6 * i - 3 * (n - 1))
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

function source(m, n, sign) {
  const ring = (rows) => ({
    closed: true,
    vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
  })
  const disk = (x, y, r, b) =>
    ring([
      [x - r, y, b],
      [x + r, y, b],
    ])
  const w = 3 * m + 2
  const h = 3 * n + 2
  const box = [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ]
  const contours = [ring(sign > 0 ? box.reverse() : box)]
  for (const y of axis(n)) for (const x of axis(m)) contours.push(disk(x, y, 1, sign))
  if (sign > 0) contours.unshift(disk(0, 0, 16, 1))
  return contours
}

const unit = 1n << 160n
const lift = (x) => BigInt(x * Number(unit))
const abs = (x) => (x < 0n ? -x : x)
const norm2 = (x, y) => x * x + y * y
const point = (v) => v.point.slice(0, 2).map(lift)

function near(actual, expected, label, limit = 32 * Number.EPSILON) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function areaLimit(expected) {
  // A coordinate ULP perturbs a small cell's area in proportion to its perimeter.
  const area = Math.abs(expected)
  return 64 * Number.EPSILON * (Math.sqrt(area) + area)
}

function checkArea(ring, expected) {
  assert.ok(ring.closed && ring.area * expected > 0, 'closed oriented ring')
  assert.equal(ring.hole, expected < 0)
  const limit = areaLimit(expected)
  near(ring.area, expected, 'reported ring area', limit)
  near(measuredArea(ring.vertices), expected, 'integrated ring area', limit)
}

function intact(rings, m, n, sign, d) {
  assert.equal(rings.length, 1 + m * n, 'rectangle and complete disks')
  const box = rings.find((c) => c.vertices.length === 4)
  assert.ok(box && box.vertices.every((v) => v.bulge === 0), 'four straight walls')
  const w = 3 * m + 2 - d
  const h = 3 * n + 2 - d
  checkArea(box, -sign * 4 * w * h)
  const corners = box.vertices.map(point)
  const width = abs(corners[0][0])
  const height = abs(corners[0][1])
  const slack = d === 2 ? 0n : lift(32 * Number.EPSILON)
  assert.ok(abs(width - lift(w)) <= slack && abs(height - lift(h)) <= slack)
  for (const [i, [x, y]] of corners.entries()) {
    const [u, v] = corners[(i + 1) % 4]
    assert.ok(abs(x) === width && abs(y) === height && (x === u) !== (y === v), 'axial wall')
  }

  // Compare doubled centers and squared diameters before rounding. At
  // contact each disk meets precisely its nearest neighbors and outer walls.
  const sites = axis(m).flatMap((x) => axis(n).map((y) => [x, y]))
  const disks = []
  const diameter = 2n * (unit + lift(d))
  const diskArea = Math.PI * (1 + d) ** 2
  for (const c of rings) {
    if (c === box) continue
    checkArea(c, sign * diskArea)
    assert.deepEqual(
      c.vertices.map((v) => v.bulge),
      [sign, sign],
      'native semicircles',
    )
    const [[a, b], [u, v]] = c.vertices.map(point)
    const x = a + u
    const y = b + v
    const r2 = norm2(a - u, b - v)
    const i = sites.findIndex(
      ([p, q]) => abs(x - lift(2 * p)) <= 2n * slack && abs(y - lift(2 * q)) <= 2n * slack,
    )
    assert.ok(i >= 0, 'unique grid center')
    const [[p, q]] = sites.splice(i, 1)
    assert.ok(r2 >= (diameter - 2n * slack) ** 2n && r2 <= (diameter + 2n * slack) ** 2n)
    for (const [distance, outer] of [
      [2n * width - abs(x), Math.abs(p) === 3 * (m - 1)],
      [2n * height - abs(y), Math.abs(q) === 3 * (n - 1)],
    ]) {
      const power = distance * distance - r2
      assert.ok(distance > 0n && (d === 2 && outer ? power === 0n : power > 0n), 'wall gap')
    }
    for (const other of disks) {
      const adjacent = (p - other.p) ** 2 + (q - other.q) ** 2 === 36
      const t = norm2(x - other.x, y - other.y) - r2 - other.r2
      const power = t * t - 4n * r2 * other.r2
      assert.ok(t > 0n && (d === 2 && adjacent ? power === 0n : power > 0n), 'disk gap')
    }
    disks.push({ x, y, r2, p, q })
  }
  return 4 * w * h - m * n * diskArea
}

// Subtract the circular segments from the polygon of chord endpoints.
// Use a series when the sweep is too small for theta - sin(theta).
function segment(r, chord) {
  const angle = 2 * Math.asin(chord / (2 * r))
  const z = angle * angle
  const diff =
    angle < 0.01 ? angle ** 3 * (1 / 6 - z / 120 + z ** 2 / 5040) : angle - Math.sin(angle)
  return (r * r * diff) / 2
}

function cells(m, n, d) {
  const t = d - 2
  const a = 3 - t
  const r = 3 + t
  const w = 3 * (m - 1) + a
  const h = 3 * (n - 1) + a
  const wallCut = Math.sqrt(12 * t)
  const pairCut = Math.sqrt(t * (6 + t))
  // Test the three squared clearances exactly on the supplied binary64 d.
  // Rationalize the differences of nearly equal lengths at extinction.
  const a2 = (5n * unit - lift(d)) ** 2n
  const r2 = (unit + lift(d)) ** 2n
  const nine = 9n * unit * unit
  const length = (power, sum) => Number(power) / Number(unit * unit) / sum
  const result = []
  if (2n * a2 > r2) {
    const u = length(2n * a2 - r2, a + wallCut)
    const chord = Math.SQRT2 * u
    const area = (u * u) / 2 - segment(r, chord)
    for (const x of sides)
      for (const y of sides) {
        result.push({
          kind: 'corner',
          area,
          chord,
          shortest: u,
          points: [
            [x * w, y * h],
            [x * (w - u), y * h],
            [x * w, y * (h - u)],
          ],
        })
      }
  }
  if (nine + a2 > r2) {
    const v = length(nine + a2 - r2, 3 + wallCut)
    const z = length(nine + a2 - r2, a + pairCut)
    const chord = Math.hypot(v, z)
    const area = v * z - 2 * segment(r, chord)
    const edge = (points) =>
      result.push({ kind: 'edge', area, chord, shortest: Math.min(2 * v, chord), points })
    for (const s of sides) {
      for (const x of axis(m - 1))
        edge([
          [x, s * (h - z)],
          [x - v, s * h],
          [x + v, s * h],
        ])
      for (const y of axis(n - 1))
        edge([
          [s * (w - z), y],
          [s * w, y - v],
          [s * w, y + v],
        ])
    }
  }
  if (2n * nine > r2) {
    const s = length(2n * nine - r2, 3 + pairCut)
    const chord = Math.SQRT2 * s
    const area = 2 * s * s - 4 * segment(r, chord)
    for (const x of axis(m - 1))
      for (const y of axis(n - 1)) {
        result.push({
          kind: 'diamond',
          area,
          chord,
          shortest: chord,
          points: [
            [x - s, y],
            [x, y - s],
            [x + s, y],
            [x, y + s],
          ],
        })
      }
  }
  return result
}

function tipIndex(points, { point: [x, y] }) {
  return points.findIndex(([u, v]) => Math.hypot(x - u, y - v) <= 64 * Number.EPSILON)
}

function checkCell(ring, cell, sign, d) {
  const { points, area, chord, kind } = cell
  const rows = ring.vertices
  assert.equal(rows.length, points.length, `${kind} support count`)
  checkArea(ring, -sign * area)
  const indices = rows.map((row) => tipIndex(points, row))
  assert.deepEqual(
    [...indices].sort(),
    points.map((_, i) => i),
    `${kind} tips`,
  )
  const bulge = sign * Math.tan(Math.asin(chord / (2 * (1 + d))) / 2)
  for (const [i, p] of rows.entries()) {
    const j = (i + 1) % rows.length
    const [x, y] = point(p)
    const [u, v] = point(rows[j])
    const dx = abs(x - u)
    const dy = abs(y - v)
    assert.ok(norm2(dx, dy) > lift(tolerance) ** 2n, 'writable chord')
    const atFirst = indices[i] === 0 || indices[j] === 0
    if ((kind === 'corner' && atFirst) || (kind === 'edge' && !atFirst)) {
      assert.equal(Math.abs(p.bulge), 0, 'straight wall')
      continue
    }
    assert.ok(sign * p.bulge > 0, 'native arc orientation')
    near(p.bulge, bulge, `${kind} bulge`)
    // Neither endpoint tangent may reverse in x or y. Thus the vertex
    // bounds also enclose the full finite arc, even just after tangency.
    const k = abs(lift(p.bulge))
    const f = unit * unit - k * k
    const g = 2n * unit * k
    assert.ok(f * dx > g * dy && f * dy > g * dx, 'arc stays between tips')
  }
}

function separated(rings, expected, sign, d) {
  assert.equal(rings.length, expected.length, 'surviving grid regions')
  const unmatched = [...expected]
  const bounds = []
  for (const ring of rings) {
    const i = unmatched.findIndex(({ points }) => tipIndex(points, ring.vertices[0]) >= 0)
    assert.ok(i >= 0, 'unique surviving site')
    checkCell(ring, unmatched.splice(i, 1)[0], sign, d)
    const xs = ring.vertices.map((v) => v.point[0])
    const ys = ring.vertices.map((v) => v.point[1])
    const box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    for (const [l, r, b, t] of bounds) {
      assert.ok(box[0] > r || box[1] < l || box[2] > t || box[3] < b, 'strictly separate cells')
    }
    bounds.push(box)
  }
  return expected.reduce((sum, cell) => sum + cell.area, 0)
}

function check(out, m, n, sign, d, expected) {
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  const rings = [...out.contours]
  let frame = 0
  if (sign > 0) {
    const i = rings.findIndex((c) => c.area > 100)
    assert.ok(i >= 0, 'missing outer frame')
    const [shell] = rings.splice(i, 1)
    frame = Math.PI * (16 + d) ** 2
    checkArea(shell, frame)
    assert.equal(shell.vertices.length, 2)
    const [{ point: a }, { point: b }] = shell.vertices
    near(Math.hypot(a[0] + b[0], a[1] + b[1]), 0, 'frame diameter centered at origin')
    for (const {
      point: [x, y],
      bulge,
    } of shell.vertices) {
      near(Math.hypot(x, y), 16 + d, 'frame radius')
      near(bulge, 1, 'frame semicircle')
    }
  }
  const area = d <= 2 ? intact(rings, m, n, sign, d) : separated(rings, expected, sign, d)
  near(out.area, frame - sign * area, 'total area', areaLimit(frame + area))
}

// Last binary64 distances strictly below 11 - 6 sqrt(2) and 3 sqrt(2) - 1.
const lastCorner = 2.5147186257614296
const lastDiamond = 3.2426406871192848
const ulp = 2 ** -51
const delta = 2 ** -24
const distances = [
  2 - delta,
  2 - 2 ** -52,
  2,
  2 + ulp,
  2 + delta,
  2.5,
  lastCorner - delta,
  lastCorner - 2 ** -31,
  lastCorner - 2 ** -32,
  lastCorner - 3 * ulp,
  lastCorner,
  lastCorner + ulp,
  2.6,
  2.75 - delta,
  2.75 - 2 ** -31,
  2.75 - 2 ** -32,
  2.75 - ulp,
  2.75,
  2.75 + ulp,
  3,
  lastDiamond - delta,
  lastDiamond - 2 ** -29,
  lastDiamond - 2 ** -30,
  lastDiamond - 2 ** -31,
  lastDiamond,
  lastDiamond + ulp,
  3.25,
]

for (const [m, n] of [
  [2, 2],
  [3, 2],
  [3, 3],
]) {
  for (const sign of sides) {
    const label = `axial grid ${m}x${n} ${sign < 0 ? 'inset' : 'complement'}`
    for (const d of distances) {
      test(`${label} direct ${d}`, async (t) => {
        const expected = d > 2 ? cells(m, n, d) : []
        // Only a positive surviving cell can justify refusal. At exactly
        // 2.75 the edge cells are gone and all remaining arcs are writable.
        const short = expected.find((cell) => cell.shortest > 0 && cell.shortest < tolerance)
        let out
        try {
          out = await offset(source(m, n, sign), sign * d)
        } catch (error) {
          if (!short || !(error instanceof KJValidationError)) throw error
          assert.equal(error.details?.status, 'refused')
          assert.match(error.message, /^Contour operation refused: .+/)
          t.diagnostic(
            `short edge refused ${short.kind} ${short.shortest} ${error.details.code} ${error.message}`,
          )
          return
        }
        check(out, m, n, sign, d, expected)
      })
    }
    test(`${label} continue from simultaneous contact`, async () => {
      const first = await offset(source(m, n, sign), sign * 2)
      check(first, m, n, sign, 2, [])
      const feed = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      const out = await offset(feed, sign * delta)
      check(out, m, n, sign, 2 + delta, cells(m, n, 2 + delta))
    })
  }
}
