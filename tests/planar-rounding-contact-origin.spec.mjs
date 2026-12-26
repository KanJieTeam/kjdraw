import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const units = 'meter'
const formats = ['JSON', 'KJD', 'DXF']
const tolerance = 1e-7
const right = 4 - 2 ** -51
const a = [[0, 0], [4, 0], [4, 2], [0, 2]]
const b = [[0.25, 2], [1, 1.5], [2, 2], [3, 1.5], [right, 2], [2, 0.5]]
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})
const request = (outer, cutter) => ({
  operation: 'difference', tolerance, contours: [ring(outer), ring(cutter)],
})

// The original source edges clear tolerance. Only the output has a one-ulp
// edge between the upper right corner and the third contact.
const cycles = [
  [[0, 0], [4, 0], [4, 2], [right, 2], [2, 0.5], [0.25, 2], [0, 2]],
  [[0.25, 2], [1, 1.5], [2, 2]],
  [[2, 2], [3, 1.5], [right, 2]],
]
const ticks = x => BigInt(x * 2 ** 52)
const rotate = (row, i) => row.slice(i).concat(row.slice(0, i))
const canonical = rows => rows.map(row =>
  row.map((_, i) => rotate(row, i).join('|')).sort()[0]).sort()

function checkWorld({ origin, localContours }, expected, context) {
  assert.equal(origin[2], 0, context)
  assert.deepEqual(localContours.map(r => r.vertices.length).sort(), [3, 3, 7], context)
  const actual = localContours.map(r => {
    assert.equal(r.closed, true, context)
    if ('hole' in r) assert.equal(r.hole, false, context)
    return r.vertices.map(({ point, bulge }) => {
      assert.equal(bulge, 0, context)
      assert.equal(point[2], 0, context)
      return [0, 1].map(i => ticks(origin[i]) + ticks(point[i]))
    })
  })
  assert.deepEqual(canonical(actual), expected, context)
}

function checkFrame(frame, expected, context) {
  assert.equal(frame.status, 'verified_checked', frame.reason ?? context)
  assert.equal(frame.tolerance, tolerance)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  for (const r of frame.localContours) assert.equal(r.hole, false)
  checkWorld(frame, expected, context)
}

// The original search first succeeded on trial 29. Exercise the public budget
// without requiring any particular origin, trial number or construction point.
for (const [label, transform, reflected, reorder] of [
  ['original', p => p, false, false],
  ['reversed winding and shifted starts', p => p, false, true],
  ['mirrored x', ([x, y]) => [-x, y], true, false],
  ['exchanged axes', ([x, y]) => [y, x], true, false],
  ['quarter turn and shifted starts', ([x, y]) => [-y, x], false, true],
]) {
  test(`three contacts retain the one-ulp corner edge in all frame formats (${label})`, async () => {
    const source = (row, i) => (reorder ? rotate(row.toReversed(), i) : row).map(transform)
    const input = request(source(a, 1), source(b, 3))
    const target = cycles.map(row => (reflected ? row.toReversed() : row).map(transform))
    const certificate = certifyPlanarBoolean(input, target.map(ring))
    assert.equal(certificate.status, 'verified_exact', certificate.reason)
    const expected = canonical(target.map(row => row.map(p => p.map(ticks))))
    checkFrame(await computePlanarContourFrame(input), expected, 'compute')
    for (const format of formats) {
      const file = await exportPlanarContourFrame(input, format, units)
      assert.equal(file.status, 'verified_checked', file.reason ?? format)
      checkFrame(file.frame, expected, `${format} export`)
      checkWorld(await readPlanarContourFrame(file.data, format, units), expected, `${format} readback`)
      const proof = await verifyPlanarContourFrameFile(input, file.data, format, units)
      checkFrame(proof, expected, `${format} verification`)
    }
  })
}

test('a one-ulp edge already present in the source prevents export', async () => {
  const input = request([...a.slice(0, 3), [right, 2], a[3]], b)
  for (const format of formats) {
    const file = await exportPlanarContourFrame(input, format, units)
    assert.deepEqual(file, { status: 'refused', reason: 'source-edge' }, format)
    assert.equal('data' in file, false)
  }
})

test('JSON replay rejects a shifted contact or a redundant vertex in the right cap', async () => {
  const input = request(a, b)
  const file = await exportPlanarContourFrame(input, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  for (const edit of ['shift', 'insert']) {
    const data = JSON.parse(file.data)
    const [ox, oy] = data.origin
    const contact = ({ point: [x, y] }) =>
      ticks(ox) + ticks(x) === ticks(right) && ticks(oy) + ticks(y) === ticks(2)
    const cap = data.localContours.find(r => r.vertices.length === 3 && r.vertices.some(contact))
    assert.ok(cap)
    const i = cap.vertices.findIndex(contact)
    if (edit === 'shift') cap.vertices[i].point[0] = 4 - ox
    else cap.vertices.splice(i + 1, 0, { point: [3 - ox, 2 - oy, 0], bulge: 0 })
    const text = JSON.stringify(data)
    await readPlanarContourFrame(text, 'JSON', units)
    const proof = await verifyPlanarContourFrameFile(input, text, 'JSON', units)
    assert.deepEqual(proof, { status: 'refused', reason: 'frame-mismatch' }, edit)
  }
})
