import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const M = 2 ** 20
const g = 2 ** -30
const u = 5 * 2 ** -31

// All input and expected endpoint coordinates are multiples of 2^-31.
// Compare the actual sum to an integer sum before using a translated point.
const ticks = (x) => BigInt(x * 2 ** 31)
function shift(x, dx) {
  const result = x + dx
  assert.equal(ticks(result), ticks(x) + ticks(dx), `inexact translation of ${x} by ${dx}`)
  return result
}

const semicircle = {
  rows: [
    [54 * g, 0, 1],
    [0, 0],
  ],
  width: 10 * M,
  distance: 12 * g,
  // Radius 27g shrinks to 15g. The chord at y=12g has half-width 9g.
  left: 18 * g,
  right: 36 * g,
  y: 12 * g,
  bulge: 1 / 3,
  area: (225 * Math.atan2(9, 12) - 108) * g ** 2,
}

const asymmetric = {
  rows: [
    [-M, -4 * u],
    [35 * M, -4 * u],
    [24 * u, 0, 1],
    [0, 0],
  ],
  width: 19 * M,
  distance: 7 * u,
  // The bottom rises to 3u. Only a segment of the radius 5u disk survives.
  left: 8 * u,
  right: 16 * u,
  y: 3 * u,
  bulge: 0.5,
  area: (25 * Math.atan2(4, 3) - 12) * u ** 2,
}

function ring(rows, hole) {
  const vertices = rows.map(([x, y, bulge = 0], i) => ({
    point: [x, y, 0],
    bulge: hole ? -(rows.at(i - 1)[2] ?? 0) : bulge,
  }))
  return { closed: true, vertices: hole ? vertices.reverse() : vertices }
}

function source(f, depth, origin) {
  const contours = [ring(f.rows, depth % 2 === 1)]
  for (let i = 0; i < depth; i++) {
    const halfWidth = f.width + i * M
    const left = shift(-halfWidth, origin)
    const right = shift(halfWidth, origin)
    const r = i + 1
    // Semicircular ends keep the frame vertices at fixed X under offset.
    contours.unshift(
      ring(
        [
          [left, -r],
          [right, -r, 1],
          [right, r],
          [left, r, 1],
        ],
        (depth - i) % 2 === 0,
      ),
    )
  }
  for (const { vertices } of contours) {
    for (const { point } of vertices) shift(point[0], -origin)
  }
  // The support center can round in the local frame even though both
  // source vertices and both exact intersections translate losslessly.
  shift(f.left, -origin)
  shift(f.right, -origin)
  return contours
}

function near(actual, expected, label) {
  assert.ok(
    Math.abs(actual / expected - 1) <= 1e-10,
    `${label} got ${actual}, expected ${expected}`,
  )
}

async function check(f, depth, origin) {
  const hole = depth % 2 === 1
  const sign = hole ? -1 : 1
  const out = await computePlanarContours({
    operation: 'offset',
    contours: source(f, depth, origin),
    distance: -sign * f.distance,
    tolerance,
  })
  assert.equal(out.receipt.tolerance, tolerance)
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, depth + 1)
  assert.equal(out.contours.length, depth + 1)
  assert.ok(out.contours.every((c) => c.closed))
  const [cap, ...frames] = out.contours.toSorted((a, b) => Math.abs(a.area) - Math.abs(b.area))
  for (const [i, frame] of frames.entries()) {
    const winding = i % 2 === 0 ? -sign : sign
    const r = i + 1 - winding * sign * f.distance
    const area = 4 * (f.width + i * M) * r + Math.PI * r ** 2
    assert.equal(frame.hole, winding < 0)
    near(frame.area, winding * area, `frame ${i} area`)
  }

  assert.equal(cap.hole, hole)
  assert.equal(cap.vertices.length, 2, 'one circular arc and one chord')
  const [left, right] = cap.vertices.toSorted((a, b) => a.point[0] - b.point[0])
  const [arc, line] = hole ? [left, right] : [right, left]
  assert.equal(line.bulge, 0)
  near(arc.bulge, sign * f.bulge, 'native bulge')
  assert.ok(((f.right - f.left) * f.bulge) / 4 > tolerance, 'positive inradius beyond tolerance')
  near(left.point[0], f.left, 'left endpoint x')
  near(right.point[0], f.right, 'right endpoint x')
  for (const v of cap.vertices) near(v.point[1], f.y, 'chord height')

  // The cap is smaller than one ULP of any enclosing frame area.
  near(cap.area, sign * f.area, 'reported local area')
  near(measuredArea(cap.vertices), sign * f.area, 'integrated local area')
  if (depth === 0) near(out.area, f.area, 'single ring area')
}

test('offset eccentric cap isolated semicircle', () => check(semicircle, 0, 27 * g))
for (const depth of [0, 1, 2, 3, 8, 9]) {
  test(`offset eccentric cap asymmetric base frames=${depth}`, () =>
    check(asymmetric, depth, 17 * M))
}

// The right end of the innermost frame moves by exactly one ULP from
// 24g to 28g. The small ring and its required world endpoints stay fixed.
for (const [label, origin] of [
  ['centered', 0],
  ['8M+24g', 8 * M + 24 * g],
  ['8M+28g', 8 * M + 28 * g],
  ['8M+40g', 8 * M + 40 * g],
  ['9M', 9 * M],
]) {
  for (const depth of [1, 2, 3, 8, 9]) {
    test(`offset eccentric cap ${label} frames=${depth}`, () => check(semicircle, depth, origin))
  }
}
