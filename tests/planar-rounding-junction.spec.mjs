import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, computePlanarContourFrame,
  createKJDrawSDK, exportPlanarContourApproximation, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourApproximation, verifyPlanarContourApproximationFile,
  verifyPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const units = 'meter'
const formats = ['JSON', 'KJD', 'DXF']
const ticks = x => BigInt(x * 2 ** 24)
const junction = ([x, y]) => x === ticks(2) && y === ticks(2)

function sample(swap, axes, extra) {
  const a = [[0, 0], [4, 0], [4, 2], [0, 2]]
  if (extra) a.splice(3, 0, [2 + 2 ** -24, 2])
  const b = [[2, 2], [3, 3], [1, 3]]
  const contours = (swap ? [b, a] : [a, b]).map(points => ({
    closed: true,
    vertices: points.map(([x, y]) => ({ point: axes ? [y, x, 0] : [x, y, 0], bulge: 0 })),
  }))
  return { operation: 'union', tolerance: 1e-7, contours }
}

// Start both directed cycles at the shared node, with the triangle first.
function cycles(rows) {
  assert.equal(rows.length, 2)
  return rows.map(points => {
    assert.equal(points.filter(junction).length, 1)
    const start = points.findIndex(junction)
    return points.slice(start).concat(points.slice(0, start))
  }).sort((a, b) => a.length - b.length)
}

async function exactCycles(request, extra) {
  const graph = await computeAlgebraicBoolean(request)
  assert.deepEqual(graph.holes, [false, false])
  assert.equal(graph.points.length, extra ? 8 : 7)
  const points = graph.points.map(p => [p.x, p.y].map(value => {
    const numerator = BigInt(value) << BigInt(graph.exponent + 24)
    assert.equal(numerator % BigInt(p.w), 0n)
    return numerator / BigInt(p.w)
  }))
  const ids = graph.loops.map(loop => loop.map(edge => graph.edges[edge].from))
  const shared = ids[0].filter(id => ids[1].includes(id))
  assert.equal(shared.length, 1)
  assert.ok(junction(points[shared[0]]))
  const expected = cycles(ids.map(loop => loop.map(id => points[id])))
  assert.deepEqual(expected.map(r => r.length), [3, extra ? 6 : 5])
  return expected
}

function checkRings(rings, expected, origin = [0, 0]) {
  const actual = rings.map(ring => {
    assert.equal(ring.closed, true)
    if ('hole' in ring) assert.equal(ring.hole, false)
    return ring.vertices.map(({ point: [x, y], bulge }) => {
      assert.equal(bulge, 0)
      return [ticks(x) + ticks(origin[0]), ticks(y) + ticks(origin[1])]
    })
  })
  assert.deepEqual(cycles(actual), expected)
}

// Move only the triangle tip away from the rectangle by less than the tolerance.
function separateTip(rings, axes, origin = [0, 0]) {
  const triangle = rings.find(ring => ring.vertices.length === 3)
  const tip = triangle.vertices.find(({ point: [x, y] }) =>
    junction([ticks(x) + ticks(origin[0]), ticks(y) + ticks(origin[1])]))
  tip.point[axes ? 0 : 1] += 2 ** -25
}

async function readWorld(data, format) {
  if (format === 'JSON') return JSON.parse(data).contours
  const doc = await createKJDrawSDK().readDocument(data, { format })
  assert.equal(doc.header.units, units)
  return doc.listEntities().map(({ type, payload }) => {
    assert.equal(type, 'LWPOLYLINE')
    return { closed: payload.closed, vertices: payload.vertices }
  })
}

for (const [label, swap, axes, extra] of [
  ['edge contact', false, false, false],
  ['swapped operands', true, false, false],
  ['swapped axes', false, true, false],
  ['swapped operands and axes', true, true, false],
  ['nearby collinear vertex', false, false, true],
]) {
  test(`both world rings and files retain the shared graph node (${label})`, async () => {
    const request = sample(swap, axes, extra)
    const expected = await exactCycles(request, extra)
    const result = await computePlanarContourApproximation(request)
    assert.equal(result.status, 'verified_checked', result.reason)
    checkRings(result.contours, expected)
    for (const format of formats) {
      const file = await exportPlanarContourApproximation(request, format, units)
      assert.equal(file.status, 'verified_checked', file.reason)
      const rings = await readWorld(file.data, format)
      checkRings(rings, expected)
      const proof = await verifyPlanarContourApproximationFile(request, file.data, format, units)
      assert.equal(proof.status, 'verified_checked', proof.reason)
      checkRings(proof.contours, expected)
      const changed = structuredClone(rings)
      separateTip(changed, axes)
      assert.equal((await verifyPlanarContourApproximation(request, changed)).status, 'refused')
      if (format === 'JSON') {
        const data = JSON.stringify({ ...JSON.parse(file.data), contours: changed })
        const rejected = await verifyPlanarContourApproximationFile(request, data, format, units)
        assert.equal(rejected.status, 'refused')
      }
    }
  })

  test(`both local rings and files retain the shared graph node (${label})`, async () => {
    const request = sample(swap, axes, extra)
    const expected = await exactCycles(request, extra)
    const frame = await computePlanarContourFrame(request)
    assert.equal(frame.status, 'verified_checked', frame.reason)
    checkRings(frame.localContours, expected, frame.origin)
    for (const format of formats) {
      const file = await exportPlanarContourFrame(request, format, units)
      assert.equal(file.status, 'verified_checked', file.reason)
      const decoded = await readPlanarContourFrame(file.data, format, units)
      checkRings(decoded.localContours, expected, decoded.origin)
      const proof = await verifyPlanarContourFrameFile(request, file.data, format, units)
      assert.equal(proof.status, 'verified_checked', proof.reason)
      checkRings(proof.localContours, expected, proof.origin)
      const changed = structuredClone(decoded)
      separateTip(changed.localContours, axes, changed.origin)
      assert.equal((await verifyPlanarContourFrame(request, changed)).status, 'refused')
      if (format === 'JSON') {
        const data = JSON.stringify({ ...JSON.parse(file.data), localContours: changed.localContours })
        const rejected = await verifyPlanarContourFrameFile(request, data, format, units)
        assert.equal(rejected.status, 'refused')
      }
    }
  })
}

