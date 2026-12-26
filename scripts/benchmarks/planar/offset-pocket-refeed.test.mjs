import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const prefix = [4.5, 5, 5.5]
const targets = [6 - 2 ** -24, 6 - 2 ** -25, 6 - 2 ** -26, 6 - 2 ** -27, 6.25]

function circle(x, y, radius, bulge) {
  return {
    closed: true,
    vertices: [-radius, radius].map((dx) => ({ point: [x + dx, y, 0], bulge })),
  }
}

function nested(sign) {
  const contours = [circle(0, 0, 50, -sign)]
  if (sign > 0) contours.unshift(circle(0, 0, 100, 1))
  for (const x of [-6, 6]) {
    for (const y of [-8, 8]) {
      contours.push(circle(x, y, 4, sign), circle(x, y, 3, -sign), circle(x, y, 1, sign))
    }
  }
  return contours
}

function near(actual, expected, limit, label) {
  assert.ok(
    Math.abs(actual - expected) <= limit,
    `${label} got ${actual}, expected ${expected} within ${limit}`,
  )
}

function segment(t) {
  if (Math.abs(t) > 0.01) return t - Math.sin(t)
  const u = t * t
  return t * u * (1 / 6 - u * (1 / 120 - u / 5040))
}

function integrate({ closed, vertices }) {
  assert.ok(closed && vertices.length >= 2, 'closed contour')
  let area = 0
  for (const [i, { point, bulge: k }] of vertices.entries()) {
    const [x, y] = point
    const [a, b] = vertices[(i + 1) % vertices.length].point
    const chord = Math.hypot(a - x, b - y)
    assert.ok(chord > tolerance && Number.isFinite(k) && k !== 0, 'nondegenerate native arc')
    const radius = (chord * (1 + k * k)) / (4 * Math.abs(k))
    area += (x * b - y * a + radius ** 2 * segment(4 * Math.atan(k))) / 2
  }
  return area
}

// The inner bands disappear before the first step. The outer front consists
// of four congruent arcs between the far intersections on the two axes.
function reference(sign, d) {
  const r = 4 + d
  const u = Math.sqrt(r * r - 64)
  const v = Math.sqrt(r * r - 36)
  const sweep = Math.atan2(8, u) + Math.atan2(v, -6)
  const outer = 2 * ((6 + u) * (8 + v) + r * r * segment(sweep))
  const areas = [-sign * Math.PI * (50 - d) ** 2, sign * outer]
  if (sign > 0) areas.unshift(Math.PI * (100 + d) ** 2)
  if (d >= 6) return { areas }

  // Rationalize 6-u and 8-v to retain the small intersections. Subtract
  // four circular segments from the central diamond in its own scale.
  const gap = 6 - d
  const x = (gap * (10 + r)) / (6 + u)
  const y = (gap * (10 + r)) / (8 + v)
  const theta = 2 * Math.asin(Math.hypot(x, y) / (2 * r))
  const pocket = -sign * 2 * (x * y - r * r * segment(theta))
  const tips = [
    [x, 0],
    [0, -sign * y],
    [-x, 0],
    [0, sign * y],
  ]
  return { areas, pocket, tips, r, gap }
}

