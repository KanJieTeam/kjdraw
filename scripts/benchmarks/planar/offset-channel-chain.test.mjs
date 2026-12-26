import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const frameRadius = 8
const common = [
  [-4.5, -4, 0],
  [0, -4, -0.5],
  [0, 4, 0],
  [-3, 4, 0],
]
const profiles = {
  A: [...common, [-3.125, 4.0625, 0], [-4.5, 4.40625, 0]],
  B: [...common, [-3.03125, 4.015625, 0], [-3.0625, 4.01953125, 0], [-4.5, 4.01953125, 0]],
}
for (const height of [3.9951171875, 3.994140625]) {
  profiles[`B height=${height}`] = profiles.B.with(3, [-3, height, 0])
}

function source(rows, mirror, hole) {
  const reverse = mirror !== hole
  const vertices = rows.map(([x, y, b], i) => ({
    point: [x, mirror ? -y : y, 0],
    bulge: (hole ? -1 : 1) * (reverse ? rows.at(i - 1)[2] : b),
  }))
  if (reverse) vertices.reverse()
  const channel = { closed: true, vertices }
  if (!hole) return [channel]
  const frame = {
    closed: true,
    vertices: [-frameRadius, frameRadius].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
  }
  return [frame, channel]
}

// Write a roof point as (-3-u,H+z) and an inset center as (-3-s,H-q).
// For |s| <= width the notch requires s²+q² >= d². Each finite
// sloped segment clears that disk if q*z >= s*u at both endpoints.
// This checks the entire segment without extending it past the notch.
function roof(name, d, radius) {
  const rows = profiles[name]
  const height = rows[3][1]
  const width = 1.5 - d
  const minQ = Math.sqrt(d ** 2 - width ** 2)
  const horizontal = rows.at(-1)[1] === rows.at(-2)[1]
  for (const [x, y] of rows.slice(4, horizontal ? -1 : undefined)) {
    assert.ok(minQ * (y - height) > width * (-3 - x), 'finite flank clears the notch disk')
  }

  // Inset y=m*x+4 along (m,-1). Intersect this parallel with the left
  // branch of (x-3)²+y²=radius², then check the finite tangent interval.
  const m = (4 - height) / 3
  const norm = Math.hypot(1, m)
  const intercept = 4 - d * norm
  const a = 1 + m ** 2
  const x = (3 - m * intercept - Math.sqrt(a * radius ** 2 - (intercept + 3 * m) ** 2)) / a
  const upper = [x, m * x + intercept]
  const tangent = [-3 + (d * m) / norm, height - d / norm]
  assert.ok(tangent[0] + 3 < width && tangent[0] < x && x < (d * m) / norm, 'finite tilted flank')

  // The horizontal support cuts the fillet only if its root precedes
  // the left wall. Otherwise only the wall survives at the end of the arc.
  const rise = rows.at(-1)[1] - height
  const span = horizontal ? Math.min(width, Math.sqrt(rise * (2 * d - rise))) : width
  const length = width - span
  const end = [-3 - span, height - Math.sqrt(d ** 2 - span ** 2)]
  const points = [tangent, end]
  if (length > 0) {
    assert.ok(end[0] < rows.at(-2)[0], 'plateau foot lies on the source segment')
    points.push([d - 4.5, rows.at(-1)[1] - d])
  }
  const sweep = Math.atan(m) + Math.asin(span / d)
  // Integrate the signed change relative to a flat roof at upper.y.
  // The clockwise fillet lies below the chord between tangent and end.
  const extra =
    length * (end[1] - upper[1]) +
    (tangent[0] - end[0]) * ((tangent[1] + end[1]) / 2 - upper[1]) -
    (d ** 2 * (sweep - Math.sin(sweep))) / 2 +
    ((upper[0] - tangent[0]) * (tangent[1] - upper[1])) / 2
  return { upper, center: [-3, height], points, sweep, length, extra }
}

