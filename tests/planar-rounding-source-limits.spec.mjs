import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, computePlanarContours,
  exportPlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

const tolerance = 1e-7
const tip = [2 ** -50, 2]
const box = (...cuts) => [[0, 0], [4, 0], [4, 2], ...cuts, [0, 2]]
const ring = rows => ({
  closed: true,
  vertices: rows.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})
const request = (operation, a, b) => ({ operation, tolerance, contours: [ring(a), ring(b)] })

async function refused(input, reason) {
  const expected = { status: 'refused', reason }
  assert.deepEqual(await computePlanarContourFrame(input), expected)
  for (const format of ['JSON', 'KJD', 'DXF']) {
    const file = await exportPlanarContourFrame(input, format, 'meter')
    assert.deepEqual(file, expected, format)
    assert.equal('data' in file, false)
  }
}

test('a probe divider cannot excuse a short edge in the original contour', async () => {
  const short = [2 ** -25, 2]
  const divider = [2 ** -15 + 2 ** -67, 2]
  const difference = (...cuts) => request('difference', box(...cuts), [tip, [3, 1], [1, 1]])
  const original = difference(short)
  for (const input of [original, difference(divider, short)]) {
    await assert.rejects(computePlanarContours(input), /tolerance-sized segment/)
    await refused(input, 'source-edge')
  }
  // Set equivalence alone would allow deleting the short source edge.
  const altered = await computePlanarContours(difference(divider))
  assert.equal(certifyPlanarBoolean(original, altered.contours).status, 'verified_exact')
})

test('distinguish a true tolerance-sized segment from a norm rounded down to tolerance', async () => {
  const withEndpoint = point => request('union',[[0,0],point,...box().slice(1)],[[2,2],[3,3],[1,3]])
  await refused(withEndpoint([tolerance,0]),'source-edge')
  const ticks = x => BigInt(x*2**80)
  for (const [x,y] of [[tolerance,2**-52],[6e-8,8e-8]]) {
    assert.ok(ticks(x)**2n+ticks(y)**2n > ticks(tolerance)**2n)
    assert.equal(Math.hypot(x,y),tolerance)
    const input = withEndpoint([x,y])
    const frame = await computePlanarContourFrame(input)
    assert.equal(frame.status,'verified_checked',frame.reason)
    assert.equal(frame.cumulativeDistanceUpper,0)
    assert.equal(frame.tolerance,tolerance)
    assert.ok(frame.localContours.some(r => r.vertices.some(({point:[u,v]}) =>
      ticks(u)+ticks(frame.origin[0]) === ticks(x) && ticks(v)+ticks(frame.origin[1]) === ticks(y))))
  }
})

test('a borderline edge cannot promote a short edge or a small area in the other operand', async () => {
  const t = tolerance
  const first = [[0,0],[t,2**-52],...box().slice(1)]
  const other = [
    ['source-edge',[[0,4],[.75*t,4],[1,5],[-1,5]]],
    ['source-area',[[0,0],[-t,-t],[0,-2*t]]], // determinant = 2 t²
  ]
  for (const [reason,second] of other) {
    const input = request('union',first,second)
    // The scaled native solve and an unscaled set certificate both pass.
    // Only a check of the original source rejects these two inputs.
    const twice = rows => rows.map(([x,y]) => [2*x,2*y])
    const scaled = await computePlanarContours(request('union',twice(first),twice(second)))
    const restored = scaled.contours.map(r => ({
      ...r,area:r.area/4,vertices:r.vertices.map(({point:[x,y]}) => ({point:[x/2,y/2,0],bulge:0})),
    }))
    assert.equal(certifyPlanarBoolean(input,restored).status,'verified_exact')
    assert.equal(linearFrameTrials(input.contours,restored,t,false).next().done,true)
    await refused(input,reason)
    await refused(request('union',second,first),reason)
  }
  const larger = [[0,0],[-t,-t],[0,-(2*t+2**-75)]]
  const valid = await computePlanarContourFrame(request('union',first,larger))
  assert.equal(valid.status,'verified_checked',valid.reason)
  assert.equal(valid.cumulativeDistanceUpper,0)
})

