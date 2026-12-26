import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-7
const ring = (points) => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

function regular(n) {
  const r = 4
  const radius = r / Math.cos(Math.PI / n)
  const points = Array.from({ length: n }, (_, i) => {
    const angle = (2 * Math.PI * i) / n
    return [radius * Math.cos(angle), radius * Math.sin(angle)]
  })
  return { name: `regular-${n}`, points, r, area: n * r ** 2 * Math.tan(Math.PI / n) }
}

const shapes = [
  {
    name: 'rhombus',
    points: [
      [5, 0],
      [0, 12],
      [-5, 0],
      [0, -12],
    ],
    r: 60 / 13,
    area: 120,
  },
  ...[5, 6, 7, 8, 10, 12].map(regular),
]

function check(out, { points, r, area }, sign, d) {
  const hole = sign > 0
  assert.equal(out.contours.length, hole ? 2 : 1, `ring count at d=${d}`)
  const matches = out.contours.filter((p) => p.hole === hole)
  assert.equal(matches.length, 1, `expected one shrinking ${hole ? 'hole' : 'island'}`)
  const [p] = matches
  assert.ok(p.closed && p.vertices.every((v) => v.bulge === 0), 'closed straight boundary')
  const vertices = hole ? p.vertices.toReversed() : p.vertices
  assert.equal(vertices.length, points.length, 'corner count')

  // Every supporting line is tangent to the incircle, so the inset is homothetic.
  const gap = r - d
  const scale = gap / r
  const limit = Math.min(tolerance, gap * 1e-6)
  const start = vertices.findIndex(
    ({ point: [x, y] }) => Math.hypot(x - points[0][0] * scale, y - points[0][1] * scale) <= limit,
  )
  assert.notEqual(start, -1, 'missing first scaled corner')
  let measured = 0
  for (const [i, [x, y]] of points.entries()) {
    const [a, b] = vertices[(start + i) % points.length].point
    const [u, v] = vertices[(start + i + 1) % points.length].point
    assert.ok(Math.hypot(a - x * scale, b - y * scale) <= limit, `scaled corner ${i}`)
    const cross = a * v - b * u
    const clearance = cross / Math.hypot(u - a, v - b)
    assert.ok(Math.abs(clearance - gap) <= limit, `support clearance ${i} at d=${d}`)
    measured += cross / 2
  }
  const expected = area * scale ** 2
  assert.ok(Math.abs((-sign * p.area) / expected - 1) <= 1e-6, 'reported inset area')
  assert.ok(Math.abs(measured / expected - 1) <= 1e-6, 'integrated inset area')
  // The 4x frame has perimeter 8A/r. Its outward offset adds strips and a full disk.
  const outer = hole ? area * (16 + (8 * d) / r) + Math.PI * d ** 2 : 0
  assert.ok(Math.abs(out.area - (outer - sign * expected)) <= tolerance, 'filled area')
}

function testPath(shape, id, path) {
  const { name, points } = shape
  for (const sign of [-1, 1]) {
    const direction = sign < 0 ? 'erode' : 'dilate-hole'
    test(`offset convex inset ${name}/${direction}/${id}`, async (t) => {
      let contours =
        sign < 0
          ? [ring(points)]
          : [ring(points.map(([x, y]) => [4 * x, 4 * y])), ring(points.toReversed())]
      let previous = 0
      for (const d of path) {
        const distance = sign * (d - previous)
        const out = await computePlanarContours({
          operation: 'offset',
          contours,
          distance,
          tolerance,
        }).catch((error) => {
          if (error.details?.status === 'refused')
            t.diagnostic(`refused ${error.details.code} at d=${d}`)
          throw error
        })
        check(out, shape, sign, d)
        contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        previous = d
      }
    })
  }
}

for (const shape of shapes) {
  const near = shape.r - 2 ** -16
  const fine = shape.r - 2 ** -22
  testPath(shape, 'gap-16', [near])
  testPath(shape, 'gap-22', [fine])
  testPath(shape, 'chain', [1, 2, near, fine])
}

// The lines y = +/-6, 4x + 3y = -30 and 3x + 4y = 30 all lie 6 units
// from the origin. The parallel bases have lengths 14 and 21.
const trapezoid = {
  name: 'scalene-trapezoid',
  points: [
    [2, 6],
    [-12, 6],
    [-3, -6],
    [18, -6],
  ],
  r: 6,
  area: ((14 + 21) * 12) / 2,
}
// Cumulative distances reproduce successive offsets of 1, 2 and 3 - 2^-14.
testPath(trapezoid, 'chain-gap-14', [1, 3, 6 - 2 ** -14])
