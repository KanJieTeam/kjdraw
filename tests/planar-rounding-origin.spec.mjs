import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const formats = ['JSON', 'KJD', 'DXF']
const units = 'meter'
const h = 2 ** -52
const A = [[1.0625 + h, 0], [1.6875, 0], [1.6875, 8], [1.0625 + h, 8]]
const B = [[1.25, -1], [1.625, -1], [1.625 + h, 7], [1.25 + h, 7]]

function intersection(rows) {
  const contours = rows.map(points => ({
    closed: true,
    vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
  }))
  return { operation: 'intersection', tolerance: 1e-7, contours }
}

// At y = 0 each side of B has advanced h/8 from its lower endpoint.
// In units of 2^-55 the lower cuts advance one tick and the upper corners eight.
const ticks = value => BigInt(value * 2 ** 55)
const left = ticks(1.25), right = ticks(1.625)
const world = [
  [left + 1n, 0n], [right + 1n, 0n],
  [right + 8n, ticks(7)], [left + 8n, ticks(7)],
]

function checkWorld({ origin, localContours }, expected) {
  assert.equal(origin[2], 0)
  assert.equal(localContours.length, 1)
  const [ring] = localContours
  assert.equal(ring.closed, true)
  assert.equal(ring.vertices.length, expected.length)
  const actual = ring.vertices.map(({ point, bulge }) => {
    assert.equal(point[2], 0)
    assert.equal(bulge, 0)
    return [ticks(origin[0]) + ticks(point[0]), ticks(origin[1]) + ticks(point[1])]
  })
  // Accept any cyclic start while preserving every directed edge.
  const start = actual.findIndex(([x, y]) => x === expected[0][0] && y === expected[0][1])
  assert.notEqual(start, -1)
  assert.deepEqual(actual.slice(start).concat(actual.slice(0, start)), expected)
}

function checkFrame(frame, expected) {
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  checkWorld(frame, expected)
}

const identity = point => point
for (const [label, operands, transform, reflected] of [
  ['original', [A, B], identity, false],
  ['quarter turn', [A, B], ([x, y]) => [-y, x], false],
  ['reflection', [A, B], ([x, y]) => [-x, y], true],
  ['swapped operands', [B, A], identity, false],
]) {
  test(`exact frame retains both one-eighth-ulp cuts through all formats (${label})`, async () => {
    const request = intersection(operands.map(points => points.map(transform)))
    const expected = world.map(transform)
    if (reflected) expected.reverse()
    checkFrame(await computePlanarContourFrame(request), expected)

    for (const format of formats) {
      const file = await exportPlanarContourFrame(request, format, units)
      assert.equal(file.status, 'verified_checked', file.reason ?? format)
      checkFrame(file.frame, expected)
      checkWorld(await readPlanarContourFrame(file.data, format, units), expected)
      const proof = await verifyPlanarContourFrameFile(request, file.data, format, units)
      checkFrame(proof, expected)
    }
  })
}

test('both axes have just one lossless origin and one input ulp can remove it', async () => {
  const H = 1.8125
  const sample = c => intersection([
    [[H,H],[c,H],[H,c]],
    [[1.75,1.75],[2.75,1.75+h],[1.75+h,2.75]],
  ])
  // The off-grid cut q = 1.75+h/16 and the source c require an origin
  // strictly between q-1/8 and c+1. Both axes have just one float there.
  const request = sample(0.625+3*h/2)
  const origin = [1.625+h,1.625+h,0]
  const scale = 2 ** 56
  const tick = x => BigInt(x*scale)
  const high = tick(H), low = tick(1.75), cut = low+1n
  const corners = [[high,high],[cut,high],[low,low],[high,cut]]
  const impossible = sample(0.625+h/2)
  for (const format of formats) {
    const file = await exportPlanarContourFrame(request,format,units)
    assert.equal(file.status,'verified_checked',file.reason)
    const decoded = await readPlanarContourFrame(file.data,format,units)
    assert.deepEqual(decoded.origin,origin)
    assert.equal(decoded.localContours.length,1)
    const actual = decoded.localContours[0].vertices.map(({point}) =>
      [0,1].map(i => tick(origin[i])+tick(point[i])))
    const start = actual.findIndex(([x,y]) => x === high && y === high)
    assert.notEqual(start,-1)
    assert.deepEqual(actual.slice(start).concat(actual.slice(0,start)),corners)
    assert.deepEqual(await verifyPlanarContourFrameFile(request,file.data,format,units),file.frame)
    // The intersection did not move. Its frame is no longer lossless for
    // the original input, so reusing the previous file must fail as well.
    const refused = {status:'refused',reason:'inexact-frame'}
    assert.deepEqual(await exportPlanarContourFrame(impossible,format,units),refused)
    assert.deepEqual(await verifyPlanarContourFrameFile(impossible,file.data,format,units),refused)
  }
})

test('a cut at x = 4/3 still refuses an exact frame without emitting a file', async () => {
  const request = intersection([
    [[0, 0], [5, 0], [5, 5], [0, 5]],
    [[1, -1], [2, 2], [1, 3]],
  ])
  const refused = { status: 'refused', reason: 'inexact-frame' }
  assert.deepEqual(await computePlanarContourFrame(request), refused)
  for (const format of formats) {
    const file = await exportPlanarContourFrame(request, format, units)
    assert.equal('data' in file, false, format)
    assert.deepEqual(file, refused, format)
  }
})