function reference(name, d) {
  const wall = d - 4.5
  const radius = 5 + d
  const height = 4 - d
  // Factor (5+d)²-(7.5-d)² before rounding either support at +/-1 ULP.
  const gap = 2.5 - 2 * d
  const cut = Math.sqrt(Math.max(0, -12.5 * gap))
  const x = 3 - Math.sqrt(radius ** 2 - height ** 2)
  const lower = [x, -height]
  const base = [wall, -height]
  const join = roof(name, d, radius)
  const { upper } = join
  assert.ok(x > wall && height > cut && upper[1] > cut, 'both lobes survive')
  const angle = (y) => Math.asin(y / radius)
  // Integrate the width between the wall and the expanded circle.
  const primitive = (y) =>
    (7.5 - d) * y - (y * Math.sqrt(radius ** 2 - y ** 2) + radius ** 2 * angle(y)) / 2
  const lowerArea = primitive(height) - primitive(cut)
  const upperArea = primitive(upper[1]) - primitive(cut) + join.extra
  const lowerSweep = angle(height) - angle(cut)
  const upperSweep = angle(upper[1]) - angle(cut)
  if (gap > 0) {
    return [
      {
        points: [lower, upper, ...join.points, base],
        sweep: lowerSweep + upperSweep,
        join,
        area: lowerArea + upperArea,
      },
    ]
  }
  return [
    { points: [lower, [wall, -cut], base], sweep: lowerSweep, area: lowerArea },
    { points: [[wall, cut], upper, ...join.points], sweep: upperSweep, join, area: upperArea },
  ]
}

