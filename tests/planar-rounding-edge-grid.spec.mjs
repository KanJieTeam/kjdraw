import assert from 'node:assert/strict'
import test from 'node:test'
import { computePlanarContourFrame } from '../packages/kjdraw-sdk/src/index.js'

const tolerance = 1e-7
const ticks = x => BigInt(x * 2 ** 80)
const threshold = ticks(tolerance) ** 2n
const norm2 = ([x, y]) => x * x + y * y

function translate(point) {
  return point.map((x, i) => {
    const offset = (i ? -1 : 1) * 2 ** -32
    assert.equal(ticks(x + offset), ticks(x) + ticks(offset))
    return x + offset
  })
}

function checkCycles({ origin, localContours }, expected) {
  assert.equal(origin[2], 0)
  const rings = localContours.toSorted((a, b) => a.vertices.length - b.vertices.length)
  const [jx, jy] = expected[0][0]
  const actual = rings.map(ring => {
    assert.equal(ring.closed, true)
    assert.equal(ring.hole, false)
    const points = ring.vertices.map(({ point: [x, y, z], bulge }) => {
      assert.equal(z, 0)
      assert.equal(bulge, 0)
      return [ticks(origin[0]) + ticks(x), ticks(origin[1]) + ticks(y)]
    })
    // Only rotate to the shared vertex so the directed order remains observable.
    const start = points.findIndex(([x, y]) => x === jx && y === jy)
    assert.notEqual(start, -1)
    return points.slice(start).concat(points.slice(0, start))
  })
  assert.deepEqual(actual, expected)
}

for (const [above, from, to] of [
  [true, [-1e-8, -1e-8], [1.5e-8, 8.682458365518542e-8]],
  [false, [1e-8, 1e-8], [5.921874999999999e-8, 9.704892100673908e-8]],
]) {
  for (const [label, transform, reverse] of [
    ['original', p => p, false],
    ['reversed', p => p, true],
    ['quarter turn', ([x, y]) => [-y, x], false],
    ['translated', translate, false],
  ]) {
    test(`nonzero edge origin ${above ? 'above' : 'below'} tolerance (${label})`, async () => {
      const a = [from, to, [4, 0], [4, 2], [0, 2]].map(transform)
      const b = [[2, 2], [3, 3], [1, 3]].map(transform)
      // Rounding the subtraction alone puts each edge on the opposite side.
      const exact = norm2(a[1].map((x, i) => ticks(x) - ticks(a[0][i])))
      const rounded = norm2(a[1].map((x, i) => ticks(x - a[0][i])))
      assert.ok(above ? exact > threshold : exact < threshold)
      assert.ok(above ? rounded < threshold : rounded > threshold)

      const contours = [a, b].map(row => ({
        closed: true,
        vertices: (reverse ? row.toReversed() : row).map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
      }))
      const frame = await computePlanarContourFrame({ operation: 'union', tolerance, contours })
      if (!above) {
        assert.deepEqual(frame, { status: 'refused', reason: 'source-edge' })
        return
      }
      assert.equal(frame.status, 'verified_checked', frame.reason)
      assert.equal(frame.cumulativeDistanceUpper, 0)
      assert.equal(frame.symmetricDifferenceUpper, 0)
      const expected = [b, [b[0], a[4], ...a.slice(0, 4)]]
      checkCycles(frame, expected.map(row => row.map(p => p.map(ticks))))
    })
  }
}