test('the borderline retry uses the original tolerance and refuses a noninvertible native coordinate', async () => {
  const p = [tolerance,Number.MIN_VALUE]
  const first = [[0,0],p,...box().slice(1)]
  const second = [[2,2],[3,3],[1,3]]
  const input = request('union',first,second)
  const output = [ring([...first.slice(0,4),[2,2],first[4]]),ring(second)]
  const [direct,retry] = linearFrameTrials(input.contours,output,tolerance,false)
  assert.deepEqual(direct.contours,input.contours)
  assert.equal(retry.tolerance,tolerance)
  assert.deepEqual(retry.contours[0].vertices[1].point,[2*tolerance,2*Number.MIN_VALUE,0])
  const raw = await computePlanarContours({...input,contours:retry.contours})
  const recovered = retry.undo(raw.contours)
  assert.equal(certifyPlanarBoolean(input,recovered).status,'verified_exact')
  const changed = structuredClone(raw.contours)
  const point = changed.flatMap(r => r.vertices).find(v => v.point[1] === 2*Number.MIN_VALUE).point
  point[1] = Number.MIN_VALUE
  assert.equal(retry.undo(changed),undefined)
  const frame = await computePlanarContourFrame(input)
  assert.equal(frame.status,'verified_checked',frame.reason)
  assert.ok(frame.localContours.some(r => r.vertices.some(v => v.point[1] === Number.MIN_VALUE)))
})

test('a collinear insertion changes native area acceptance but preserves the exact source area', async () => {
  const v = 2 ** -49
  const point = x => [x + v, x + 3 * v]
  const square = [[0, 0], [20, 0], [20, 20], [0, 20]]
  const triangle = [[v, v], point(10.0625), point(12.125)]
  const divided = [triangle[0], triangle[1], point(10.578125), triangle[2]]
  const original = request('union', square, triangle)
  const trial = request('union', square, divided)
  for (const rows of [triangle, divided]) {
    const points = rows.map(p => p.map(x => BigInt(x / v)))
    const twiceArea = points.reduce((sum, [x, y], i) => {
      const [a, b] = points[(i + 1) % points.length]
      return sum + x * b - y * a
    }, 0n)
    assert.equal(twiceArea, -(33n << 46n))
    assert.ok(33 * 2 ** -53 < tolerance ** 2)
  }
  await assert.rejects(computePlanarContours(original), /degenerate or has no area/)
  const native = await computePlanarContours(trial)
  assert.equal(certifyPlanarBoolean(original, native.contours).status, 'verified_exact')
  await refused(original, 'source-area')
  await refused(trial, 'source-area')
})

test('a shared edge near a corner leaves one exact difference ring without probe vertices', async () => {
  const input = request('difference', box(), [tip, [3, 1], [1, 2]])
  const frame = await computePlanarContourFrame(input)
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  assert.equal(frame.localContours.length, 1)
  const [outer] = frame.localContours
  assert.equal(outer.closed, true)
  assert.equal(outer.hole, false)
  // The sub-tolerance edge from the tip to the corner exists only in the result.
  const ticks = x => BigInt(x * 2 ** 54)
  const expected = box([1, 2], [3, 1], tip).map(p => p.map(ticks))
  const actual = outer.vertices.map(({ point, bulge }) => {
    assert.equal(bulge, 0)
    assert.equal(point[2], 0)
    return [0, 1].map(i => ticks(frame.origin[i]) + ticks(point[i]))
  })
  const start = actual.findIndex(([x, y]) => x === 0n && y === 0n)
  assert.notEqual(start, -1)
  assert.deepEqual(actual.slice(start).concat(actual.slice(0, start)), expected)
  assert.deepEqual(await verifyPlanarContourFrame(input, frame), frame)
})
