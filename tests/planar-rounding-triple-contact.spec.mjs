import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const tolerance = 1e-7
const units = 'meter'
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

function sample(n) {
  const p = [tolerance, 2 ** -52]
  const left = [Number.MIN_VALUE, 2], middle = [2, 2], right = [4 - 2 ** -51, 2]
  const z = n === 1 ? [[2 + 2 ** -51, 2]] : []
  const y = 2 - 2 ** -n
  const a = [[0, 0], p, [4, 0], [4, 2], ...z, [0, 2]]
  const b = [left, [1, y], middle, [3, y], right, [2, 0.5]]
  const request = { operation: 'difference', tolerance, contours: [ring(a), ring(b)] }

  // Follow the lower boundary and the two caps counterclockwise. Only the
  // right cap traverses the source vertex z, from right back to middle.
  const expected = [
    [[0, 0], p, [4, 0], [4, 2], right, [2, 0.5], left, [0, 2]],
    [left, [1, y], middle],
    [middle, [3, y], right, ...z],
  ]
  return { request, expected }
}

// Integer units of Number.MIN_VALUE keep the left contact distinct from zero.
const view = new DataView(new ArrayBuffer(8))
function ticks(value) {
  assert.ok(Number.isFinite(value))
  view.setFloat64(0, value)
  const bits = view.getBigUint64(0)
  const exponent = (bits >> 52n) & 2047n
  const fraction = bits & ((1n << 52n) - 1n)
  const magnitude = exponent === 0n ? fraction : ((1n << 52n) + fraction) << (exponent - 1n)
  return value < 0 ? -magnitude : magnitude
}

function checkWorld({ origin, localContours }, request, expected) {
  assert.equal(origin[2], 0)
  assert.equal(localContours.length, 3)
  const rows = localContours.map(contour => {
    assert.equal(contour.closed, true)
    if ('hole' in contour) assert.equal(contour.hole, false)
    const points = contour.vertices.map(({ point, bulge }) => {
      assert.equal(point[2], 0)
      assert.equal(bulge, 0)
      return [0, 1].map(axis => {
        const world = origin[axis] + point[axis]
        assert.equal(ticks(world), ticks(origin[axis]) + ticks(point[axis]))
        return world
      })
    })
    // Allow cyclic shifts and ring permutations, never reversal or extra vertices.
    const start = points.reduce((best, [x, y], i) =>
      x < points[best][0] || (x === points[best][0] && y < points[best][1]) ? i : best, 0)
    return points.slice(start).concat(points.slice(0, start))
  })
  rows.sort((a, b) => a[0][0] - b[0][0])
  assert.deepEqual(rows, expected)
  const proof = certifyPlanarBoolean(request, rows.map(ring))
  assert.equal(proof.status, 'verified_exact', proof.reason)
  assert.equal(proof.symmetricDifferenceAreaBound, 0)
}

function checkFrame(frame, request, expected) {
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.tolerance, tolerance)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  checkWorld(frame, request, expected)
}

for (const n of [1, 48, 49, 50, 51]) {
  const label = n === 1 ? 'restore z one ulp from the middle contact' : `retain both caps of height 2^-${n}`
  test(`three contacts on one edge preserve the exact difference and ${label}`, async () => {
    const { request, expected } = sample(n)
    const original = structuredClone(request)
    checkFrame(await computePlanarContourFrame(request), original, expected)
    assert.deepEqual(request, original)
  })
}

for (const n of [1, 51]) {
  test(`three-contact difference survives JSON, KJD and DXF readback (n=${n})`, async () => {
    const { request, expected } = sample(n)
    const original = structuredClone(request)
    for (const format of ['JSON', 'KJD', 'DXF']) {
      const file = await exportPlanarContourFrame(request, format, units)
      assert.equal(file.status, 'verified_checked', file.reason ?? format)
      checkFrame(file.frame, original, expected)
      checkWorld(await readPlanarContourFrame(file.data, format, units), original, expected)
      const proof = await verifyPlanarContourFrameFile(request, file.data, format, units)
      checkFrame(proof, original, expected)
    }
    assert.deepEqual(request, original)
  })
}