function checkPocket({ vertices, area, measured }, sign, { tips, pocket, r, gap }) {
  assert.equal(vertices.length, 4, 'four pocket arcs')
  const first = vertices.findIndex(({ point: [x] }) => x > tips[0][0] / 2)
  assert.ok(first >= 0, 'positive x intercept')
  const arcs = tips.map((_, i) => vertices[(first + i) % 4])
  const drift = Math.max(
    ...arcs.map(({ point: [x, y] }, i) => Math.hypot(x - tips[i][0], y - tips[i][1])),
  )
  // Bound binary64 tip drift at the support radius scale before using the
  // observed displacement to budget clearance and the quadratic pocket area.
  near(drift, 0, 8 * Number.EPSILON * r, 'pocket tip drift')
  for (const [i, { point, bulge: k }] of arcs.entries()) {
    const [x, y] = point
    const [a, b] = arcs[(i + 1) % 4].point
    const chord = Math.hypot(a - x, b - y)
    assert.ok(sign * k > 0 && sign * k < 1, 'pocket arc orientation and sweep')
    const bulge = sign * Math.tan(Math.asin(chord / (2 * r)) / 2)
    near(k, bulge, 2 * Number.EPSILON, 'pocket bulge from emitted chord')

    // Check the radial minimum lies on this finite arc. Rationalize |C|-R
    // with the origin's power computed directly from the endpoints and k.
    const f = (1 - k * k) / (4 * k)
    const cx = (x + a) / 2 - (b - y) * f
    const cy = (y + b) / 2 + (a - x) * f
    assert.ok(sign * (cx * y - cy * x) > 0 && sign * (cx * b - cy * a) < 0, 'radial minimum')
    const radius = (chord * (1 + k * k)) / (4 * Math.abs(k))
    const power = x * a + y * b - 2 * f * (x * b - y * a)
    const clearance = power / (Math.hypot(cx, cy) + radius)
    assert.ok(clearance > tolerance, 'strict origin clearance')
    near(clearance, gap, drift + 32 * Number.EPSILON * gap, 'pocket arc clearance')
  }
  const limit = Math.abs(pocket) * ((2 * drift) / gap + 64 * Number.EPSILON)
  near(area, pocket, limit, 'reported pocket area')
  near(measured, pocket, limit, 'integrated pocket area')
  near(area, measured, Math.abs(measured) * 1e-12, 'pocket area vs native arcs')
}

function check({ contours, area }, sign, d) {
  const expected = reference(sign, d)
  const areas = expected.tips ? [...expected.areas, expected.pocket] : expected.areas
  const rings = contours.map((ring) => ({ ...ring, measured: integrate(ring) }))
  rings.sort((a, b) => Math.abs(b.measured) - Math.abs(a.measured))
  assert.equal(rings.length, areas.length, `ring count at d=${d}`)
  for (const [i, ring] of rings.entries()) {
    assert.equal(ring.hole, areas[i] < 0, `ring ${i} role at d=${d}`)
    if (i === expected.areas.length) {
      checkPocket(ring, sign, expected)
    } else {
      near(ring.area, areas[i], tolerance, `reported ring ${i} area`)
      near(ring.measured, areas[i], tolerance, `integrated ring ${i} area`)
    }
  }
  const total = areas.reduce((sum, value) => sum + value, 0)
  near(area, total, tolerance, 'reported filled area')
  near(
    rings.reduce((sum, ring) => sum + ring.measured, 0),
    total,
    tolerance,
    'integrated filled area',
  )
}

async function runChain(t, sign, steps) {
  let contours = nested(sign)
  let previous = 0
  for (const d of steps) {
    const distance = sign * (d - previous)
    const out = await computePlanarContours({
      operation: 'offset',
      contours,
      distance,
      tolerance,
    }).catch((error) => {
      if (error.details?.status === 'refused') {
        t.diagnostic(`refused ${error.details.code} at d=${previous} -> ${d}, distance=${distance}`)
      }
      throw error
    })
    check(out, sign, d)
    contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
    previous = d
  }
}

for (const sign of [-1, 1]) {
  const direction = sign < 0 ? 'erode' : 'dilate'
  test(`offset pocket refeed ${direction} full chain through extinction`, async (t) => {
    await runChain(t, sign, [...prefix, ...targets])
  })

  // Exercise later transitions even if an earlier refeed fails. Each starts
  // with a fresh four-step SDK result including every enclosing contour.
  for (const i of [1, 2, 3]) {
    const from = targets[i]
    const to = targets[i + 1]
    test(`offset pocket refeed ${direction} d=${from} to ${to}`, async (t) => {
      await runChain(t, sign, [...prefix, from, to])
    })
  }
}
