import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const frameRadius = 80
const profile = [
  [0, -1, -1],
  [0, 1, 0],
  [-8, 7, 0],
  [-12, 7, 0],
  [-12, -10, 0],
]

function source(a, b, hole, start) {
  const vertices = profile.map(([x, y, k], i) => ({
    point: [a * x - b * y, b * x + a * y, 0],
    bulge: hole ? -profile.at(i - 1)[2] : k,
  }))
  if (hole) vertices.reverse()
  const channel = { closed: true, vertices: vertices.slice(start).concat(vertices.slice(0, start)) }
  if (!hole) return [channel]
  const frame = {
    closed: true,
    vertices: [-frameRadius, frameRadius].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
  }
  return [frame, channel]
}

// In the rotated basis the remaining half-planes are x >= d - 12s
// and 3x +/- 4y <= 4s - 5d. The chord and top wall are redundant.
// At d=3.5s the radius s+d disk touches only the tip (-4.5s, 0).
function reference(s, d) {
  const delta = d - 3.5 * s
  assert.ok(delta >= 0)
  const x = d - 12 * s
  const halfHeight = 3 * s - 2 * delta
  const tip = -4.5 * s - (5 * delta) / 3
  assert.ok(halfHeight > 0 && halfHeight < 7 * s - d && tip < -d)
  return {
    points: [
      [tip, 0],
      [x, halfHeight],
      [x, -halfHeight],
    ],
    area: (4 * halfHeight ** 2) / 3,
    // Factor before rounding the tip and radius at the adjacent depth.
    gap: (2 * delta) / 3,
  }
}

function near(actual, expected, label) {
  const limit = 64 * Number.EPSILON * Math.abs(expected)
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function check(out, a, b, s, d, hole) {
  const target = reference(s, d)
  const triangles = out.contours.filter((c) => c.hole === hole)
  const frames = out.contours.filter((c) => c.hole !== hole)
  assert.equal(out.receipt.tolerance, tolerance)
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.ok(out.contours.every((c) => c.closed))
  assert.equal(frames.length, Number(hole))
  assert.equal(triangles.length, 1, 'one complete triangle')
  const [{ vertices, area }] = triangles
  assert.equal(vertices.length, 3)
  assert.ok(
    vertices.every((v) => v.bulge === 0),
    'no residual arc',
  )

  const points = vertices.map(({ point: [x, y] }) => [(a * x + b * y) / s, (a * y - b * x) / s])
  const limit = 64 * Number.EPSILON * 12 * s
  for (const [x, y] of target.points) {
    const matches = points.filter(([u, v]) => Math.hypot(u - x, v - y) <= limit)
    assert.equal(matches.length, 1, `unique triangle vertex at (${x}, ${y})`)
  }
  const maxX = Math.max(...points.map(([x]) => x))
  const gap = -maxX - s - d
  assert.ok(Math.abs(gap - target.gap) <= limit, 'tip clearance within coordinate rounding')
  if (target.gap > limit) assert.ok(gap > 0, 'strict separation from the expanded disk')

  const signed = hole ? -target.area : target.area
  near(area, signed, 'reported triangle area')
  near(measuredArea(vertices), signed, 'signed shoelace area')
  const enclosing = hole ? Math.PI * (frameRadius + d) ** 2 : 0
  if (hole) near(frames[0].area, enclosing, 'enclosing disk area')
  near(out.area, enclosing + signed, 'filled area')
}

for (const [a, b, s] of [
  [1, 0, 1],
  [0, 1, 1],
  [3, 4, 5],
]) {
  const contact = 3.5 * s
  const ulp = 2 ** (Math.floor(Math.log2(contact)) - 52)
  for (const hole of [false, true]) {
    const direction = hole ? 'dilate complement' : 'erode'
    for (const [stage, d, starts] of [
      ['vertex contact', contact, [0, 2, 4]],
      ['one ULP beyond', contact + ulp, [0, 2, 4]],
      ['separated', contact + s * 2 ** -20, [0]],
    ]) {
      for (const start of starts) {
        test(`channel ${stage} ${direction} basis=(${a},${b}) start=${start}`, async () => {
          const out = await computePlanarContours({
            operation: 'offset',
            contours: source(a, b, hole, start),
            distance: hole ? d : -d,
            tolerance,
          })
          check(out, a, b, s, d, hole)
        })
      }
    }
  }
}