test('KJD and DXF reject a deleted or shifted rectangle junction with the triangle intact', async () => {
  const request = sample(false, false, false)
  const expected = await exactCycles(request, false)
  const sdk = createKJDrawSDK()
  const polylines = doc => doc.listEntities({ type: 'LWPOLYLINE' })
    .toSorted((a, b) => a.payload.vertices.length - b.payload.vertices.length)

  for (const format of ['KJD', 'DXF']) {
    const options = format === 'DXF' ? { format, version: '2018' } : { format }
    for (const [save, verify, reason] of [
      [exportPlanarContourApproximation, verifyPlanarContourApproximationFile, 'readback-mismatch'],
      [exportPlanarContourFrame, verifyPlanarContourFrameFile, 'frame-mismatch'],
    ]) {
      const file = await save(request, format, units)
      assert.equal(file.status, 'verified_checked', file.reason)
      const origin = file.frame?.origin ?? [0, 0]
      const clean = await sdk.writeDocument(await sdk.readDocument(file.data, { format }), options)
      assert.equal((await verify(request, clean, format, units)).status, 'verified_checked')

      for (const edit of ['delete', 'shift']) {
        const doc = await sdk.readDocument(clean, { format })
        const [triangle, rectangle] = polylines(doc)
        checkRings([triangle.payload, rectangle.payload], expected, origin)
        const untouched = structuredClone(triangle.payload.vertices)
        const vertices = structuredClone(rectangle.payload.vertices)
        const index = vertices.findIndex(({ point: [x, y] }) =>
          junction([ticks(x) + ticks(origin[0]), ticks(y) + ticks(origin[1])]))
        assert.notEqual(index, -1)
        if (edit === 'delete') vertices.splice(index, 1)
        else vertices[index].point[0] += 2 ** -25
        await doc.transact(`${edit} rectangle junction`, tx =>
          tx.updateObject(rectangle.id, { payload: { vertices } }))

        const data = await sdk.writeDocument(doc, options)
        const reopened = polylines(await sdk.readDocument(data, { format }))
        assert.equal(reopened.length, 2)
        assert.deepEqual(reopened[0].payload.vertices, untouched)
        assert.deepEqual(reopened[1].payload.vertices, vertices)
        const result = await verify(request, data, format, units)
        assert.deepEqual(result, { status: 'refused', reason }, `${format} ${edit} ${reason}`)
      }
    }
  }
})

for (const [operation, n] of [['union', 51], ['union', 60], ['union', 100], ['difference', 51]]) {
  const hole = operation === 'difference'
  const tip = [hole ? 4 - 2 ** -n : 2 ** -n, 2]
  const triangle = hole ? [tip, [3, 1], [1, 1]] : [tip, [1, 3], [-1, 3]]
  const scale = x => BigInt(x * 2 ** 100)
  const gap = 1n << BigInt(100 - n)
  const contact = [hole ? scale(4) - gap : gap, scale(2)]
  const expected = [triangle, [tip, [0, 2], [0, 0], [4, 0], [4, 2]]]
    .map(row => row.map(([x, y]) => [scale(x), scale(y)]))

  function checkCorner({ origin = [0, 0], localContours, contours }, context) {
    const rings = (localContours ?? contours).toSorted((a, b) => a.vertices.length - b.vertices.length)
    assert.equal(rings.length, 2, context)
    const actual = rings.map((ring, i) => {
      assert.equal(ring.closed, true, context)
      if ('hole' in ring) assert.equal(ring.hole, hole && i === 0, context)
      const points = ring.vertices.map(({ point: [x, y], bulge }) => {
        assert.equal(bulge, 0, context)
        return [scale(origin[0]) + scale(x), scale(origin[1]) + scale(y)]
      })
      const start = points.findIndex(([x, y]) => x === contact[0] && y === contact[1])
      assert.notEqual(start, -1, context)
      return points.slice(start).concat(points.slice(0, start))
    })
    // Exact directed cycles keep both ends of the tiny edge and exclude all helper vertices.
    assert.deepEqual(actual, expected, context)
  }

  for (const [mode, save, verify] of [
    ['world', exportPlanarContourApproximation, verifyPlanarContourApproximationFile],
    ['frame', exportPlanarContourFrame, verifyPlanarContourFrameFile],
  ]) {
    test(`${mode} files keep the ${operation} junction 2^-${n} from the corner`, async () => {
      const request = sample(false, false, false)
      request.operation = operation
      request.contours[1].vertices = triangle.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 }))
      for (const format of formats) {
        const file = await save(request, format, units)
        assert.equal(file.status, 'verified_checked', file.reason ?? format)
        const decoded = mode === 'frame'
          ? await readPlanarContourFrame(file.data, format, units)
          : { contours: await readWorld(file.data, format) }
        checkCorner(decoded, `${format} readback`)
        const proof = await verify(request, file.data, format, units)
        assert.equal(proof.status, 'verified_checked', proof.reason ?? format)
        checkCorner(proof, `${format} proof`)
      }
    })
  }
}
