import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

// Rotate the half-extents (25, 30) by the 3:4:5 rotation. Dilation
// of the complement gives the same four corners as holes in a disk.
function input(scale, sign) {
  const point = (x, y, bulge = 0) => ({ point: [x * scale, y * scale, 0], bulge })
  const disk = (r, k) => ({ closed: true, vertices: [point(-r, 0, k), point(r, 0, k)] })
  const vertices = [point(9, -38), point(39, 2), point(-9, 38), point(-39, -2)]
  if (sign > 0) vertices.reverse()
  const rings = [{ closed: true, vertices }, disk(15, sign)]
  if (sign > 0) rings.unshift(disk(220, 1))
  return rings
}

// At d=10 the inset corner (15, 20) lies on the expanded circle of
// radius 25. Rationalize the two short legs using a²+b²-r²=g(120+g).
function reference(d, scale) {
  const g = 10 - d
  const a = 15 + g
  const b = 20 + g
  const r = 25 - g
  const excess = g * (120 + g)
  const dx = excess / (a + Math.sqrt(r * r - b * b))
  const dy = excess / (b + Math.sqrt(r * r - a * a))
  const theta = 2 * Math.asin(Math.hypot(dx, dy) / (2 * r))
  const segment =
    theta < 0.01
      ? theta ** 3 * (1 / 6 - theta ** 2 / 120 + theta ** 4 / 5040)
      : theta - Math.sin(theta)
  const area = (scale ** 2 * (dx * dy - r * r * segment)) / 2
  return { a, b, dx, dy, radius: scale * r, area }
}

function nearArea(actual, expected, label, rounding = 0) {
  assert.ok(
    Math.abs(actual - expected) <= 1e-6 * Math.abs(expected) + rounding,
    `${label}: ${actual} vs ${expected}`,
  )
}

function checkCorner(ring, target, scale, sign, tolerance, remaining) {
  const { a, b, dx, dy, radius, area } = target
  const { vertices } = ring
  const limit = Math.min(tolerance, Math.min(dx, dy) * scale * 1e-6)
  const close = ([x, y], [u, v]) => Math.hypot(u - x, v - y) <= limit
  const tip = vertices.findIndex((v, i) => !v.bulge && !vertices.at(i - 1).bulge)
  assert.notEqual(tip, -1, 'missing junction of the two straight sides')
  const [x, y] = vertices[tip].point
  const sx = Math.sign(3 * x + 4 * y)
  const sy = Math.sign(3 * y - 4 * x)
  const world = (u, v) => [
    (scale * (3 * sx * u - 4 * sy * v)) / 5,
    (scale * (4 * sx * u + 3 * sy * v)) / 5,
  ]
  assert.ok(remaining.delete(`${sx},${sy}`), 'unexpected or duplicate corner')
  assert.ok(close([x, y], world(a, b)), 'inset corner position')
  const feet = [vertices.at(tip - 1).point, vertices[(tip + 1) % vertices.length].point]
  for (const expected of [world(a - dx, b), world(a, b - dy)]) {
    assert.ok(
      feet.some((p) => close(p, expected)),
      'line/circle intersection',
    )
  }

  // An arc can straddle the original semicircle seam and be emitted in
  // pieces. Check every piece against the same analytical circle.
  let lines = 0
  for (const [i, { point: p, bulge }] of vertices.entries()) {
    const q = vertices[(i + 1) % vertices.length].point
    const chord = Math.hypot(q[0] - p[0], q[1] - p[1])
    assert.ok(chord > tolerance, 'short edge')
    if (!bulge) {
      lines++
      continue
    }
    for (const [u, v] of [p, q]) {
      assert.ok(Math.abs(Math.hypot(u, v) - radius) <= limit, 'off-circle endpoint')
    }
    const k = (sign * chord) / (2 * radius + Math.sqrt(4 * radius ** 2 - chord ** 2))
    assert.ok(Math.abs(bulge / k - 1) <= 1e-6, 'native circular sweep')
  }
  assert.equal(lines, 2, 'two straight sides')
  assert.ok(vertices.length > lines, 'missing native arc')
  const measured = measuredArea(vertices)
  nearArea(ring.area, -sign * area, 'reported corner area')
  nearArea(measured, -sign * area, 'integrated corner area')
  return measured
}

function check({ contours, receipt, area }, d, scale, sign, tolerance) {
  const holes = sign > 0
  const corners = contours.filter((ring) => ring.hole === holes)
  const frame = contours.filter((ring) => ring.hole !== holes)
  const frameArea = holes ? Math.PI * ((220 + d) * scale) ** 2 : 0
  const rounding = 16 * Number.EPSILON * frameArea
  assert.equal(receipt.resultCount, contours.length)
  assert.equal(receipt.tolerance, tolerance)
  assert.equal(receipt.backendTolerance, tolerance)
  assert.ok(
    contours.every((ring) => ring.closed),
    'closed boundaries',
  )
  assert.equal(frame.length, Number(holes), 'enclosing disk count')
  if (holes) {
    assert.ok(Math.abs(frame[0].area - frameArea) <= rounding, 'reported frame area')
    assert.ok(
      Math.abs(measuredArea(frame[0].vertices) - frameArea) <= rounding,
      'integrated frame area',
    )
  }
  let total = 0
  if (d < 10) {
    const target = reference(d, scale)
    // Index by the signs in the rectangle frame. Report the corresponding
    // world-space extinction points for any missing components.
    const remaining = new Map([
      ['1,1', [-7, 24]],
      ['1,-1', [25, 0]],
      ['-1,1', [-25, 0]],
      ['-1,-1', [7, -24]],
    ])
    let measured = 0
    for (const ring of corners) {
      measured += checkCorner(ring, target, scale, sign, tolerance, remaining)
    }
    total = -sign * 4 * target.area
    const missing = [...remaining.values()].map(([x, y]) => `(${x * scale},${y * scale})`)
    assert.equal(
      corners.length,
      4,
      `d=${d * scale} missing ${missing.join(' ')}. Integrated corner sum ${measured} vs ${total}`,
    )
    nearArea(measured, total, 'integrated four-corner area')
    nearArea(
      corners.reduce((sum, ring) => sum + ring.area, 0),
      total,
      'reported four-corner area',
    )
  } else {
    assert.equal(corners.length, 0, 'no corners past extinction')
  }
  // Keep the small hole sum separate from the much larger enclosing disk.
  nearArea(area - frameArea, total, 'filled area minus frame', rounding)
}

const before = 10 - 2 ** -17
for (const scale of [1, 0.25]) {
  for (const sign of [-1, 1]) {
    for (const tolerance of [1e-7, 1e-9]) {
      for (const [route, stops] of [
        ['direct', [before]],
        ['refeed', [8, before]],
        ['past extinction', [8, 10.25]],
      ]) {
        const direction = sign < 0 ? 'erode' : 'dilate'
        test(`offset corners ${route} ${direction} scale=${scale} eps=${tolerance}`, async () => {
          let contours = input(scale, sign)
          let previous = 0
          for (const d of stops) {
            const distance = sign * scale * (d - previous)
            const result = await computePlanarContours({
              operation: 'offset',
              contours,
              distance,
              tolerance,
            })
            check(result, d, scale, sign, tolerance)
            contours = result.contours.map(({ closed, vertices }) => ({ closed, vertices }))
            previous = d
          }
        })
      }
    }
  }
}
