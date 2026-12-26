import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as sdk from '../packages/kjdraw-sdk/src/index.js'

const url = new URL('../web/public/kjcore/kjcore.wasm', import.meta.url)
const { instance } = await WebAssembly.instantiate(await readFile(url))
const raw = instance.exports
const wasm = sdk.createWasmGeometryBackend(instance)

// No backend registration. A JS call must never silently test the WASM path twice.
function referenceArea(vertices) {
  assert.equal(sdk.getGeometryBackendStatus().mode, 'reference')
  return sdk.polylineArea2(vertices)
}

function checkArea(area, ring, expected) {
  for (let i = 0; i < ring.length; i++) {
    const shifted = ring.slice(i).concat(ring.slice(0, i))
    for (const [vertices, sign] of [[shifted, 1], [shifted.slice().reverse(), -1]]) {
      const actual = area(vertices)
      assert.ok(actual === sign * expected, `rotation ${i}, direction ${sign}: ${actual} vs ${sign * expected}`)
    }
  }
}

for (const [name, area] of [['JS', referenceArea], ['WASM', vertices => wasm.polylineArea2(vertices)]]) {
  test(`${name} signed area is invariant under exact translations of a small rectangle`, () => {
    for (const [x, y, w, h] of [[0, 0, 1, 1], [2 ** 27, 2 ** 27, 1, 1],
      [2 ** 40, -(2 ** 40), 1 / 8, 3 / 8], [2 ** 52, 2 ** 52, 1, 3]]) {
      checkArea(area, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], w * h)
    }
  })

  test(`${name} signed area resolves the unit determinant of adjacent large integers`, () => {
    // n^2 - (n-1)(n+1) = 1. Translating to the first vertex alone cannot recover this residual.
    for (const n of [2 ** 27, 2 ** 40, 2 ** 52]) {
      checkArea(area, [[0, 0], [n, n - 1], [n + 1, n]], 0.5)
    }
  })

  test(`${name} area survives an overflowing collinear product and a subnormal result`, () => {
    // The first two edges lie on y = x. Base 2^-600 times altitude 2^601 gives area 1.
    const s = 2 ** 600
    checkArea(area, [[0, 0], [s, s], [2 * s, 2 * s], [0, 1 / s]], 1)
    // Individual shoelace products underflow, but the square covers exactly one subnormal unit.
    const h = 2 ** -538
    checkArea(area, [[-h, -h], [h, -h], [h, h], [-h, h]], Number.MIN_VALUE)
  })

  test(`${name} area handles a repeated closing point and a collinear ring`, () => {
    checkArea(area, [[0, 0], [4, 0], [4, 3], [0, 0]], 6)
    checkArea(area, [[1, -1], [2, -2], [3, -3]], 0)
  })
}

const scale = 2 ** 600
const halfSpan = 2 ** 1023
const origin = 2 ** 52
// Projection point, distance and parameter are each rounded from the geometric result.
// The nearest point is not necessarily reconstructible from the rounded parameter.
const samples = [
  ['ordinary interior', [3, 4], [0, 0], [6, 0], [3, 0], 4, 0.5],
  ['endpoint with two inexact subtractions', [-0.1, -0.3], [0.1, 0.1], [1, 1], [0.1, 0.1], 0.4472135954999579, 0],
  ['endpoint clamp', [-3, 4], [0, 0], [6, 0], [0, 0], 5, 0],
  ['zero-length segment', [4, 6], [1, 2], [1, 2], [1, 2], 5, 0],
  ['long horizontal', [1, 1], [0, 0], [scale, 0], [1, 0], 1, 1 / scale],
  ['long vertical', [-2, -1], [0, 0], [0, -scale], [0, -1], 2, 1 / scale],
  // (-1,7) = (3,4) + (-4,3), with (-4,3) perpendicular to the segment.
  ['long oblique', [-1, 7], [0, 0], [3 * scale, 4 * scale], [3, 4], 5, 1 / scale],
  ['overflowing endpoint difference', [1, 2], [-halfSpan, 0], [halfSpan, 0], [1, 0], 2, 0.5],
  ['underflowing parameter', [1 / scale, 3], [0, 0], [scale, 0], [1 / scale, 0], 3, 0],
  // At 2^52 both midpoint coordinates round to the even integer. The normal gap is still sqrt(1/2).
  ['translated half-ulp projection', [origin + 1, origin], [origin, origin], [origin + 2, origin + 2],
    [origin, origin], Math.SQRT1_2, 0.25],
]

for (const [label, point, a, b, expected, distance, t] of samples) {
  const reversed = a[0] === b[0] && a[1] === b[1] ? 0 : 1 - t
  test(`JS closestPointOnSegment2 in both directions: ${label}`, () => {
    for (const [start, end, parameter] of [[a, b, t], [b, a, reversed]]) {
      const result = sdk.closestPointOnSegment2(point, start, end)
      assert.deepEqual(result.point, expected)
      assert.equal(result.parameter, parameter)
      assert.equal(result.distance, distance)
    }
  })

  test(`WASM point_segment_distance_2d in both directions: ${label}`, () => {
    for (const [start, end] of [[a, b], [b, a]]) {
      const result = raw.point_segment_distance_2d(...point, ...start, ...end)
      assert.equal(raw.kjcore_last_error(), 0)
      assert.equal(result, distance)
    }
  })
}


test('subnormal perpendicular distances round once, even when both coordinate residuals round to zero', () => {
  const unit = Number.MIN_VALUE
  for (const [n, expected] of [[1, 1], [3, 2], [5, 4]]) {
    for (const [a, b] of [[[0, 0], [1, 1]], [[1, 1], [0, 0]]]) {
      const p = [0, n * unit]
      assert.equal(sdk.closestPointOnSegment2(p, a, b).distance, expected * unit)
      assert.equal(raw.point_segment_distance_2d(...p, ...a, ...b), expected * unit)
      assert.equal(raw.kjcore_last_error(), 0)
    }
  }
})