function near(actual, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

// Undo the reflection and winding, and start at the main clockwise arc.
function read(part, mirror) {
  const { vertices, hole, area } = part
  assert.ok(part.closed && (hole ? area < 0 : area > 0), 'closed oriented channel')
  const start = vertices.findIndex((v) => Math.abs(v.bulge) > 0.1)
  assert.ok(start >= 0, 'native channel arc')
  const reverse = mirror !== hole
  const edges = vertices.map((_, j) => {
    const i = (start + (reverse ? 1 - j : j) + vertices.length) % vertices.length
    const [x, y] = vertices[i].point
    const b = reverse ? vertices.at(i - 1).bulge : vertices[i].bulge
    return { point: [x, mirror ? -y : y], bulge: hole ? -b : b }
  })
  return { part, edges }
}

// Compare the written wall and arc using the exact binary64 endpoints.
// With bulge -k, multiply C-A by 4k to avoid dividing by the bulge.
function checkWall(edges, tip) {
  const unit = 1n << 160n
  const lift = (x) => BigInt(x * Number(unit))
  const sub = ([x, y], [u, v]) => [x - u, y - v]
  const dot = ([x, y], [u, v]) => x * u + y * v
  const points = edges.map(({ point: [x, y] }) => [lift(x), lift(y)])
  const [a, b] = points
  const [dx, dy] = sub(b, a)
  const k = lift(-edges[0].bulge)
  const h = unit ** 2n - k ** 2n
  const t = 2n * k * unit
  const center = [t * dx + h * dy, t * dy - h * dx]
  assert.ok(k > 0n && h * dy > t * (dx < 0n ? -dx : dx), 'y-monotone main arc')
  const p = points[tip ?? points.length - 2]
  const v = sub(points.at(-1), p)
  const cp = center.map((c, i) => c + 2n * t * (a[i] - p[i]))
  if (tip !== undefined) {
    assert.ok(dot(cp, v) <= 0n, 'wall must leave the disk at the tip')
    return
  }
  const distance = v[0] * cp[1] - v[1] * cp[0]
  assert.ok(
    distance > 0n && distance ** 2n > dot(v, v) * dot(center, center),
    'strict positive clearance after writeback',
  )
}

function checkArc(start, end, [cx, cy], radius, sweep, label) {
  const {
    point: [x, y],
    bulge: b,
  } = start
  assert.ok(b < 0, `native clockwise ${label}`)
  near(b, -Math.tan(sweep / 4), `${label} bulge`, 4e-15)
  const dx = end.point[0] - x
  const dy = end.point[1] - y
  const f = (1 - b ** 2) / (4 * b)
  const r = (Math.hypot(dx, dy) * (1 + b ** 2)) / (-4 * b)
  near(x + dx / 2 - f * dy, cx, `${label} center x`)
  near(y + dy / 2 + f * dx, cy, `${label} center y`)
  near(r, radius, `${label} radius`)
  near(-4 * r * Math.atan(b), radius * sweep, `${label} length`)
}

function check(out, name, mirror, hole, d, state) {
  const expected = reference(name, d)
  const parts = out.contours.filter((c) => c.hole === hole).map((c) => read(c, mirror))
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(out.contours.length - parts.length, Number(hole), 'frame count')
  assert.equal(parts.length, expected.length, `channel topology at ${state}`)
  parts.sort((a, b) => a.edges[0].point[1] - b.edges[0].point[1])
  if (parts.length === 2) {
    const [x, y] = parts[0].edges[1].point
    const [u, v] = parts[1].edges[0].point
    if (state === 'touch') {
      assert.ok(x === u && y === v, 'one shared contact')
    } else {
      const separation = 2 * expected[1].points[0][1]
      assert.ok(v > y, `strict separation got ${v - y}, expected ${separation}`)
      near(v - y, separation, 'projected separation', 2e-14)
      near(Math.hypot(u - x, v - y), separation, 'tip distance', 2e-14)
    }
  }

  const sign = hole ? -1 : 1
  for (const [i, { part, edges }] of parts.entries()) {
    const { points, sweep, join, area } = expected[i]
    assert.equal(edges.length, points.length, 'finite support count')
    checkWall(edges, parts.length === 1 ? undefined : 1 - i)
    checkArc(edges[0], edges[1], [3, 0], 5 + d, sweep, 'channel')
    if (join) {
      checkArc(edges[2], edges[3], join.center, d, join.sweep, 'notch')
      if (join.length > 0) {
        const [x, y] = edges[3].point
        const [u, v] = edges[4].point
        assert.ok(x > u, 'plateau extends to the left wall')
        near(y, v, 'horizontal plateau')
        near(x - u, join.length, 'plateau length')
      } else {
        near(edges[3].point[0], d - 4.5, 'fillet ends directly on the wall')
      }
    }
    for (const [j, [x, y]] of points.entries()) {
      near(edges[j].point[0], x, `vertex ${j} x`)
      near(edges[j].point[1], y, `vertex ${j} y`)
      if (j !== 0 && !(join && j === 2))
        assert.equal(Math.abs(edges[j].bulge), 0, 'straight support')
    }
    near(part.area, sign * area, 'reported area')
    near(measuredArea(part.vertices), sign * area, 'integrated area')
  }
  const frame = hole ? Math.PI * (frameRadius + d) ** 2 : 0
  if (hole) near(out.contours.find((c) => !c.hole).area, frame, 'frame area', 1e-10)
  near(out.area, frame + sign * expected.reduce((sum, e) => sum + e.area, 0), 'total area', 1e-10)
}

for (const [name, rows] of Object.entries(profiles)) {
  for (const mirror of [false, true]) {
    for (const hole of [false, true]) {
      for (const [state, d] of [
        ['open', 1.25 - 2 ** -52],
        ['touch', 1.25],
        ['split', 1.25 + 2 ** -52],
      ]) {
        const distance = hole ? d : -d
        test(`channel chain ${name} mirror=${mirror} ${state} distance=${distance}`, async () => {
          const out = await computePlanarContours({
            operation: 'offset',
            contours: source(rows, mirror, hole),
            distance,
            tolerance,
          })
          check(out, name, mirror, hole, d, state)
        })
      }
    }
  }
}
