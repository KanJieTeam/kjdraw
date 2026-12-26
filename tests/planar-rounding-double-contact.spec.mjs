import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, computePlanarContours, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

// Decode binary64 in units of 2^-1074 before adding the frame translation.
function ticks(x) {
  assert.ok(Number.isFinite(x))
  const bytes = Buffer.alloc(8)
  bytes.writeDoubleBE(Math.abs(x))
  const bits = bytes.readBigUInt64BE(), exponent = bits >> 52n
  const fraction = bits & ((1n << 52n) - 1n)
  const magnitude = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction
  return x < 0 ? -magnitude : magnitude
}

function sample(p, n, reflect) {
  const transform = reflect ?? (point => point)
  const left = [Number.MIN_VALUE, 2], right = [4 - 2 ** -n, 2]
  const a = [[0, 0], p, [4, 0], [4, 2], [0, 2]]
  const b = [left, [2, 1.5], right, [2, 0.5]]
  const contours = [a, b].map(rows => ({
    closed: true,
    vertices: rows.map(point => ({ point: [...transform(point), 0], bulge: 0 })),
  }))
  // Both contacts occur in both positive cycles. The upper triangle follows
  // the top edge from right to left, the lower ring follows the notch.
  const expected = [
    [...a.slice(0, 4), right, b[3], left, a[4]],
    [right, left, b[1]],
  ].map(rows => {
    const points = rows.map(point => transform(point).map(ticks))
    return reflect ? points.reverse() : points
  })
  return { input: { operation: 'difference', tolerance: 1e-7, contours }, expected }
}

function checkWorld({ origin, localContours }, expected) {
  assert.equal(origin[2], 0)
  const rings = localContours.toSorted((a, b) => b.vertices.length - a.vertices.length)
  assert.deepEqual(rings.map(r => r.vertices.length), [8, 3])
  for (const [i, ring] of rings.entries()) {
    assert.equal(ring.closed, true)
    if ('hole' in ring) assert.equal(ring.hole, false)
    const actual = ring.vertices.map(({ point, bulge }) => {
      assert.equal(point[2], 0)
      assert.equal(bulge, 0)
      return [0, 1].map(k => ticks(origin[k]) + ticks(point[k]))
    })
    const [x, y] = expected[i][0]
    const start = actual.findIndex(([u, v]) => u === x && v === y)
    assert.notEqual(start, -1)
    assert.deepEqual(actual.slice(start).concat(actual.slice(0, start)), expected[i])
  }
}

function checkFrame(frame, expected) {
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.tolerance, 1e-7)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  assert.deepEqual(frame.localContours.map(r => r.hole), [false, false])
  checkWorld(frame, expected)
}

const edges = [[1e-7, 2 ** -52], [6e-8, 8e-8]]
for (const p of edges) for (const n of [49, 50, 51]) {
  for (const [label, reflect] of [
    ['original', undefined], ['reflect x', ([x, y]) => [-x, y]],
    ['reflect y', ([x, y]) => [x, -y]], ['swap axes', ([x, y]) => [y, x]],
  ]) {
    test(`double contact retains two directed outer rings at P=(${p}), n=${n}, ${label}`, async () => {
      const { input, expected } = sample(p, n, reflect)
      checkFrame(await computePlanarContourFrame(input), expected)
    })
  }
}

for (const format of ['JSON', 'KJD', 'DXF']) {
  test(`double contact at n=51 survives ${format} without auxiliary vertices`, async () => {
    const { input, expected } = sample(edges[0], 51)
    const file = await exportPlanarContourFrame(input, format, 'meter')
    assert.equal(file.status, 'verified_checked', file.reason)
    checkFrame(file.frame, expected)
    checkWorld(await readPlanarContourFrame(file.data, format, 'meter'), expected)
    checkFrame(await verifyPlanarContourFrameFile(input, file.data, format, 'meter'), expected)
  })
}

test('equal filled area with a different pairing at the two contacts fails file verification', async () => {
  const { input } = sample(edges[0], 51)
  const file = await exportPlanarContourFrame(input, 'JSON', 'meter')
  assert.equal(file.status, 'verified_checked', file.reason)
  const doc = JSON.parse(file.data)
  const [a, b] = input.contours.map(r => r.vertices)
  // Route the outer cycle straight through both contacts, leaving the
  // diamond as a hole. The source set is unchanged but the cycles differ.
  const connected = [
    { closed: true, hole: false, vertices: [...a.slice(0, 4), b[2], b[0], a[4]] },
    { closed: true, hole: true, vertices: b },
  ]
  assert.equal(certifyPlanarBoolean(input, connected).status, 'verified_exact')
  doc.localContours = connected.map(r => ({ ...r, vertices: r.vertices.map(v => ({
    ...v, point: v.point.map((x, i) => x - doc.origin[i]),
  })) }))
  const proof = await verifyPlanarContourFrameFile(input, JSON.stringify(doc), 'JSON', 'meter')
  assert.deepEqual(proof, { status: 'refused', reason: 'frame-mismatch' })
})

test('the exposed corner inverse admits only its two original neighbours', async () => {
  const { input } = sample(edges[1], 51)
  const frame = await computePlanarContourFrame(input)
  assert.equal(frame.status, 'verified_checked', frame.reason)
  const local = input.contours.map(r => ({ ...r, vertices: r.vertices.map(v => ({
    ...v, point: v.point.map((x, i) => x - frame.origin[i]),
  })) }))
  const candidates = [...linearFrameTrials(local, frame.localContours, input.tolerance, false)]
  const extended = candidates.find(t => t.tolerance === 1e-7 && t.contours[0].vertices.some(v => v.point[0] < 0))
  const construction = { ...input, contours: extended.contours }
  const native = await computePlanarContours(construction)
  assert.equal(certifyPlanarBoolean(construction, native.contours).status, 'verified_exact')
  assert.equal(certifyPlanarBoolean({ ...input, contours: local }, extended.undo(native.contours)).status, 'verified_exact')
  for (const mutation of ['extra', 'corner', 'neighbour', 'missing']) {
    const rings = structuredClone(native.contours)
    const ring = rings.find(r => r.vertices.some(v => v.point[0] < 0))
    const i = ring.vertices.findIndex(v => v.point[0] < 0)
    const j = (i + 1) % ring.vertices.length
    const corner = ring.vertices[i], next = ring.vertices[j]
    if (mutation === 'extra') {
      const point = corner.point.map((x, k) => (x + next.point[k]) / 2)
      ring.vertices.splice(i + 1, 0, { point, bulge: 0 })
    } else if (mutation === 'corner') corner.point[0] /= 2
    else if (mutation === 'neighbour') next.point[0] += Number.MIN_VALUE
    else ring.vertices.splice(i, 1)
    assert.equal(extended.undo(rings), undefined, mutation)
  }
})
