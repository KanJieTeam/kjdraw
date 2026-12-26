import assert from 'node:assert/strict'
import test from 'node:test'
import {
  comparePlanarContourReadback,
  computePlanarContourApproximation,
  createKJDrawSDK,
  exportPlanarContourApproximation,
  verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const formats = ['JSON', 'KJD', 'DXF']
const units = 'millimeter'
const boundary = { budget: 'boundary' }
const bounds = ['maxDistanceUpper', 'cumulativeDistanceUpper', 'symmetricDifferenceUpper']

function checkProof(actual, expected, context) {
  assert.equal(actual.status, 'verified_checked', context)
  assert.ok(actual.checksPassed.includes('file-readback'), context)
  assert.equal(actual.omitted.includes('file-readback'), false, context)
  for (const key of ['budget', 'tolerance', 'contours', ...bounds]) {
    assert.deepEqual(actual[key], expected[key], `${context} ${key}`)
  }
}

// Decode the raw string separately so a matching pair of reports alone cannot hide drift.
async function checkData(data, format, contours) {
  assert.equal(typeof data, 'string')
  if (format === 'JSON') {
    const file = JSON.parse(data)
    assert.deepEqual(file, { schema: 'kjdraw.planar-world-contours.v1', units, contours })
    return file.contours
  }
  const doc = await createKJDrawSDK().readDocument(data, { format })
  assert.equal(doc.header.units, units)
  const reopened = doc.listEntities().map(({ type, payload }) => {
    assert.equal(type, 'LWPOLYLINE')
    return { closed: payload.closed, vertices: payload.vertices }
  })
  assert.equal(comparePlanarContourReadback(contours, reopened).status, 'verified_checked', format)
  return reopened
}

async function roundTrip(request, format, expected, options) {
  const file = await exportPlanarContourApproximation(request, format, units, options)
  const context = `${format} ${expected.budget}`
  assert.equal(file.status, 'verified_checked', file.reason ?? context)
  assert.equal(file.format, format)
  assert.equal(file.units, units)
  checkProof(file.geometry, expected, `${context} export`)
  const reopened = await checkData(file.data, format, expected.contours)
  const replay = await verifyPlanarContourApproximationFile(request, file.data, format, units, options)
  checkProof(replay, expected, `${context} replay`)
  if (format === 'JSON') {
    let text = file.data
    for (let pass = 0; pass < 3; ++pass) {
      const doc = JSON.parse(text)
      doc.contours.reverse()
      for (const ring of doc.contours) ring.vertices.push(ring.vertices.shift())
      text = JSON.stringify(doc, null, pass)
      const proof = await verifyPlanarContourApproximationFile(request, text, format, units, options)
      assert.deepEqual(proof, file.geometry, `${context} rotated JSON pass ${pass+1}`)
    }
  }
  return { data: file.data, reopened, replay }
}

test('28 admissible candidates retain their world contours and exact bounds in JSON, KJD and DXF', async t => {
  const cases = roundingCases()
  assert.equal(cases.length, 18)
  const kjdFiles = []
  let refused = 0
  let checked = 0
  for (const { label, request } of cases) await t.test(label, async () => {
    // Compare the default file budget with an explicitly cumulative in-memory computation.
    const strict = await computePlanarContourApproximation(request, { budget: 'cumulative' })
    const relaxed = await computePlanarContourApproximation(request, boundary)
    assert.equal(relaxed.status, 'verified_checked', label)
    // These synthetic costs are dyadic and strictly on either side of 1e-7.
    assert.equal(request.tolerance, 1e-7)
    const { n, d } = relaxed.cumulativeDistanceUpper
    const overBudget = BigInt(n) * 10_000_000n > BigInt(d)
    assert.equal(strict.status, overBudget ? 'refused' : 'verified_checked', label)
    if (overBudget) assert.match(strict.reason, /\S/, label)

    for (const format of formats) {
      const { data } = await roundTrip(request, format, relaxed, boundary)
      if (format === 'KJD') kjdFiles.push({ label, request, data, expected: relaxed })
      if (overBudget) {
        const file = await exportPlanarContourApproximation(request, format, units)
        assert.equal('data' in file, false, format)
        assert.deepEqual(file, strict, `${format} refused export`)
        const replay = await verifyPlanarContourApproximationFile(request, data, format, units)
        assert.deepEqual(replay, strict, `${format} cumulative replay`)
      } else {
        const file = await roundTrip(request, format, strict)
        if (format === 'KJD') kjdFiles.push({ label, request, data: file.data, expected: strict })
      }
    }
    if (overBudget) ++refused
    checked += overBudget ? 1 : 2
  })
  assert.equal(refused, 8)
  assert.equal(checked, 28)

  await t.test('all 28 KJD files retain their proofs through three consecutive SDK read/write cycles', async () => {
    assert.equal(kjdFiles.length, 28)
    const sdk = createKJDrawSDK()
    for (const { label, request, data, expected } of kjdFiles) {
      const options = { budget: expected.budget }
      let current = data
      for (let pass = 1; pass <= 3; ++pass) {
        const doc = await sdk.readDocument(current, { format: 'KJD' })
        current = await sdk.writeDocument(doc, { format: 'KJD' })
        const proof = await verifyPlanarContourApproximationFile(request, current, 'KJD', units, options)
        checkProof(proof, expected, `${label} ${expected.budget} KJD pass ${pass}`)
      }
    }
  })
})

function square(x, y = 0, size = 1) {
  return {
    closed: true,
    vertices: [[x, y], [x + size, y], [x + size, y + size], [x, y + size]]
      .map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
  }
}

test('disjoint squares round-trip as an empty intersection with zero error', async () => {
  const request = { operation: 'intersection', contours: [square(0), square(2)] }
  const empty = await computePlanarContourApproximation(request)
  assert.equal(empty.status, 'verified_checked')
  assert.deepEqual(empty.contours, [])
  for (const key of bounds) assert.deepEqual(empty[key], { n: '0', d: '1' }, key)
  for (const format of formats) await roundTrip(request, format, empty)
})

for (const format of formats) {
  test(`${format} difference matches the outer square and its clockwise hole`, async () => {
    const outer = square(0, 0, 5)
    const inner = square(1, 1, 2)
    const request = { operation: 'difference', contours: [outer, inner] }
    const expected = await computePlanarContourApproximation(request)
    const { reopened, replay } = await roundTrip(request, format, expected)

    // KJD and DXF preserve the hole through winding, independently of ring order.
    const hole = { ...inner, vertices: inner.vertices.toReversed() }
    assert.equal(comparePlanarContourReadback([outer, hole], reopened).status, 'verified_checked')
    assert.equal(replay.contours.length, 2)
    for (const [isHole, ring] of [[false, outer], [true, hole]]) {
      const matches = replay.contours.filter(contour => contour.hole === isHole)
      assert.equal(comparePlanarContourReadback([ring], matches).status, 'verified_checked')
    }
  })

  test(`${format} union keeps the shared corner once in each of two outer rings`, async () => {
    const request = { operation: 'union', contours: [square(0, 0), square(1, 1)] }
    const expected = await computePlanarContourApproximation(request)
    const { reopened, replay } = await roundTrip(request, format, expected)

    assert.equal(comparePlanarContourReadback(request.contours, reopened).status, 'verified_checked')
    assert.deepEqual(replay.contours.map(ring => ring.hole), [false, false])
    for (const { vertices } of [...reopened, ...replay.contours]) {
      const shared = vertices.filter(({ point: [x, y] }) => x === 1 && y === 1)
      assert.deepEqual(shared.map(vertex => vertex.point), [[1, 1, 0]])
    }
  })
}
