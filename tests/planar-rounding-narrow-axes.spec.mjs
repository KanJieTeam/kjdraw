import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const tiny = Number.MIN_VALUE, tolerance = 1e-7, units = 'meter'
const rect = (x, y, u, v) => [[x, y], [u, y], [u, v], [x, v]]
const ring = points => ({
  closed: true, vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

// In integer ticks, s - Number.MIN_VALUE remains distinguishable from s.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0), exponent = bits >> 52n
  const fraction = bits & ((1n << 52n) - 1n)
  const value = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction
  return x < 0 ? -value : value
}

function sample(m, s, { mirror = false, far = false, swap = false } = {}) {
  const [lo, bottom, top, hi] = far ? [m - 16, m - 9, m - 9 + s, m] : [-m, tiny, s, m / 2]
  const transform = ([x, y]) => {
    const u = mirror ? -x : x
    return swap ? [y, u] : [u, y]
  }
  const a = rect(-m, lo, s, top), b = rect(tiny, bottom, m / 2, hi)
  const contours = [a, b].map(points => ring(points.map(transform)))
  const input = { operation: 'intersection', tolerance, contours }
  const expected = rect(tiny, bottom, s, top).map(transform)
  if (mirror !== swap) expected.reverse()
  const width = ticks(s) - 1n
  assert.ok(width > ticks(tolerance))
  assert.equal(ticks(top) - ticks(bottom), far ? ticks(s) : width)
  const proof = certifyPlanarBoolean(input, [ring(expected)])
  assert.equal(proof.status, 'verified_exact', proof.reason)
  assert.equal(proof.symmetricDifferenceAreaBound, 0)
  return { input, expected, farAxis: far ? (swap ? 0 : 1) : undefined }
}

function checkWorld({ origin, localContours }, { expected, farAxis }) {
  assert.equal(origin[2], 0)
  if (farAxis !== undefined) assert.notEqual(origin[farAxis], 0)
  assert.equal(localContours.length, 1)
  const [loop] = localContours
  assert.equal(loop.closed, true)
  if ('hole' in loop) assert.equal(loop.hole, false)
  const points = loop.vertices.map(({ point: [x, y, z], bulge }) => {
    assert.equal(z, 0)
    assert.equal(bulge, 0)
    return [ticks(origin[0]) + ticks(x), ticks(origin[1]) + ticks(y)]
  })
  const target = expected.map(p => p.map(ticks))
  const start = points.findIndex(([x, y]) => x === target[0][0] && y === target[0][1])
  assert.notEqual(start, -1)
  assert.deepEqual(points.slice(start).concat(points.slice(0, start)), target)
}

function checkFrame(frame, fixture) {
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.tolerance, tolerance)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  checkWorld(frame, fixture)
}

async function roundTrip(fixture, format) {
  const { input } = fixture
  const file = await exportPlanarContourFrame(input, format, units)
  assert.equal(file.status, 'verified_checked', file.reason)
  checkFrame(file.frame, fixture)
  checkWorld(await readPlanarContourFrame(file.data, format, units), fixture)
  checkFrame(await verifyPlanarContourFrameFile(input, file.data, format, units), fixture)
  return file.data
}

for (const [m, n, divisor] of [[2 ** 27, 20, 16], [1e9, 17, 128]]) {
  const s = 2 ** -n
  for (const mirror of [false, true]) {
    test(`narrow intersection M=${m}, s=2^-${n}, mirror=${mirror}`, async () => {
      const fixture = sample(m, s, { mirror })
      checkFrame(await computePlanarContourFrame(fixture.input), fixture)
    })
  }

  test(`adjacent wider intersection M=${m}, s=2^-${n - 1}`, async () => {
    const fixture = sample(m, 2 * s)
    checkFrame(await computePlanarContourFrame(fixture.input), fixture)
  })

  // Dividing the upper level while retaining the one-tick lower level
  // would put the middle case just below tolerance.
  for (const delta of [-1, 0, 1]) {
    test(`narrow intersection around the contraction threshold M=${m}, delta=${delta} ulp`, async () => {
      const end = divisor * (tolerance + delta * 2 ** -76)
      assert.equal(ticks(end / divisor) - 1n > ticks(tolerance), delta > 0)
      const fixture = sample(m, end)
      checkFrame(await computePlanarContourFrame(fixture.input), fixture)
    })
  }

  for (const format of ['JSON', 'KJD', 'DXF']) {
    test(`${format} retains both subnormal coordinates at M=${m}, s=2^-${n}`, async () => {
      await roundTrip(sample(m, s), format)
    })
    test(`${format} retains a narrow span with a nonzero origin at M=${m}`, async () => {
      await roundTrip(sample(m, s, { far: true, swap: n === 17 }), format)
    })
  }
}

test('JSON replay rejects losing one subnormal tick at a single corner', async () => {
  const fixture = sample(1e9, 2 ** -17, { far: true })
  const doc = JSON.parse(await roundTrip(fixture, 'JSON'))
  const corner = doc.localContours[0].vertices.find(v => ticks(v.point[0]) + ticks(doc.origin[0]) === 1n)
  assert.ok(corner)
  corner.point[0] = -doc.origin[0]
  const changed = JSON.stringify(doc)
  await readPlanarContourFrame(changed, 'JSON', units)
  assert.deepEqual(await verifyPlanarContourFrameFile(fixture.input, changed, 'JSON', units),
    { status: 'refused', reason: 'frame-mismatch' })
})
