import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const circles = [
  [320, 0, 128],
  [-160, 384, 224],
  [-288, -384, 288],
]
const cross = ([x, y], [u, v]) => x * v - y * u
const dot = ([x, y], [u, v]) => x * u + y * v
const norm = ([x, y]) => Math.hypot(x, y)
const sub = ([x, y], [u, v]) => [x - u, y - v]

// All three pairs already overlap at d=160. Each |center| - radius is 192.
// Since 7*C0 + 5*C1 + 5*C2 = 0, no point can be closer than the origin
// to all three centers. The single hole closes when the disks cover the origin.
function intersections(a, b, d) {
  const gap = 192 - d
  const [dx, dy] = sub(b, a)
  const length = Math.hypot(dx, dy)
  const e = [dx / length, dy / length]
  const n = [-e[1], e[0]]
  // Subtract the two circle equations to get p = t*e + h*n. Use the
  // product of the quadratic roots for the intersection near the origin.
  const t = (gap * (b[2] - a[2])) / length
  const c = gap * (norm(a) + a[2] + d) + t * (t - 2 * dot(a, e))
  const projection = dot(a, n)
  const far = projection - Math.sqrt(projection ** 2 - c)
  const point = (h) => [t * e[0] + h * n[0], t * e[1] + h * n[1]]
  return { outer: point(far), inner: point(c / far) }
}

// theta - sin(theta) loses the tiny circular segments near extinction.
function segment(theta) {
  if (theta > 0.01) return theta - Math.sin(theta)
  const u = theta * theta
  return theta * u * (1 / 6 - u * (1 / 120 - u / 5040))
}

function reference(d) {
  const tips = circles.map((a, i) => intersections(a, circles[(i + 1) % 3], d))
  let outer = 0
  let hole = 0
  for (const [i, center] of circles.entries()) {
    const r = center[2] + d
    const a = tips.at(i - 1)
    const b = tips[i]
    // Integrate the exposed CCW arc, which can exceed a semicircle.
    const u = sub(a.outer, center)
    const v = sub(b.outer, center)
    const angle = Math.atan2(cross(u, v), dot(u, v))
    const sweep = angle < 0 ? angle + 2 * Math.PI : angle
    outer += (cross(center, sub(b.outer, a.outer)) + r * r * sweep) / 2
    if (d < 192) {
      // The hole runs in reverse order. Add the three segments to its
      // negative triangle area locally, keeping it separate from the exterior.
      const theta = 2 * Math.asin(norm(sub(a.inner, b.inner)) / (2 * r))
      hole += (cross(b.inner, a.inner) + r * r * segment(theta)) / 2
    }
  }
  // On each circle the radial point nearest the origin faces the pocket.
  // The nearest point on the exterior is therefore an outer intersection.
  return { outer, hole, exteriorDistance: Math.min(...tips.map((p) => norm(p.outer))) }
}

function measure({ closed, vertices }) {
  assert.ok(closed && vertices.length >= 2, 'expected a closed ring')
  let area = 0
  let winding = 0
  let clearance = Infinity
  for (const [i, { point: a, bulge: k }] of vertices.entries()) {
    const b = vertices[(i + 1) % vertices.length].point
    const [dx, dy] = sub(b, a)
    const chord = Math.hypot(dx, dy)
    assert.ok(chord > tolerance && k > 0 && k <= 1, 'expected a nondegenerate CCW arc')
    const r = (chord * (1 + k * k)) / (4 * k)
    const f = (1 - k * k) / (4 * k)
    const center = [(a[0] + b[0]) / 2 - dy * f, (a[1] + b[1]) / 2 + dx * f]
    area += (cross(a, b) + r * r * segment(4 * Math.atan(k))) / 2

    // Only use the radial minimum when its direction lies on the finite arc.
    const radial = norm(center) - r
    clearance = Math.min(clearance, norm(a))
    if (cross(center, a) >= 0 && cross(center, b) <= 0) {
      clearance = Math.min(clearance, Math.abs(radial))
    }
    winding += Math.atan2(cross(a, b), dot(a, b))
    // A CCW arc adds a full turn to its chord if the cap contains the origin.
    if (cross(a, b) < 0 && radial < 0) winding += 2 * Math.PI
  }
  return { area, clearance, winding: winding / (2 * Math.PI) }
}

function check({ contours, area }, d, holeRelativeLimit = 1e-6) {
  const expected = reference(d)
  const holes = contours.filter((ring) => ring.hole).length
  assert.deepEqual(
    [contours.length - holes, holes],
    [1, Number(d < 192)],
    `[exteriors, holes] at d=${d}`,
  )
  function near(actual, target, limit, label) {
    assert.ok(Math.abs(actual - target) <= limit, `${label} at d=${d}: ${actual} vs ${target}`)
  }
  let integrated = 0
  for (const ring of contours) {
    const measured = measure(ring)
    const role = ring.hole ? 'hole' : 'exterior'
    const target = ring.hole ? expected.hole : expected.outer
    const limit = Math.min(1e-7, Math.abs(target) * (ring.hole ? holeRelativeLimit : 1e-6))
    near(ring.area, target, limit, `reported ${role} area`)
    near(measured.area, target, limit, `integrated ${role} area`)
    near(measured.winding, ring.hole ? -1 : 1, 1e-12, `${role} winding about origin`)
    const distance = ring.hole ? 192 - d : expected.exteriorDistance
    near(measured.clearance, distance, tolerance, `${role} clearance at origin`)
    integrated += measured.area
  }
  near(area, expected.outer + expected.hole, 1e-7, 'reported filled area')
  near(integrated, expected.outer + expected.hole, 1e-7, 'integrated filled area')
}

for (const [label, end] of [
  ['gap 2^-18', 192 - 2 ** -18],
  ['gap 2^-22', 192 - 2 ** -22],
  ['past extinction', 192.25],
]) {
  for (const steps of [[end], [160, end]]) {
    const path = steps.length === 1 ? 'direct' : 'chain'
    test(`offset unequal circles ${path}/${label}`, async () => {
      let contours = circles.map(([x, y, r]) => ({
        closed: true,
        vertices: [-r, r].map((dx) => ({ point: [x + dx, y, 0], bulge: 1 })),
      }))
      let previous = 0
      for (const d of steps) {
        const distance = d - previous
        const out = await computePlanarContours({
          operation: 'offset',
          contours,
          distance,
          tolerance,
        })
        check(out, d)
        contours = out.contours.map(({ vertices }) => ({ closed: true, vertices }))
        previous = d
      }
    })
  }
}

for (const power of [26, 27]) {
  test(`offset unequal circles chain/gap 2^-${power} then extinction`, async () => {
    const gap = 2 ** -power
    const before = 192 - gap
    // The expanded radii lie in [256, 512), with binary64 spacing 2^-44.
    // Hole area scales as gap squared. Budget one radius ulp in the gap
    // only for this intermediate hole, giving relative limits 2^-17 and 2^-16.
    const radiusUlp = 2 ** -44
    const holeRelativeLimit = (2 * radiusUlp) / gap
    let contours = circles.map(([x, y, r]) => ({
      closed: true,
      vertices: [-r, r].map((dx) => ({ point: [x + dx, y, 0], bulge: 1 })),
    }))
    let previous = 0
    for (const d of [160, before, 192.25]) {
      const distance = d - previous
      const out = await computePlanarContours({
        operation: 'offset',
        contours,
        distance,
        tolerance,
      })
      check(out, d, d === before ? holeRelativeLimit : undefined)
      contours = out.contours.map(({ vertices }) => ({ closed: true, vertices }))
      previous = d
    }
  })
}
