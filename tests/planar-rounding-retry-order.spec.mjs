import assert from 'node:assert/strict'
import test from 'node:test'
import { certifyPlanarBoolean, computePlanarContourFrame } from '../packages/kjdraw-sdk/src/index.js'

const tolerance = 1e-7
const view = new DataView(new ArrayBuffer(8))

// Add the local coordinate and origin in integer multiples of Number.MIN_VALUE.
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0, Math.abs(x))
  const word = view.getBigUint64(0), exponent = word >> 52n
  const fraction = word & ((1n << 52n) - 1n)
  const magnitude = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction
  return x < 0 ? -magnitude : magnitude
}

async function checkDifference(leftPower, rightPower, offset, extra, reverseInputs = false) {
  const p = [tolerance, 2 ** -52]
  const left = [Number.MIN_VALUE, 2], middle = [2, 2], right = [4 - 2 ** -51, 2]
  const lowL = [1, 2 - 2 ** -leftPower], lowR = [3, 2 - 2 ** -rightPower]
  const a = [[0, 0], p, [4, 0], [4, 2], ...extra, [0, 2]]
  const b = [left, lowL, middle, lowR, right, [2, .5]]
  // The two caps both traverse the top edge from right to left, regardless
  // of input winding. Start each loop at a vertex belonging only to that loop.
  const expected = [
    [p, [4, 0], [4, 2], right, [2, .5], left, [0, 2], [0, 0]],
    [lowL, middle, ...extra.filter(([x]) => x < middle[0]), left],
    [lowR, right, ...extra.filter(([x]) => x > middle[0]), middle],
  ]
  const ring = points => ({
    closed: true,
    vertices: points.map(([x, y]) => {
      assert.equal(ticks(y + offset), ticks(y) + ticks(offset))
      return { point: [x, y + offset, 0], bulge: 0 }
    }),
  })
  const contours = [a, b].map(points => ring(reverseInputs ? points.reverse() : points))
  const input = { operation: 'difference', tolerance, contours }
  const proof = certifyPlanarBoolean(input, expected.map(ring))
  assert.equal(proof.status, 'verified_exact', proof.reason)
  assert.equal(proof.symmetricDifferenceAreaBound, 0)

  const frame = await computePlanarContourFrame(input)
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.tolerance, tolerance)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  const [ox, oy, oz] = frame.origin
  assert.equal(oz, 0)
  const loops = frame.localContours.map(loop => {
    assert.equal(loop.closed, true)
    if ('hole' in loop) assert.equal(loop.hole, false)
    return loop.vertices.map(({ point: [x, y, z], bulge }) => {
      assert.equal(z, 0)
      assert.equal(bulge, 0)
      return [ticks(x) + ticks(ox), ticks(y) + ticks(oy) - ticks(offset)]
    })
  })
  assert.equal(loops.length, expected.length)
  for (const points of expected) {
    const want = points.map(point => point.map(ticks))
    const startsHere = ([x, y]) => x === want[0][0] && y === want[0][1]
    const index = loops.findIndex(loop => loop.some(startsHere))
    assert.notEqual(index, -1)
    const [loop] = loops.splice(index, 1)
    const start = loop.findIndex(startsHere)
    assert.deepEqual(loop.slice(start).concat(loop.slice(0, start)), want)
  }
}

// Exercise the public 16-attempt budget without depending on any trial index.
for (const n of [48, 49, 50, 51]) {
  test(`three contacts retain a source vertex near the middle contact at n=${n}`, async () => {
    await checkDifference(n, n, 0, [[2 + 2 ** -24, 2]])
  })

  test(`three contacts on y=0 retain unequal caps of heights 2^-${n} and 2^-${99 - n}`, async () => {
    await checkDifference(n, 99 - n, -2, [])
  })

  for (const dx of [2 ** -23, .25]) {
    test(`three contacts retain the vertex at x=2+${dx} beyond tolerance at n=${n}`, async () => {
      await checkDifference(n, n, 0, [[2 + dx, 2]])
    })
  }
}

for (const reverse of [false, true]) {
  const winding = reverse ? 'reversed' : 'original'
  test(`both unequal caps retain two collinear vertices each with ${winding} input winding`, async () => {
    await checkDifference(51, 48, 0, [[3.5, 2], [2.25, 2], [1.75, 2], [.75, 2]], reverse)
  })

  test(`one cap retains near and distant collinear vertices with ${winding} input winding`, async () => {
    await checkDifference(51, 51, 0, [[3.5, 2], [2.25, 2], [2 + 2 ** -24, 2]], reverse)
  })
}
