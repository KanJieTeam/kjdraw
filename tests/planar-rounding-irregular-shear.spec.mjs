import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourApproximation, computePlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

const s = 2**-22, h = 2**-71, tolerance = 1e-7
const ticks = x => BigInt(x / h)
const ring = points => ({
  closed: true, vertices: points.map(([x,y]) => ({ point: [x,y,0], bulge: 0 })),
})

function horizontal(operation) {
  const teeth = [[0,h-s],[s,h],[3*s,h-s],[6*s,h],[10*s,h-s],[0,-2]]
  const clip = [[-1,0],[11,0],[0,4]]
  // Each cut is h/s of the way from a tip to its neighboring valley.
  const [a,b,c,d] = [s-h,s+2*h,6*s-3*h,6*s+4*h].map(x => [x,0])
  const difference = operation === 'difference'
  const sources = difference ? [clip,teeth] : [teeth,clip]
  const target = difference
    ? [[clip[0],a,teeth[1],b,c,teeth[3],d,clip[1],clip[2]]]
    : [[a,b,teeth[1]],[c,d,teeth[3]]]
  return { sources, target }
}

test('a rounded shear cannot pass on a binary64 round trip alone', () => {
  const {sources,target} = horizontal('intersection')
  const map = row => ring(row.map(([x,y]) => [x,x+y]))
  const input = sources.map(map), output = target.map(map)
  const trials = x => {
    input[1].vertices[2].point[0] = x
    assert.equal(certifyPlanarBoolean({operation:'intersection',tolerance,contours:input},output).status,'verified_exact')
    return [...linearFrameTrials(input,output,tolerance,true)].filter(t =>
      t.undo && t.contours[1].vertices.length === 7)
  }
  assert.ok(trials(2**-50).length > 0)
  const tiny = 2**-55
  assert.equal((4-tiny)+tiny,4)
  assert.notEqual(ticks(4-tiny),ticks(4)-ticks(tiny))
  assert.equal(trials(tiny).length,0)
})

// Only the starting vertex and the order of the rings may vary.
function cycles(rings, origin = [0,0,0]) {
  assert.equal(origin[2], 0)
  return rings.map(({ closed, vertices }) => {
    assert.equal(closed, true)
    const row = vertices.map(({ point: [x,y,z], bulge }) => {
      assert.equal(z, 0)
      assert.equal(bulge, 0)
      return [ticks(x)+ticks(origin[0]), ticks(y)+ticks(origin[1])].join(',')
    })
    return row.map((_,i) => row.slice(i).concat(row.slice(0,i)).join(';')).sort()[0]
  }).sort()
}

async function checkFrame(input, expected) {
  const frame = await computePlanarContourFrame(input)
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.tolerance, tolerance)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  assert.deepEqual(cycles(frame.localContours, frame.origin), cycles(expected))
}

for (const operation of ['difference','intersection']) {
  const { sources, target } = horizontal(operation)
  test(`horizontal witness for irregular ${operation} cuts`, async () => {
    const input = { operation, tolerance, contours: sources.map(ring) }
    const expected = target.map(ring)
    assert.equal(certifyPlanarBoolean(input, expected).status, 'verified_exact')
    await checkFrame(input, expected)
  })

  for (const [name, orient, reversed] of [
    ['original', (x,y) => [x,y], false],
    ['transpose', (x,y) => [y,x], true],
    ['reflection', (x,y) => [-x,y], true],
  ]) {
    const label = `${operation} on the ${name} sheared edge`
    const transform = row => row.map(([x,y]) => {
      const p = orient(x,x+y)
      assert.deepEqual(p.map(ticks), orient(ticks(x),ticks(x)+ticks(y)))
      return p
    })
    const input = { operation, tolerance, contours: sources.map(transform).map(ring) }
    const expected = target.map(transform).map(row => ring(reversed ? row.toReversed() : row))

    test(`exact directed cycles and zero cumulative cost for ${label}`, async () => {
      assert.equal(certifyPlanarBoolean(input, expected).status, 'verified_exact')
      const world = await computePlanarContourApproximation(input, { budget: 'cumulative' })
      assert.equal(world.status, 'verified_checked', world.reason)
      assert.equal(world.tolerance, tolerance)
      assert.equal(BigInt(world.cumulativeDistanceUpper.n), 0n)
      assert.deepEqual(cycles(world.contours), cycles(expected))
    })

    test(`exact frame for ${label}`, () => checkFrame(input, expected))
  }
}
