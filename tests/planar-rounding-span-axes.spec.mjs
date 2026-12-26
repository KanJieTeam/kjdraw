import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'
import { fitOuterLevel } from '../packages/kjdraw-sdk/src/geometry/rounding-levels.js'

const tolerance = 1e-7
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

// Count binary64 values in units of Number.MIN_VALUE, including the far tip.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0)
  const exponent = bits >> 52n
  const fraction = bits & ((1n << 52n) - 1n)
  const magnitude = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction
  return x < 0 ? -magnitude : magnitude
}

function sample(span, n, swap, pointY = 2 ** -52) {
  const a = [
    [0, 0], [tolerance, pointY], [2, -span], [4, 0], [4, 2], [2 + 2 ** -51, 2], [0, 2],
  ]
  const y = 2 - 2 ** -n
  const b = [[Number.MIN_VALUE, 2], [1, y], [2, 2], [3, y], [4 - 2 ** -51, 2], [2, 0.5]]
  if (swap) for (const point of [...a, ...b]) point.reverse()

  // Follow the two caps and the lower boundary directly through the source
  // vertices. The right cap alone contains the collinear source point a[5].
  const expected = [
    [b[0], b[1], b[2]],
    [b[2], b[3], b[4], a[5]],
    [a[0], a[1], a[2], a[3], a[4], b[4], b[5], b[0], a[6]],
  ]
  if (swap) for (const cycle of expected) cycle.reverse()
  return { a, b, expected }
}

function checkFrame(frame, expected, context) {
  assert.equal(frame.status, 'verified_checked', `${context} ${frame.reason ?? ''}`)
  assert.equal(frame.tolerance, tolerance, context)
  assert.equal(frame.cumulativeDistanceUpper, 0, context)
  assert.equal(frame.symmetricDifferenceUpper, 0, context)
  assert.equal(frame.origin[2], 0, context)
  const rings = frame.localContours.toSorted((a, b) => a.vertices.length - b.vertices.length)
  assert.deepEqual(rings.map(r => r.vertices.length), [3, 4, 9], context)
  const [ox, oy] = frame.origin.map(ticks)
  for (const [i, contour] of rings.entries()) {
    assert.equal(contour.closed, true, context)
    assert.equal(contour.hole, false, context)
    const world = contour.vertices.map(({ point: [x, y, z], bulge }) => {
      assert.equal(z, 0, context)
      assert.equal(bulge, 0, context)
      return [ox + ticks(x), oy + ticks(y)]
    })
    const target = expected[i].map(point => point.map(ticks))
    const start = world.findIndex(([x, y]) => x === target[0][0] && y === target[0][1])
    assert.notEqual(start, -1, context)
    assert.deepEqual(world.slice(start).concat(world.slice(0, start)), target, context)
  }
}

function testSpan(span, n, pointY) {
  test(`axis scaling preserves every source vertex at span ${span}, cap height 2^-${n}, P.y=${pointY}`, async () => {
    for (const swap of [false, true]) {
      const { a, b, expected } = sample(span, n, swap, pointY)
      for (const reverseA of [false, true]) for (const reverseB of [false, true]) {
        const contours = [ring(reverseA ? a.toReversed() : a), ring(reverseB ? b.toReversed() : b)]
        const input = { operation: 'difference', tolerance, contours }
        const context = `swap=${swap} reverseA=${reverseA} reverseB=${reverseB}`
        const proof = certifyPlanarBoolean(input, expected.map(ring))
        assert.equal(proof.status, 'verified_exact', context)
        checkFrame(await computePlanarContourFrame(input), expected, context)
      }
    }
  })
}

const largeSpans = [2 ** 24, 2 ** 27, 1e9]
for (const n of [48, 49, 50, 51, 52]) {
  for (const span of [2 ** 21, 2 ** 22, 2 ** 23, ...largeSpans]) testSpan(span, n, 2 ** -52)
  // Even halving this ordinate would round it to zero.
  for (const span of largeSpans) testSpan(span, n, Number.MIN_VALUE)
}

test('a fixed subnormal level cannot merge, reverse or create a collinearity during contraction', () => {
  const t = Number.MIN_VALUE, span = 2 ** 27, limit = tolerance / (32 * Number.EPSILON)
  const contour = (last, dist) => ring([[0,0],[.5,t],[2,last*t],[3,-dist]])
  const fit = last => {
    const source = [contour(last,span)]
    return fitOuterLevel(source,source,limit,ticks)
  }
  // The middle level t cannot be divided by 16. Keeping it fixed
  // preserves the first turn only when .5 * (last/16) > 2.
  for (const last of [16,32,64]) assert.equal(fit(last),undefined)
  const attempt = fit(80)
  assert.deepEqual(attempt.mapped,[contour(5,span/16)])
  assert.deepEqual(attempt.undo(attempt.mapped),[contour(80,span)])
  assert.equal(attempt.undo([contour(4,span/16)]),undefined)
})

test('one tick around an exactly divisible level remains distinguishable on replay', async () => {
  for (const [span, divisor] of [[2 ** 27,16],[1e9,128]]) {
    for (const delta of [-1,0,1]) {
      const y = (divisor+delta)*Number.MIN_VALUE
      const { a,b,expected } = sample(span,51,false,y)
      assert.equal(y/divisor*divisor === y,delta === 0)
      const request = {operation:'difference',tolerance,contours:[ring(a),ring(b)]}
      const frame = await computePlanarContourFrame(request)
      checkFrame(frame,expected,`span=${span} delta=${delta}`)
    }
  }
})

test('axis scaling cannot legalize a one-ulp edge in the input', async () => {
  for (const swap of [false, true]) {
    const { a, b } = sample(2 ** 23, 52, swap)
    a.splice(5, 0, b[4])
    const input = { operation: 'difference', tolerance, contours: [ring(a), ring(b)] }
    const refused = { status: 'refused', reason: 'source-edge' }
    assert.deepEqual(await computePlanarContourFrame(input), refused)
    for (const format of ['JSON', 'KJD', 'DXF']) {
      const file = await exportPlanarContourFrame(input, format, 'meter')
      assert.deepEqual(file, refused, format)
      assert.equal('data' in file, false, format)
    }
  }
})
