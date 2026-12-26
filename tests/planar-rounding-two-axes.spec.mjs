import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, computePlanarContours,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const t = Number.MIN_VALUE
const tolerance = 1e-7
const units = 'meter'
const formats = ['JSON', 'KJD', 'DXF']
const spans = [2 ** 27, 1e9]
const operations = ['intersection', 'difference', 'union']
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

function sample(m, operation, { s = 4, sx = 1, sy = 1, swap = false } = {}) {
  const a = [[-m, -m], [s, -m], [s, s], [-m, s]]
  const b = [[t, t], [m / 2, t], [m / 2, m / 2], [t, m / 2]]
  const u = [s, t], v = [t, s]
  const boundary = {
    intersection: s === t ? [] : [b[0], u, a[2], v],
    difference: [a[0], a[1], u, b[0], v, a[3]],
    union: [a[0], a[1], u, b[1], b[2], b[3], v, a[3]],
  }[operation]
  const transform = ([x, y]) => swap ? [sy * y, sx * x] : [sx * x, sy * y]
  const contours = [ring(a.map(transform)), ring(b.map(transform))]
  if (sx * sy * (swap ? -1 : 1) < 0) boundary.reverse()
  return { input: { operation, tolerance, contours }, expected: boundary.map(transform) }
}

// Add the origin and local coordinates as integers in units of 2^-1074.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0)
  const e = bits >> 52n
  const fraction = bits & ((1n << 52n) - 1n)
  const magnitude = e ? ((1n << 52n) + fraction) << (e - 1n) : fraction
  return x < 0 ? -magnitude : magnitude
}

function checkWorld({ origin, localContours }, expected, label) {
  assert.equal(origin[2], 0, label)
  if (expected.length === 0) {
    assert.deepEqual(localContours, [], label)
    return
  }
  assert.equal(localContours.length, 1, label)
  const [row] = localContours
  assert.equal(row.closed, true, label)
  if ('hole' in row) assert.equal(row.hole, false, label)
  const [ox, oy] = origin.map(ticks)
  const points = row.vertices.map(({ point: [x, y, z], bulge }) => {
    assert.equal(z, 0, label)
    assert.equal(bulge, 0, label)
    return [ox + ticks(x), oy + ticks(y)]
  })
  const target = expected.map(p => p.map(ticks))
  const start = points.findIndex(([x, y]) => x === target[0][0] && y === target[0][1])
  assert.notEqual(start, -1, label)
  assert.deepEqual(points.slice(start).concat(points.slice(0, start)), target, label)
}

function checkFrame(frame, expected, label) {
  assert.equal(frame.status, 'verified_checked', frame.reason ?? label)
  assert.equal(frame.tolerance, tolerance, label)
  assert.equal(frame.cumulativeDistanceUpper, 0, label)
  assert.equal(frame.symmetricDifferenceUpper, 0, label)
  checkWorld(frame, expected, label)
}

function checkCertificate(input, contours) {
  const proof = certifyPlanarBoolean(input, contours)
  assert.equal(proof.status, 'verified_exact', proof.reason)
  assert.equal(proof.symmetricDifferenceAreaBound, 0)
}

test('a two-axis construction with explicit cuts certifies against the original unsplit rectangles', async () => {
  const limit = 2 ** 23
  for (const operation of operations) {
    const { input } = sample(limit, operation)
    const split = structuredClone(input)
    const [a, b] = split.contours.map(c => c.vertices)
    const [u, v] = ring([[4, t], [t, 4]]).vertices
    a.splice(3, 0, v)
    a.splice(2, 0, u)
    b.push(v)
    b.splice(1, 0, u)
    const { contours } = await computePlanarContours(split)
    checkCertificate(input, contours)
    // Only the outer levels move. Every edge is axis-aligned and their
    // coordinate order -limit < t < 4 < limit/2 is unchanged on both axes.
    for (const m of spans) {
      const restored = structuredClone(contours)
      const restore = x => x === -limit ? -m : x === limit / 2 ? m / 2 : x
      for (const row of restored) for (const vertex of row.vertices) vertex.point = vertex.point.map(restore)
      const original = sample(m, operation)
      checkCertificate(original.input, restored)
      checkWorld({ origin: [0, 0, 0], localContours: restored }, original.expected, operation)
    }
  }
})

async function checkRoundTrip({ input, expected }) {
  const original = structuredClone(input)
  checkCertificate(input, expected.length ? [ring(expected)] : [])
  checkFrame(await computePlanarContourFrame(input), expected, 'compute')
  for (const format of formats) {
    const file = await exportPlanarContourFrame(input, format, units)
    assert.equal(file.status, 'verified_checked', file.reason ?? format)
    checkFrame(file.frame, expected, `${format} export`)
    checkWorld(await readPlanarContourFrame(file.data, format, units), expected, `${format} read`)
    const proof = await verifyPlanarContourFrameFile(input, file.data, format, units)
    checkFrame(proof, expected, `${format} verify`)
  }
  assert.deepEqual(input, original)
}

for (const m of spans) for (const operation of operations) {
  for (const sx of [1, -1]) for (const sy of [1, -1]) for (const swap of [false, true]) {
    test(`two-axis ${operation} at M=${m}, signs (${sx},${sy}), swap=${swap}`, async () => {
      await checkRoundTrip(sample(m, operation, { sx, sy, swap }))
    })
  }
}

for (const m of spans) {
  // The smallest square has side 2^-1074. Its area underflows in binary64.
  for (const s of [tolerance * 2 ** -45, 2 ** -69, 2 * t]) {
    test(`two-axis intersection retains the square [t,s]² at M=${m}, s=${s}`, async () => {
      await checkRoundTrip(sample(m, 'intersection', { s }))
    })
  }
  test(`two-axis intersection is empty at point contact M=${m}, s=t`, async () => {
    await checkRoundTrip(sample(m, 'intersection', { s: t }))
  })
}

test('JSON replay rejects rounding either subnormal cut coordinate to zero', async () => {
  const { input } = sample(1e9, 'intersection')
  const file = await exportPlanarContourFrame(input, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  for (const axis of [0, 1]) {
    const edited = JSON.parse(file.data)
    const { origin, localContours } = edited
    const cuts = localContours[0].vertices.filter(({ point }) =>
      ticks(origin[axis]) + ticks(point[axis]) === 1n &&
      ticks(origin[1 - axis]) + ticks(point[1 - axis]) === ticks(4))
    assert.equal(cuts.length, 1)
    cuts[0].point[axis] = -origin[axis]
    const data = JSON.stringify(edited)
    await readPlanarContourFrame(data, 'JSON', units)
    const proof = await verifyPlanarContourFrameFile(input, data, 'JSON', units)
    assert.deepEqual(proof, { status: 'refused', reason: 'frame-mismatch' })
  }
})

for (const length of ['equal to', 'one tick below']) {
  test(`two-axis fitting rejects an original edge ${length} the tolerance threshold`, async () => {
    const { input } = sample(1e9, 'intersection')
    const [a, b] = input.contours
    if (length === 'equal to') {
      a.vertices.splice(3, 0, ...ring([[0, 4], [-tolerance, 4]]).vertices)
    } else {
      b.vertices.splice(1, 0, ...ring([[tolerance, t]]).vertices)
    }
    const refused = { status: 'refused', reason: 'source-edge' }
    assert.deepEqual(await computePlanarContourFrame(input), refused)
    for (const format of formats) {
      const file = await exportPlanarContourFrame(input, format, units)
      assert.deepEqual(file, refused, format)
      assert.equal('data' in file, false, format)
    }
  })
}
