import assert from 'node:assert/strict'
import test from 'node:test'
import {
  KJValidationError, computeAlgebraicNetwork, computePlanarContourApproximation,
  computePlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const boundary = { budget: 'boundary' }

async function straightResults(request) {
  return {
    cumulative: await computePlanarContourApproximation(request),
    boundary: await computePlanarContourApproximation(request, boundary),
    frame: await computePlanarContourFrame(request),
  }
}

test('ARC networks and straight contour frames stay independent in one SDK session', async t => {
  const cases = roundingCases()
  assert.equal(cases.length, 18)

  // Take independent snapshots before the first network call, then replay in reverse order.
  const baseline = new Map()
  for (const { label, request } of cases) {
    const result = await straightResults(request)
    assert.equal(result.frame.status, 'verified_checked', label)
    assert.equal(result.boundary.status, 'verified_checked', label)
    baseline.set(label, structuredClone(result))
  }
  const statuses = [...baseline.values()].map(r => r.cumulative.status)
  assert.equal(statuses.filter(s => s === 'verified_checked').length, 10)
  assert.equal(statuses.filter(s => s === 'refused').length, 8)

  const arc = {
    center: [0, 0, 0], radius: 2, clockwise: false,
    startAngle: 0, endAngle: Math.PI, startAngleDegrees: 0, endAngleDegrees: 180,
  }
  const sources = [arc, { start: [0, 0, 0], end: [0, 3, 0], bulge: 0 }]
  const original = structuredClone(sources)
  const firstNetwork = await computeAlgebraicNetwork(sources)
  const graph = structuredClone(firstNetwork)
  assert.equal(graph.schema, 'kjdraw.algebraic-network.v1')
  assert.deepEqual(graph.sources, original)
  assert.deepEqual(graph.angleBounds.map(b => b.source), [0])
  assert.equal(graph.edges.filter(e => e.uses.some(u => u.source === 0)).length, 2)
  assert.deepEqual(sources, original)

  // The same semicircle in a closed contour must also stay out of straight rounding.
  const curved = {
    operation: 'intersection',
    contours: [
      { closed: true, vertices: [{ point: [2, 0, 0], bulge: 1 }, { point: [-2, 0, 0] }] },
      { closed: true, vertices: [[0, -1, 0], [3, -1, 0], [0, 3, 0]].map(point => ({ point })) },
    ],
  }
  for (const run of [
    computePlanarContourFrame,
    computePlanarContourApproximation,
    request => computePlanarContourApproximation(request, boundary),
  ]) {
    await assert.rejects(run(sources), KJValidationError)
    assert.deepEqual(sources, original)
    assert.deepEqual(await run(curved), { status: 'refused', reason: 'straight-boolean-required' })
  }

  for (const { label, request } of cases.toReversed()) await t.test(label, async () => {
    assert.deepEqual(await computeAlgebraicNetwork(sources), graph)
    assert.deepEqual(sources, original)
    const expected = baseline.get(label)
    assert.deepEqual(await straightResults(request), expected)
    assert.deepEqual(await computeAlgebraicNetwork(sources), graph)
    assert.deepEqual(await verifyPlanarContourFrame(request, expected.frame), expected.frame)
    assert.deepEqual(firstNetwork, graph)
    assert.equal(sources[0], arc)
    assert.deepEqual(sources, original)
  })
})
