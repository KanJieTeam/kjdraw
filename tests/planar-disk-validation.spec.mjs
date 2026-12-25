import assert from 'node:assert/strict'
import test from 'node:test'
import { KJValidationError } from '../packages/kjdraw-sdk/src/errors.js'
import { checkDiskBoolean } from '../packages/kjdraw-sdk/src/geometry/disk-validation.js'
import { computePlanarContours } from '../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-7
const disk = (x, y, dx, dy = 0, bulge = 1) => ({
  closed: true, vertices: [-1, 1].map(sign => ({ point: [x + sign * dx, y + sign * dy, 0], bulge }))
})
const refused = error => error instanceof KJValidationError &&
  error.details?.status === 'refused' && error.details?.code === 'validation_failed'

async function verify(operation, contours) {
  const result = await computePlanarContours({ operation, contours, tolerance })
  const report = checkDiskBoolean(operation, contours, result.contours, result.area, tolerance)
  assert.ok(report?.checksPassed.includes('disk-exact-relation'))
  assert.equal(report.checksPassed.includes('disk-reverse-probes'), result.contours.length > 0)
  assert.ok(report.maxObservedError >= 0 && report.maxObservedError <= tolerance)
  return structuredClone(result)
}

test('independent disk checks cover both orientations and rotated diameters at survey coordinates', async () => {
  const x = 99_000_000, y = -98_000_000
  const pair = [disk(x, y, 3, 4, -1), disk(x + 6, y, 0, 5)]
  for (const operation of ['union', 'intersection', 'difference']) {
    const result = await verify(operation, pair)
    assert.equal(result.contours.length, 1)
    assert.ok(result.contours[0].vertices.every(vertex => vertex.bulge))
  }
})

test('exact disk relation separates legal empties, tangency and a thin positive lens', async () => {
  const a = disk(0, 0, 5)
  const touching = [a, disk(6, 8, 5)]
  assert.equal((await verify('intersection', touching)).area, 0)
  assert.equal((await verify('union', touching)).contours.length, 2)
  assert.equal((await verify('difference', [a, disk(0, 0, 0, 5, -1)])).area, 0)
  assert.equal((await verify('difference', [a, disk(3, 0, 2)])).contours.filter(r => r.hole).length, 1)
  const lens = [a, disk(10 - 2 ** -23, 0, 5)]
  assert.ok((await verify('intersection', lens)).area > 0)
  assert.throws(() => checkDiskBoolean('intersection', lens, [], 0, tolerance), refused)
  assert.throws(() => checkDiskBoolean('intersection', touching, [], 1e-20, tolerance), refused)
  // Binary64 averaging would round both the center and the radius back
  // to the tangent case. The exact endpoint encodes a positive overlap.
  const barelyOverlapping = disk(2, 0, 1)
  barelyOverlapping.vertices[0].point[0] = 1 - Number.EPSILON / 2
  assert.throws(() => checkDiskBoolean('intersection', [disk(0, 0, 1), barelyOverlapping], [], 0, tolerance), refused)
})

test('missing hole, reversed role and stale measures are refused', async () => {
  const pair = [disk(0, 0, 5), disk(1, 0, 2)]
  const { contours, area } = await verify('difference', pair)
  const outside = contours.find(r => !r.hole)
  const hole = contours.find(r => r.hole)
  for (const [rings, value] of [
    [[outside], outside.area],
    [[outside, { ...hole, hole: false }], area],
    [[{ ...outside, area: outside.area + 1 }, { ...hole, area: hole.area - 1 }], area],
    [contours, area + 1]
  ]) assert.throws(() => checkDiskBoolean('difference', pair, rings, value, tolerance), refused)
})

test('equal area and perimeter cannot hide a duplicated island or a displaced boundary', async () => {
  const pair = [disk(0, 0, 1), disk(6, 0, 1)]
  const { contours, area } = await verify('union', pair)
  const check = rings => checkDiskBoolean('union', pair, rings, area, tolerance)
  assert.ok(check([...contours].reverse()))
  assert.throws(() => check([contours[0], contours[0]]), refused)
  const moved = structuredClone(contours)
  for (const v of moved[0].vertices) v.point[0] += 2 * tolerance
  assert.throws(() => check(moved), refused)
  contours[1].vertices[0].bulge = 0
  assert.throws(() => check(contours), refused)
})

test('unsupported or insufficiently resolved geometry never gets a disk certificate', () => {
  const a = disk(0, 0, 1)
  const line = disk(0, 0, 1, 0, 0)
  assert.equal(checkDiskBoolean('offset', [a, a], [], 0, tolerance), undefined)
  assert.equal(checkDiskBoolean('union', [line, a], [], 0, tolerance), undefined)
  assert.equal(checkDiskBoolean('union', [disk(0, 1e-100, 1), a], [], 0, tolerance), undefined)
  const big = disk(0, 0, 1e8)
  const area = Math.PI * 1e16
  assert.equal(checkDiskBoolean('union', [big, big], [{ ...big, area, hole: false }], area, tolerance), undefined)
})

test('the public SDK independently checks the complete disk stress family', async () => {
  const { diskCases } = await import('../scripts/benchmarks/planar/stress.mjs')
  let count = 0, corrected = 0
  for (const { request, truth } of diskCases()) {
    const { id, operation, contours, tolerance } = request
    const geometry = await computePlanarContours({
      operation, tolerance,
      contours: contours.map(ring => ({
        closed: true, vertices: ring.map(([x, y, bulge]) => ({ point: [x, y, 0], bulge })),
      })),
    })
    const report = geometry.receipt.validation
    assert.equal(report.status, 'verified_checked', id)
    assert.ok(report.maxObservedError <= tolerance, id)
    assert.equal(geometry.contours.filter(c => c.hole).length, truth.holes, id)
    assert.equal(geometry.contours.filter(c => !c.hole).length, truth.exteriors, id)
    if (report.escalationLevel === 4) corrected++
    count++
  }
  assert.equal(count, 4578)
  assert.ok(corrected > 0 && corrected < count)
})
