import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const steps = [21, 3 - 2 ** -22, 2 ** -23, 2 ** -21]
const shellRadius = 128

function circle(radius, bulge) {
  return {
    closed: true,
    vertices: [-radius, radius].map((x) => ({ point: [x, 0, 0], bulge })),
  }
}

function input(sign) {
  const points = [
    [-24, -24],
    [48, -24],
    [48, 56],
    [-24, 56],
  ]
  // Dilation of the complement leaves the same corner as a clockwise hole.
  if (sign > 0) points.reverse()
  const rectangle = {
    closed: true,
    vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
  }
  const contours = [rectangle, circle(16, sign)]
  if (sign > 0) contours.unshift(circle(shellRadius, 1))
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

// Only the upper right corner remains outside the disk at d=21.
// At d=24 it reaches (24,32) on the circle of radius 40. Rationalize
// both leg lengths using x²+y²-r² to avoid losing the final few ulps.
function reference(d) {
  const gap = 24 - d
  if (gap <= 0) return null
  const x = 48 - d
  const y = 56 - d
  const r = 16 + d
  const power = gap * (192 + gap)
  const width = power / (x + Math.sqrt((r - y) * (r + y)))
  const height = power / (y + Math.sqrt((r - x) * (r + x)))
  const theta = 2 * Math.asin(Math.hypot(width, height) / (2 * r))
  const area = (width * height - r * r * segment(theta)) / 2
  return { x, y, r, width, height, theta, area }
}

// Integrate the emitted arcs around a local vertex. The whole tiny ring
// can be smaller than one ulp of the enclosing disk's area.
function integrate({ closed, vertices }, tolerance) {
  assert.ok(closed && vertices.length >= 2, 'closed ring')
  const [ox, oy] = vertices[0].point
  let area = 0
  for (const [i, { point, bulge: k }] of vertices.entries()) {
    const [x, y] = point
    const [a, b] = vertices[(i + 1) % vertices.length].point
    const chord = Math.hypot(a - x, b - y)
    assert.ok(chord > tolerance, `edge ${i} length ${chord} must exceed ${tolerance}`)
    area += ((x - ox) * (b - oy) - (y - oy) * (a - ox)) / 2
    if (k !== 0) {
      const radius = (chord * (1 + k * k)) / (4 * Math.abs(k))
      area += (radius ** 2 * segment(4 * Math.atan(k))) / 2
    }
  }
  return area
}

function checkCorner(ring, sign, expected, tolerance) {
  const { vertices, hole, area } = ring
  const { x, y, r, width, height, theta } = expected
  assert.equal(hole, sign > 0, 'corner role')
  assert.equal(vertices.length, 3, 'one arc and two straight edges')
  const i = vertices.findIndex((v) => v.bulge !== 0)
  assert.ok(i >= 0, 'missing corner arc')
  const a = vertices[i]
  const b = vertices[(i + 1) % 3]
  const tip = vertices[(i + 2) % 3]
  assert.ok(b.bulge === 0 && tip.bulge === 0, 'two straight edges')
  assert.ok(sign * a.bulge > 0, 'native arc direction')
  near(a.bulge, sign * Math.tan(theta / 4), 2 * Number.EPSILON, 'arc bulge')

  const [left, bottom] = sign < 0 ? [a.point, b.point] : [b.point, a.point]
  const [u, v] = tip.point
  const limit = 4 * Number.EPSILON * r
  near(Math.hypot(u - x, v - y), 0, limit, 'right angle position')
  near(left[1], v, limit, 'horizontal edge')
  near(bottom[0], u, limit, 'vertical edge')
  near(u - left[0], width, limit, 'horizontal length')
  near(v - bottom[1], height, limit, 'vertical length')
  // The midpoint sagitta uses the actual bulge without reconstructing a
  // distant center by dividing rounded chord components by a tiny bulge.
  const [ax, ay] = a.point
  const [bx, by] = b.point
  const mx = (ax + bx + (by - ay) * a.bulge) / 2
  const my = (ay + by - (bx - ax) * a.bulge) / 2
  near(Math.hypot(mx, my), r, limit, 'arc midpoint radius')

  const target = -sign * expected.area
  const measured = integrate(ring, tolerance)
  // Propagate coordinate rounding through the two short legs. A fixed
  // absolute area threshold would accept a missing or zero-area corner.
  const areaLimit = limit * (width + height)
  near(area, target, areaLimit, 'reported corner area')
  near(measured, target, areaLimit, 'integrated corner area')
  near(area, measured, 128 * Number.EPSILON * expected.area, 'corner area vs native arcs')
  return areaLimit
}

function check({ contours, area }, sign, d, tolerance) {
  const expected = reference(d)
  const framed = sign > 0
  assert.equal(contours.length, Number(framed) + Number(!!expected), `ring count at d=${d}`)
  const corner = contours.find((ring) => ring.hole === framed)
  assert.equal(Boolean(corner), Boolean(expected), `corner survival at d=${d}`)
  const limit = expected ? checkCorner(corner, sign, expected, tolerance) : 0
  const remaining = expected?.area ?? 0
  if (!framed) {
    near(area, remaining, limit, 'island filled area')
    return
  }
  const shell = contours.find((ring) => !ring.hole)
  const radius = shellRadius + d
  const disk = Math.PI * radius ** 2
  for (const {
    point: [x, y],
    bulge,
  } of shell.vertices) {
    assert.ok(bulge > 0, 'CCW shell arc')
    near(Math.hypot(x, y), radius, tolerance, 'shell radius')
  }
  near(shell.area, disk, 1e-9, 'reported shell area')
  near(integrate(shell, tolerance), disk, 1e-9, 'integrated shell area')
  near(area, disk - remaining, 1e-9, 'framed filled area')
}

for (const tolerance of [1e-7, 1e-9]) {
  for (const sign of [-1, 1]) {
    const direction = sign < 0 ? 'erode island' : 'dilate around hole'
    test(`offset lone corner ${direction} tolerance=${tolerance}`, async (t) => {
      let contours = input(sign)
      let d = 0
      for (const [i, step] of steps.entries()) {
        d += step
        const distance = sign * step
        const out = await computePlanarContours({
          operation: 'offset',
          contours,
          distance,
          tolerance,
        }).catch((error) => {
          if (error.details?.status === 'refused') {
            t.diagnostic(
              `step ${i + 1} refused ${error.details.code} at d=${d}, distance=${distance}`,
            )
          }
          throw error
        })
        check(out, sign, d, tolerance)
        contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      }
    })
  }
}
