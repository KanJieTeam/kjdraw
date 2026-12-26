import assert from 'node:assert/strict'
import test from 'node:test'
import {
  comparePlanarContourReadback,
  computePlanarContourApproximation,
  computePlanarContourFrame,
  computePlanarContours,
  createKJDrawSDK,
  verifyPlanarContourApproximation,
  verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const origin = 500_000_000
const ulp = 2 ** -24
const boundary = { budget: 'boundary' }

function intersection(a, b) {
  const contours = [a, b].map(rows => ({
    closed: true,
    vertices: rows.map(([x, y]) => ({ point: [origin + x, y, 0], bulge: 0 })),
  }))
  return { operation: 'intersection', tolerance: 1e-7, contours }
}

// At y = 0 both inner tips round to the same even x. All four sloped
// edge cuts cost half an ulp each, whichever neighbor is chosen.
const gap = ulp / 2
const crossRing = intersection(
  [[-5, -2], [5, -2], [5, 4 - gap], [4, 4 - gap], [0, -gap], [-4, 4 - gap], [-5, 4 - gap]],
  [[-6, 0], [6, 0], [6, 3], [-6, 3]],
)

// Nearest rounding leaves eight distinct vertices but flips a turn and
// makes nonadjacent edges meet near (origin, 0).
const d = 3 * ulp / 8
const selfIntersection = intersection(
  [[-5, -6], [5, -6], [5, 4 - d], [4, 4 - d], [0, -d], [-2, -4], [2, 4], [-5, 4]],
  [[-6, -9], [-2, -8 - 4 * d], [2, 8 - 4 * d], [-6, 9]],
)

async function roundTrip(contours, format) {
  if (format === 'JSON') return JSON.parse(JSON.stringify(contours))
  const sdk = createKJDrawSDK()
  const doc = sdk.createDocument({ units: 'millimeter' })
  await doc.transact('Write rounded contours', tx => {
    for (const { closed, vertices } of contours) {
      tx.createEntity('LWPOLYLINE', { closed, vertices: structuredClone(vertices) })
    }
  })
  const data = await sdk.writeDocument(doc, format === 'DXF' ? { format, version: '2018' } : { format })
  const reopened = await sdk.readDocument(data, { format })
  assert.equal(reopened.header.units, 'millimeter')
  return reopened.listEntities().map(({ type, payload }) => {
    assert.equal(type, 'LWPOLYLINE')
    return { closed: payload.closed, vertices: payload.vertices }
  })
}

function checkPositiveBound({ n, d }) {
  assert.match(n, /^[1-9]\d*$/)
  assert.match(d, /^[1-9]\d*$/)
}

const cases = [
  ['cross-ring collision', crossRing, [4, 4], /merged distinct vertices/],
  ['self-intersection', selfIntersection, [8], /changed a straight boundary turn/],
]

for (const [name, request, sizes, failure] of cases) {
  test(`${name} keeps strict writeback and cumulative limits in force`, async () => {
    await assert.rejects(computePlanarContours(request), failure)
    const refused = await computePlanarContourApproximation(request)
    assert.equal(refused.status, 'refused')
    assert.ok(refused.reason)

    const relaxed = { ...request, tolerance: 2e-7 }
    const result = await computePlanarContourApproximation(relaxed)
    assert.equal(result.status, 'verified_checked', result.reason)
    const rings = await roundTrip(result.contours, 'JSON')
    assert.equal((await verifyPlanarContourApproximation(relaxed, rings)).status, 'verified_checked')
    assert.equal((await verifyPlanarContourApproximation(request, rings)).status, 'refused')
  })

  for (const format of ['JSON', 'KJD', 'DXF']) {
    test(`${name} survives three ${format} round trips under the boundary budget`, async () => {
      const result = await computePlanarContourApproximation(request, boundary)
      assert.equal(result.status, 'verified_checked', result.reason)
      assert.deepEqual(result.contours.map(ring => ring.vertices.length), sizes)
      const bounds = ['maxDistanceUpper', 'cumulativeDistanceUpper', 'symmetricDifferenceUpper']
      for (const key of bounds) checkPositiveBound(result[key])
      const max = result.maxDistanceUpper
      const sum = result.cumulativeDistanceUpper
      assert.ok(BigInt(max.n) * 10_000_000n <= BigInt(max.d))
      assert.ok(BigInt(sum.n) * 10_000_000n > BigInt(sum.d))

      let rings = result.contours
      for (let pass = 1; pass <= 3; pass++) {
        rings = await roundTrip(rings, format)
        const readback = comparePlanarContourReadback(result.contours, rings)
        assert.equal(readback.status, 'verified_checked', `pass ${pass}`)
        const verified = await verifyPlanarContourApproximation(request, rings, boundary)
        assert.equal(verified.status, 'verified_checked', verified.reason)
        for (const key of bounds) assert.deepEqual(verified[key], result[key], key)
      }

      // Restore the unsafe nearest x at the cut, keeping the vertex count and bulges.
      const changed = structuredClone(rings)
      for (const { point } of changed.flatMap(ring => ring.vertices)) {
        if (point[1] === 0 && Math.abs(point[0] - origin) <= ulp) point[0] = origin
      }
      assert.notDeepEqual(changed, rings)
      const rejected = await verifyPlanarContourApproximation(request, changed, boundary)
      assert.equal(rejected.status, 'refused')
      assert.ok(rejected.reason)
    })
  }
}

test('the boundary limit includes equality while the report retains all four displacements', async () => {
  const request = { ...crossRing, tolerance: gap }
  const result = await computePlanarContourApproximation(request, boundary)
  assert.equal(result.status, 'verified_checked', result.reason)
  assert.deepEqual(result.maxDistanceUpper, { n: '1', d: '33554432' })
  assert.deepEqual(result.cumulativeDistanceUpper, { n: '1', d: '8388608' })
  const tooTight = { ...request, tolerance: gap / 2 }
  assert.equal((await computePlanarContourApproximation(tooTight, boundary)).status, 'refused')
})

test('all admissible world candidates survive mixed JSON, KJD and DXF replay without accumulating drift', async () => {
  let checked = 0
  for (const { request } of roundingCases()) for (const options of [undefined, boundary]) {
    const original = await computePlanarContourApproximation(request, options)
    if (original.status === 'refused') {
      assert.equal(options, undefined)
      continue
    }
    let contours = original.contours
    for (const format of ['JSON', 'KJD', 'DXF', 'KJD', 'DXF', 'JSON']) {
      contours = await roundTrip(contours, format)
      assert.deepEqual(await verifyPlanarContourApproximation(request, contours, options), original)
    }
    ++checked
  }
  assert.equal(checked, 28)
})

test('equivalent intersection inputs replay the same world choices and exact frames', async () => {
  for (const { label, request } of roundingCases()) {
    const cumulative = await computePlanarContourApproximation(request)
    const world = await computePlanarContourApproximation(request, boundary)
    const frame = await computePlanarContourFrame(request)
    for (let mask = 0; mask < 8; ++mask) {
      const changed = structuredClone(request)
      if (mask & 1) changed.contours.reverse()
      for (const [i, { vertices }] of changed.contours.entries()) {
        if (mask & (2 << i)) vertices.reverse()
        vertices.push(...vertices.splice(0, (mask + i + 1) % vertices.length))
      }
      const context = label + ' input variant ' + mask
      const replay = await verifyPlanarContourApproximation(changed, world.contours, boundary)
      assert.equal(replay.status, 'verified_checked', context)
      for (const field of ['maxDistanceUpper', 'cumulativeDistanceUpper', 'symmetricDifferenceUpper'])
        assert.deepEqual(replay[field], world[field], context)
      const strictSum = await verifyPlanarContourApproximation(changed, world.contours)
      assert.equal(strictSum.status, cumulative.status, context)
      assert.equal(strictSum.reason, cumulative.reason, context)
      assert.equal((await verifyPlanarContourFrame(changed, frame)).status, 'verified_checked', context)
    }
  }
})
