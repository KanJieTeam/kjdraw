import assert from 'node:assert/strict'
import test from 'node:test'
import { certifyPlanarBoolean, computePlanarContourFrame } from '../packages/kjdraw-sdk/src/index.js'

const shift = 500000000, tolerance = 1e-7
const ticks = x => BigInt(x * 2 ** 52)
const unit = ticks(1)

for (const [n, m] of [[48, -5.5], [48, -5.25], [48, -5], [50, -1]]) {
  for (const swap of [false, true]) {
    test(`sheared intersection retains eight directed vertices at h=2^-${n}, m=${m}, swapXY=${swap}`, async () => {
      const h = 2 ** -n, H = ticks(h)
      const shearY = (x,y) => {
        const delta = BigInt(4*m)*x
        assert.equal(delta % 4n, 0n)
        return y + delta/4n
      }
      const a = [[-5,-6],[5,-6],[5,4-h],[4,4-h],[0,-h],[-2,-4],[2,4],[-5,4]]
      const b = [[-6,-9],[-2,-8-4*h],[2,8-4*h],[-6,9]]
      const contours = [a,b].map(row => ({
        closed: true,
        vertices: row.map(([x,y]) => {
          const u = shift + x, v = y + m*x
          assert.equal(ticks(v), shearY(ticks(x),ticks(y)))
          return { point: swap ? [v,u,0] : [u,v,0], bulge: 0 }
        }),
      }))
      const request = { operation: 'intersection', tolerance, contours }
      const frame = await computePlanarContourFrame(request)
      assert.equal(frame.status, 'verified_checked', frame.reason)
      assert.equal(frame.tolerance, tolerance)
      assert.equal(frame.cumulativeDistanceUpper, 0)
      assert.equal(frame.symmetricDifferenceUpper, 0)
      assert.equal(frame.localContours.length, 1)
      const [ring] = frame.localContours
      assert.equal(ring.closed, true)
      assert.equal(ring.vertices.length, 8)
      assert.equal(frame.origin[2], 0)

      // Before the shear, x = y/4 + h cuts y = -6, x-h, 2x and 4.
      // Keep the translation separate: adding h to shift in binary64 loses the cut.
      const expected = [
        [-5n*unit,-6n*unit], [H-3n*unit/2n,-6n*unit], [H,0n], [0n,-H],
        [-2n*unit,-4n*unit], [2n*H,4n*H], [unit+H,4n*unit], [-5n*unit,4n*unit],
      ].map(([x,y]) => {
        const u = ticks(shift) + x, v = shearY(x,y)
        return (swap ? [v,u] : [u,v]).map((p,i) => p - ticks(frame.origin[i]))
      })
      if (swap) expected.reverse()
      const actual = ring.vertices.map(({ point: [x,y,z], bulge }) => {
        assert.equal(z, 0)
        assert.equal(bulge, 0)
        return [ticks(x),ticks(y)]
      })
      const start = actual.findIndex(([x,y]) => x === expected[0][0] && y === expected[0][1])
      assert.notEqual(start, -1)
      assert.deepEqual(actual.slice(start).concat(actual.slice(0,start)), expected)

      const local = structuredClone(request)
      for (const c of local.contours) for (const { point } of c.vertices) {
        for (const i of [0,1]) {
          const before = ticks(point[i])
          point[i] -= frame.origin[i]
          assert.equal(ticks(point[i]) + ticks(frame.origin[i]), before)
        }
      }
      const proof = certifyPlanarBoolean(local, frame.localContours)
      assert.equal(proof.status, 'verified_exact', proof.reason)
    })
  }
}
