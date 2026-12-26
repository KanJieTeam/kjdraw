import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const u = 9 * 2 ** -33
const span = 2 ** 20
const frameX = 15.5 * span

// Bottom endpoints in units of span, semicircle centers in units of u.
const cases = [
  [-14, 14, [-10, 10]],
  [-14, 14, [-24, 24]],
  [-14, 14, [-24, 0, 24]],
  [-13, 9, [-10, 10]],
  [-13, 9, [-30, 30]],
  [-1, 1, [-10, 10]],
  [-1, 1, [-24, 24]],
  [-1, 1, [-24, 0, 24]],
]

function ring(rows, reverse = false) {
  const vertices = rows.map(([x, y, bulge = 0], i) => ({
    point: [x, y, 0],
    bulge: reverse ? -(rows.at(i - 1)[2] ?? 0) : bulge,
  }))
  return { closed: true, vertices: reverse ? vertices.reverse() : vertices }
}

function source(left, right, centers, sign) {
  const rows = [
    [left * span, -2 * u],
    [right * span, -2 * u],
  ]
  for (let i = centers.length - 1; i >= 0; i--) {
    const x = centers[i]
    rows.push([(x + 10) * u, 0, 1])
    // Adjacent semicircles share one vertex in the five-vertex example.
    if (i === 0 || x - centers[i - 1] > 20) rows.push([(x - 10) * u, 0])
  }
  if (sign < 0) return [ring(rows)]

  // Semicircular ends keep the large endpoint X coordinates fixed. Only
  // the small, exactly representable Y coordinates change on each offset.
  const frame = ring([
    [-frameX, -1],
    [frameX, -1, 1],
    [frameX, 1],
    [-frameX, 1, 1],
  ])
  return [frame, ring(rows, true)]
}

// In units of u, an inset d >= 2 puts the bottom at y = d - 2 >= 0.
// Above it each cap is the part of a radius (10 - d) disk above that
// chord. At d = 5 the 3-4-5 triangle gives an inradius of exactly u.
function reference(d) {
  if (d >= 6) return null
  if (d === 2) return { y: 0, half: 8, bulge: 1, area: 32 * Math.PI * u ** 2 }
  assert.equal(d, 5)
  assert.ok(u > tolerance, 'positive clearance beyond tolerance')
  return { y: 3, half: 4, bulge: 0.5, area: (25 * Math.atan2(4, 3) - 12) * u ** 2 }
}

function near(actual, expected, limit, label) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function checkCap({ vertices, area }, center, sign, target) {
  assert.equal(vertices.length, 2, 'one chord and one native arc')
  const [left, right] = [...vertices].sort((a, b) => a.point[0] - b.point[0])
  const [arc, line] = sign < 0 ? [right, left] : [left, right]
  assert.equal(line.bulge, 0)
  near(arc.bulge, -sign * target.bulge, 1e-6, 'signed bulge')
  assert.ok(right.point[0] - left.point[0] > tolerance, 'writable chord')
  for (const [vertex, dx] of [
    [left, -target.half],
    [right, target.half],
  ]) {
    near(vertex.point[0] / u, center + dx, 1e-6, 'cap endpoint x/u')
    near(vertex.point[1] / u, target.y, 1e-6, 'cap endpoint y/u')
  }

  // A hole is much smaller than one ULP of the enclosing frame area.
  const expected = -sign * target.area
  near(area, expected, target.area * 1e-6, 'reported cap area')
  near(measuredArea(vertices), expected, target.area * 1e-6, 'integrated cap area')
}

function check({ contours, area, receipt }, centers, sign, d) {
  const target = reference(d)
  const hole = sign > 0
  const caps = contours.filter((c) => c.hole === hole)
  const frames = contours.filter((c) => c.hole !== hole)
  assert.equal(receipt.tolerance, tolerance)
  assert.equal(receipt.backendTolerance, tolerance)
  assert.equal(receipt.resultCount, contours.length)
  assert.ok(contours.every((c) => c.closed))
  assert.equal(frames.length, Number(hole), 'frame count')
  assert.equal(caps.length, target ? centers.length : 0, `cap count at d=${d}u`)
  caps.sort((a, b) => a.vertices[0].point[0] - b.vertices[0].point[0])
  for (const [i, cap] of caps.entries()) checkCap(cap, centers[i], sign, target)

  const r = 1 + d * u
  const frameArea = hole ? 4 * frameX * r + Math.PI * r ** 2 : 0
  const rounding = 16 * Number.EPSILON * frameArea
  if (hole) near(frames[0].area, frameArea, rounding, 'stadium area')
  const localArea = centers.length * (target?.area ?? 0)
  near(area, frameArea - sign * localArea, rounding + 1e-6 * localArea, 'filled area')
}

for (const [left, right, centers] of cases) {
  for (const sign of [-1, 1]) {
    const direction = sign < 0 ? 'erode' : 'dilate complement'
    const label = `offset multiple caps ${direction} [${left},${right}] centers=${centers}`
    // Test extinction independently even when a preceding split fails.
    for (const steps of [[5, 6], [2, 5, 6], [6], [7]]) {
      test(`${label} depths=${steps.join('->')}`, async () => {
        let contours = source(left, right, centers, sign)
        let previous = 0
        for (const d of steps) {
          const result = await computePlanarContours({
            operation: 'offset',
            contours,
            distance: sign * (d - previous) * u,
            tolerance,
          })
          check(result, centers, sign, d)
          contours = result.contours.map(({ closed, vertices }) => ({ closed, vertices }))
          previous = d
        }
      })
    }
  }
}
