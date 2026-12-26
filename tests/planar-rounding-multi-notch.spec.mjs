import assert from 'node:assert/strict'
import test from 'node:test'
import { certifyPlanarBoolean, computePlanarContourFrame } from '../packages/kjdraw-sdk/src/index.js'

const shift = 500000000, tolerance = 1e-7
const ticks = x => BigInt(x * 2 ** 52)
const exact = t => {
  const x = Number(t) * 2 ** -52
  assert.equal(ticks(x), t)
  return x
}
const ring = (row, offset = 0) => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [offset+x,y,0], bulge: 0 })),
})

for (const valleys of [[-2,2], [-2,0,2]]) for (const n of [40,49]) {
  test(`${valleys.length} notches preserve separate directed components at h=2^-${n}`, async () => {
    const h = 2 ** -n, H = ticks(h)
    const a = [[-5,-2],[5,-2],[5,2-h],[4,2-h]]
    for (let i = valleys.length-1; i >= 0; i--) {
      const x = valleys[i], prev = valleys[i-1]
      a.push([x,-h])
      if (i > 0) a.push([(x+prev)/2,(x-prev)/2-h])
    }
    a.push([-4,2-h],[-5,2-h])
    const b = [[-6,0],[6,0],[6,0.5],[-6,0.5]]
    const request = { operation: 'intersection', tolerance, contours: [ring(a,shift),ring(b,shift)] }

    // At height y the two sides of a valley cut at c ± (h+y).
    // Prove representability in the local chart before asking for a frame.
    const top = ticks(0.5)
    const expected = Array.from({ length: valleys.length+1 }, (_,i) => {
      const left = y => i === 0 ? ticks(-5) : ticks(valleys[i-1])+H+y
      const right = y => i === valleys.length ? ticks(5) : ticks(valleys[i])-H-y
      return [[left(0n),0n],[right(0n),0n],[right(top),top],[left(top),top]]
    })
    const local = expected.map(row => ring(row.map(p => p.map(exact))))
    for (const [i,c] of valleys.entries()) {
      const lo = local[i].vertices[1].point[0], hi = local[i+1].vertices[0].point[0]
      assert.equal(hi-lo, 2*h)
      assert.equal(shift+lo, shift+c)
      assert.equal(shift+hi, shift+c)
    }
    const proof = certifyPlanarBoolean({ ...request, contours: [ring(a),ring(b)] }, local)
    assert.equal(proof.status, 'verified_exact', proof.reason)

    const frame = await computePlanarContourFrame(request)
    assert.equal(frame.status, 'verified_checked', frame.reason)
    assert.equal(frame.tolerance, tolerance)
    assert.equal(frame.cumulativeDistanceUpper, 0)
    assert.equal(frame.symmetricDifferenceUpper, 0)
    assert.equal(frame.localContours.length, expected.length)
    const [ox,oy,oz] = frame.origin
    assert.equal(oz, 0)
    const actual = frame.localContours.map(contour => {
      assert.equal(contour.closed, true)
      assert.equal(contour.hole, false)
      assert.equal(contour.vertices.length, 4)
      const row = contour.vertices.map(({ point: [x,y,z], bulge }) => {
        assert.equal(z, 0)
        assert.equal(bulge, 0)
        return [ticks(ox)-ticks(shift)+ticks(x),ticks(oy)+ticks(y)]
      })
      const start = row.findIndex(([,y],i) => y === 0n && row[(i+1)%4][1] === 0n)
      assert.notEqual(start, -1)
      return row.slice(start).concat(row.slice(0,start))
    })
    actual.sort((a,b) => Number(a[0][0]-b[0][0]))
    assert.deepEqual(actual, expected)
  })
}
