import assert from 'node:assert/strict'
import test from 'node:test'
import {
  KJValidationError, exportPlanarContourApproximation, verifyPlanarContourApproximationFile,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const { request } = roundingCases()[0]
const units = 'meter'
const localSchema = 'kjdraw.planar-local-contours.v1'
const worldSchema = 'kjdraw.planar-world-contours.v1'
const read = data => readPlanarContourFrame(data, 'JSON', units)

test('JSON frame and world files have distinct schemas and readers', async () => {
  const world = await exportPlanarContourApproximation(request, 'JSON', units)
  const file = await exportPlanarContourFrame(request, 'JSON', units)
  assert.equal(world.status, 'verified_checked', world.reason)
  assert.equal(file.status, 'verified_checked', file.reason)
  assert.equal(file.format, 'JSON')
  assert.equal(file.units, units)
  assert.equal(typeof file.data, 'string')
  const local = JSON.parse(file.data)
  const flat = JSON.parse(world.data)
  assert.equal(flat.schema, worldSchema)
  assert.deepEqual(local, {
    schema: localSchema, units, origin: file.frame.origin, localContours: file.frame.localContours,
  })
  const decoded = await read(file.data)
  assert.deepEqual(decoded, { origin: local.origin, localContours: local.localContours })
  assert.deepEqual(await verifyPlanarContourFrame(request, decoded), file.frame)
  const verifyWorld = data => verifyPlanarContourApproximationFile(request, data, 'JSON', units)
  assert.deepEqual(await verifyWorld(world.data), world.geometry)
  await assert.rejects(read(world.data), KJValidationError)
  await assert.rejects(verifyWorld(file.data), KJValidationError)
  await assert.rejects(read(JSON.stringify({ ...local, schema: worldSchema })), KJValidationError)
  await assert.rejects(verifyWorld(JSON.stringify({ ...flat, schema: localSchema })), KJValidationError)
})

test('JSON frame reader rejects duplicate fields even when JSON.parse hides them', async t => {
  const file = await exportPlanarContourFrame(request, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  const original = JSON.parse(file.data)
  const text = JSON.stringify(original)
  for (const [field, duplicate] of [
    ['origin', '"origin":[0,0,0],'],
    ['units', '"\\u0075nits":"inch",'],
    ['closed', '"closed":false,'],
    ['point', '"\\u0070oint":[1,2,3],'],
  ]) await t.test(field, async () => {
    const changed = text.replace('"' + field + '":', duplicate + '$&')
    assert.notEqual(changed, text)
    assert.deepEqual(JSON.parse(changed), original)
    await assert.rejects(read(changed), KJValidationError)
  })
})

test('JSON frame reader rejects invalid units, proof fields and nonplanar data', async t => {
  const file = await exportPlanarContourFrame(request, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  await assert.rejects(readPlanarContourFrame(file.data, 'JSON', 'millimeter'), KJValidationError)
  await assert.rejects(readPlanarContourFrame(file.data, 'JSON', ''), KJValidationError)
  for (const [name, change] of [
    ['missing units', f => { delete f.units }],
    ['changed units', f => { f.units = 'inch' }],
    ['forged status', f => { f.status = 'verified_checked' }],
    ['forged distance bound', f => { f.cumulativeDistanceUpper = 0 }],
    ['embedded proof', f => { f.frame = file.frame }],
    ['tilted normal', f => { f.localContours[0].normal = [0, 1, 0] }],
    ['origin Z', f => { f.origin[2] = 1 }],
    ['vertex Z', f => { f.localContours[1].vertices[0].point[2] = 1 }],
    ['nonboolean hole flag', f => { f.localContours[0].hole = 1 }],
  ]) await t.test(name, async () => {
    const changed = JSON.parse(file.data)
    change(changed)
    await assert.rejects(read(JSON.stringify(changed)), KJValidationError)
  })
})

test('JSON frame replay checks the separate translation and oriented local rings', async t => {
  const file = await exportPlanarContourFrame(request, 'JSON', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  assert.deepEqual(file.frame.origin, [500000000, 0, 0])
  assert.equal(file.frame.localContours.length, 2)
  for (const [name, change] of [
    ['origin shifted by one ULP', f => { f.origin[0] += 2 ** -24 }],
    ['flattened world coordinates with zero origin', f => {
      const [x, y] = f.origin
      const vertices = f.localContours.flatMap(ring => ring.vertices)
      for (const { point } of vertices) {
        point[0] += x
        point[1] += y
      }
      // The two distinct inner tips round to the same world point.
      assert.equal(vertices.filter(({ point }) => point[0] === x && point[1] === y).length, 2)
      f.origin = [0, 0, 0]
    }],
    ['conflicting hole flag', f => { f.localContours[0].hole = true }],
    ['reversed winding', f => { f.localContours[1].vertices.reverse() }],
  ]) await t.test(name, async () => {
    const changed = JSON.parse(file.data)
    change(changed)
    const decoded = await read(JSON.stringify(changed))
    assert.deepEqual(await verifyPlanarContourFrame(request, decoded), {
      status: 'refused', reason: 'frame-mismatch',
    })
  })
  await t.test('ring permutation and cyclic start shifts preserve the frame', async () => {
    const changed = JSON.parse(file.data)
    changed.localContours.reverse()
    for (const { vertices } of changed.localContours) vertices.push(vertices.shift())
    const decoded = await read(JSON.stringify(changed))
    assert.deepEqual(await verifyPlanarContourFrame(request, decoded), file.frame)
  })
})

test('JSON frame export releases no data for a non-dyadic intersection', async () => {
  const contours = [
    [[0, 0], [5, 0], [5, 5], [0, 5]],
    [[1, -1], [2, 2], [1, 3]],
  ].map(points => ({ closed: true, vertices: points.map(([x, y]) => ({ point: [x, y, 0] })) }))
  const file = await exportPlanarContourFrame({ operation: 'intersection', contours }, 'JSON', units)
  assert.deepEqual(file, { status: 'refused', reason: 'inexact-frame' })
})
