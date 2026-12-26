import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, createKJDrawSDK, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK()
const units = 'meter'
const schema = 'kjdraw.planar-local-contours.v1'
const tolerance = 1e-7
const ring = points => ({
  closed: true, vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

function sample() {
  const tiny = Number.MIN_VALUE
  const a = [[0, 0], [tolerance, tiny], [2, -1e9], [1e9, -1e9], [4, 0], [4, 2], [2, 2], [0, 2]]
  const contacts = [[tiny, 2], [1, 2], [2, 2], [3, 2], [4 - 2 ** -51, 2]]
  const tips = [48, 51, 51, 52].map((n, i) => [i + 0.5, 2 - 2 ** -n])
  const bottom = [2, 0.5]
  const b = [...tips.flatMap((p, i) => [contacts[i], p]), contacts[4], a[4], bottom]
  const input = { operation: 'difference', tolerance, contours: [ring(a), ring(b)] }
  // Four top triangles, the right sliver and the lower region form a cycle of contacts.
  const expected = [
    ...tips.map((p, i) => [contacts[i], p, contacts[i + 1]]),
    [a[4], a[5], contacts[4]],
    [...a.slice(0, 5), bottom, contacts[0], a[7]],
  ]
  return { input, expected }
}

const bytes = Buffer.alloc(8)
function ticks(x) {
  assert.ok(Number.isFinite(x))
  bytes.writeDoubleBE(Math.abs(x))
  const bits = bytes.readBigUInt64BE()
  const e = bits >> 52n, fraction = bits & ((1n << 52n) - 1n)
  const n = e ? ((1n << 52n) + fraction) << (e - 1n) : fraction
  return x < 0 ? -n : n
}

function twiceArea(points) {
  return points.reduce((sum, [x, y], i) => {
    const [u, v] = points[(i + 1) % points.length]
    return sum + x * v - y * u
  }, 0n)
}

// Ignore only the first vertex and the order of the six contours.
function cycles(rows) {
  return rows.map(points => {
    assert.ok(twiceArea(points) > 0n)
    const keys = points.map(p => p.join(','))
    const start = keys.indexOf(keys.toSorted()[0])
    return keys.slice(start).concat(keys.slice(0, start)).join('|')
  }).sort()
}

function checkWorld({ origin, localContours }, expected, format) {
  assert.equal(origin[2], 0)
  assert.equal(localContours.length, 6, format)
  const [ox, oy] = origin.map(ticks)
  const actual = localContours.map(row => {
    assert.equal(row.closed, true)
    if ('hole' in row) assert.equal(row.hole, false)
    return row.vertices.map(({ point: [x, y, z], bulge }) => {
      assert.equal(z, 0)
      assert.equal(bulge, 0)
      return [ox + ticks(x), oy + ticks(y)]
    })
  })
  assert.deepEqual(cycles(actual), cycles(expected), format)
}

async function convert(data, format, next, decoded) {
  const { origin, localContours } = decoded
  if (next === 'JSON') return JSON.stringify({ schema, units, origin, localContours })
  const doc = format === 'JSON' ? sdk.createDocument({ units }) : await sdk.readDocument(data, { format })
  if (format === 'JSON') {
    await doc.transact('Import touching contours', tx => {
      const block = tx.upsertTableRecord('blockRecords', {
        name: 'CONTACTS', payload: { basePoint: [0, 0, 0], entityIds: [] },
      })
      for (const { vertices } of localContours) {
        tx.createEntity('LWPOLYLINE', { closed: true, vertices }, { ownerId: block.id })
      }
      tx.createEntity('INSERT', { blockRecordId: block.id, position: origin, rotation: 0, scale: [1, 1, 1] })
    })
  }
  return sdk.writeDocument(doc, next === 'DXF' ? { format: next, version: '2018' } : { format: next })
}

test('six touching difference rings survive every directed exchange between JSON, KJD and DXF', async () => {
  const { input, expected } = sample()
  const certificate = certifyPlanarBoolean(input, expected.map(ring))
  assert.equal(certificate.status, 'verified_exact', certificate.reason)
  assert.equal(certificate.symmetricDifferenceAreaBound, 0)
  const target = expected.map(row => row.map(p => p.map(ticks)))
  const file = await exportPlanarContourFrame(input, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  let data = file.data
  const route = ['JSON', 'KJD', 'DXF', 'JSON', 'DXF', 'KJD', 'JSON']
  for (const [i, format] of route.entries()) {
    const decoded = await readPlanarContourFrame(data, format, units)
    checkWorld(decoded, target, format)
    const proof = await verifyPlanarContourFrameFile(input, data, format, units)
    assert.equal(proof.status, 'verified_checked', proof.reason)
    assert.equal(proof.tolerance, tolerance)
    assert.equal(proof.cumulativeDistanceUpper, 0)
    assert.equal(proof.symmetricDifferenceUpper, 0)
    checkWorld(proof, target, format)
    if (route[i + 1]) data = await convert(data, format, route[i + 1], decoded)
  }
})

test('moving both occurrences of one contact by one ulp preserves total area but fails replay', async () => {
  const { input, expected } = sample()
  const file = await exportPlanarContourFrame(input, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  const edited = JSON.parse(file.data)
  const [ox, oy] = edited.origin.map(ticks)
  const hits = edited.localContours.flatMap(row => row.vertices).filter(({ point: [x, y] }) =>
    ox + ticks(x) === ticks(2) && oy + ticks(y) === ticks(2))
  assert.equal(hits.length, 2)
  for (const { point } of hits) point[0] += 2 ** -51

  // The two middle triangles have equal heights, so their area changes cancel exactly.
  const before = expected.map(row => row.map(p => p.map(ticks)))
  const after = before.map(row => row.map(([x, y]) =>
    x === ticks(2) && y === ticks(2) ? [ticks(2 + 2 ** -51), y] : [x, y]))
  const total = rows => rows.reduce((sum, row) => sum + twiceArea(row), 0n)
  assert.equal(total(after), total(before))
  let data = JSON.stringify(edited)
  for (const [format, next] of [['JSON', 'KJD'], ['KJD', 'DXF'], ['DXF']]) {
    const decoded = await readPlanarContourFrame(data, format, units)
    checkWorld(decoded, after, format)
    const proof = await verifyPlanarContourFrameFile(input, data, format, units)
    assert.deepEqual(proof, { status: 'refused', reason: 'frame-mismatch' }, format)
    if (next) data = await convert(data, format, next, decoded)
  }
})
