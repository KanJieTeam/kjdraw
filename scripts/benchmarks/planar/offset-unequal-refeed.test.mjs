import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

// Disjoint disks in CCW order. Each center has length r + 0.75 before
// scaling. At both depths consecutive disks overlap around a clear origin.
const three = [
  [1, 0, 0.25],
  [-1.5, 0.625, 0.875],
  [-1.125, -1.5, 1.125],
]
const four = [
  [1, 0.75, 0.5],
  [-0.625, 1.5, 0.875],
  [-2, -1.5, 1.75],
  [0.46875, -1.125, 0.46875],
]
const cases = [
  ['three', three, 1, 1e-7, 9, 2 ** -27],
  ['four', four, 1, 1e-7, 9, 2 ** -27],
  ['four scaled 1/128', four, 1 / 128, 1e-9, 11, 2 ** -34],
]
const circle = (x, y, r, bulge) => ({
  closed: true,
  vertices: [-r, r].map((dx) => ({ point: [x + dx, y, 0], bulge })),
})
const cross = ([x, y], [u, v]) => x * v - y * u
const dot = ([x, y], [u, v]) => x * u + y * v
const sub = ([x, y], [u, v]) => [x - u, y - v]

// Keep the segment correction even when theta and sin(theta) round alike.
function segment(theta) {
  if (Math.abs(theta) > 0.01) return theta - Math.sin(theta)
  const t = theta * theta
  return theta * t * (1 / 6 - t * (1 / 120 - t / 5040))
}

// The radical axis has fixed projection t along the line of centers.
// Recover the near root from the product to avoid subtracting close lengths.
function reference(circles, depth, gap) {
  const tips = circles.map((a, i) => {
    const b = circles[(i + 1) % circles.length]
    const [x, y] = sub(b, a)
    const length = Math.hypot(x, y)
    const e = [x / length, y / length]
    const n = [-e[1], e[0]]
    const t = (gap * (b[2] - a[2])) / length
    const product = gap * (2 * (a[2] + depth) + gap) + t * (t - 2 * dot(a, e))
    const h = dot(a, n)
    const far = h - Math.sqrt(h * h - product)
    const point = (v) => [t * e[0] + v * n[0], t * e[1] + v * n[1]]
    return { inner: point(product / far), outer: point(far) }
  })
  let pocket = 0
  let exterior = 0
  for (const [i, center] of circles.entries()) {
    const a = tips.at(i - 1)
    const b = tips[i]
    const r = center[2] + depth
    // Subtract the inward circular segments from the central polygon.
    const theta = 2 * Math.asin(Math.hypot(...sub(b.inner, a.inner)) / (2 * r))
    pocket += (cross(a.inner, b.inner) - r * r * segment(theta)) / 2
    const u = sub(a.outer, center)
    const v = sub(b.outer, center)
    const angle = Math.atan2(cross(u, v), dot(u, v))
    const sweep = angle < 0 ? angle + 2 * Math.PI : angle
    exterior += (cross(center, sub(b.outer, a.outer)) + r * r * sweep) / 2
  }
  assert.ok(pocket >= Math.PI * gap ** 2, 'pocket contains the clearance disk')
  return { pocket, exterior }
}

// Lift actual binary64 endpoints and bulges exactly. For each minor arc
// of chord length L, the inward clearance is at least
// -sign * cross(a,b) / L - |bulge| * L / 2. Check its sign before squaring.
const unit = 1n << 180n
const lift = (x) => BigInt(x * Number(unit))
function proveSurvival(vertices, sign, next, gap) {
  const required = lift(next) + lift((gap - next) / 2)
  let winding = 0
  for (const [i, { point, bulge }] of vertices.entries()) {
    const [x, y] = point.map(lift)
    const [u, v] = vertices[(i + 1) % vertices.length].point.map(lift)
    const length2 = (u - x) ** 2n + (v - y) ** 2n
    const det = x * v - y * u
    const left = -2n * BigInt(sign) * det * unit - lift(Math.abs(bulge)) * length2
    assert.ok(
      left > 0n && left ** 2n > 4n * required ** 2n * length2 * unit ** 2n,
      `arc ${i} must clear the next step and half the residual gap`,
    )
    // The sagitta bound lets each arc retract to its chord without crossing
    // the origin. Count signed crossings of the positive x ray.
    if (y <= 0n && v > 0n && det > 0n) winding++
    if (v <= 0n && y > 0n && det < 0n) winding--
  }
  assert.equal(winding, -sign, 'central ring winds once around the origin')
}

function near(actual, expected, label) {
  const limit = Math.min(1e-7, Math.abs(expected) * 1e-6)
  assert.ok(Math.abs(actual - expected) <= limit, `${label}: ${actual} vs ${expected}`)
}

function check(out, circles, frame, sign, depth, gap, next, tolerance) {
  const { pocket, exterior } = reference(circles, depth, gap)
  const areas = [-sign * pocket, sign * exterior]
  if (sign < 0) areas.push(Math.PI * (frame - depth) ** 2)
  const rings = [...out.contours].sort((a, b) => Math.abs(a.area) - Math.abs(b.area))
  assert.deepEqual(
    rings.map((r) => r.hole),
    areas.map((a) => a < 0),
    `expected a surviving central ${sign > 0 ? 'hole' : 'island'} at gap ${gap}`,
  )
  for (const [i, { closed, vertices, area }] of rings.entries()) {
    assert.ok(closed && vertices.length >= 2, 'closed native ring')
    let integral = 0
    for (const [j, { point: a, bulge: k }] of vertices.entries()) {
      const b = vertices[(j + 1) % vertices.length].point
      const chord = Math.hypot(...sub(b, a))
      assert.ok(chord > tolerance && k * (i === 2 ? 1 : sign) > 0 && Math.abs(k) <= 1, 'native arc')
      const r = (chord * (1 + k * k)) / (4 * k)
      integral += (cross(a, b) + r * r * segment(4 * Math.atan(k))) / 2
    }
    near(area, areas[i], `reported ring ${i} area`)
    near(integral, areas[i], `integrated ring ${i} area`)
  }
  proveSurvival(rings[0].vertices, sign, next, gap)
  near(
    out.area,
    areas.reduce((a, b) => a + b),
    'filled area',
  )
}

for (const [name, source, scale, tolerance, ticks, step] of cases) {
  const circles = source.map((row) => row.map((v) => v * scale))
  const frame = 7.5 * scale
  const limit = 0.75 * scale
  const first = limit - ticks * step
  for (const sign of [1, -1]) {
    const direction = sign > 0 ? 'dilate' : 'erode'
    for (const chain of [false, true]) {
      const route = chain ? 'chain' : 'direct'
      test(`offset unequal refeed ${name} ${direction} ${route}`, async () => {
        let contours = circles.map(([x, y, r]) => circle(x, y, r, sign))
        if (sign < 0) contours.unshift(circle(0, 0, frame, 1))
        const increments = chain ? [first, step] : [first + step]
        let depth = 0
        for (const [i, increment] of increments.entries()) {
          const out = await computePlanarContours({
            operation: 'offset',
            contours,
            distance: sign * increment,
            tolerance,
          })
          depth += increment
          check(out, circles, frame, sign, depth, limit - depth, increments[i + 1] ?? 0, tolerance)
          contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        }
      })
    }
  }
}
