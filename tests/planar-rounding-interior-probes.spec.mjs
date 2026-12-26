import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computeAlgebraicBoolean, computePlanarContourFrame,
  exportPlanarContourFrame, verifyPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const det = ([x, y], [a, b], [c, d]) => (a - x) * (d - y) - (b - y) * (c - x)

for (const n of [48, 50]) {
  const h = 2 ** -n, H = 1n << BigInt(n)
  const ticks = x => BigInt(x * 2 ** n)
  const A = [[-5,-6],[5,-6],[5,4-h],[4,4-h],[0,-h],[-2,-4],[2,4],[-5,4]]
  const B = [[-6,-9],[-2,-8-4*h],[2,8-4*h],[-6,9]]

  function requestAt(shift, reversed = false, swapped = false) {
    const contours = (swapped ? [B, A] : [A, B]).map(row => ({
      closed: true,
      vertices: (reversed ? row.toReversed() : row).map(([x, y]) =>
        ({ point: [shift + x, y, 0], bulge: 0 })),
    }))
    return { operation: 'intersection', tolerance: 1e-7, contours }
  }

  // In units of h the clipping line y = 4x - 4 meets y = -6H,
  // y = x - 1, y = 2x and y = 4H at the four cuts below.
  const expected = [
    [-5n*H,-6n*H], [-3n*H/2n+1n,-6n*H], [1n,0n], [0n,-1n],
    [-2n*H,-4n*H], [2n,4n], [H+1n,4n*H], [-5n*H,4n*H],
  ]

  function checkCycle(points) {
    assert.equal(points.length, 8)
    const start = points.findIndex(([x, y]) => x === -5n*H && y === -6n*H)
    assert.notEqual(start, -1)
    const p = points.slice(start).concat(points.slice(0, start))
    assert.equal(det(p[2], p[3], p[4]), 2n*H-1n)
    assert.equal(det(p[3], p[4], p[5]), -2n*H-2n)
    assert.deepEqual(p, expected)
  }

  for (const shift of [500000000, -500000000, 0, 2 ** 29, -(2 ** 29)])
  for (const reversed of [false, true])
  for (const swapped of [false, true]) {
    test(`interior probes retain both turns at h=2^-${n}, x=${shift}, reversed=${reversed}, swapped=${swapped}`, async () => {
      const request = requestAt(shift, reversed, swapped)
      const graph = await computeAlgebraicBoolean(request)
      assert.equal(graph.points.length, 8)
      assert.equal(graph.edges.length, 8)
      assert.equal(graph.loops.length, 1)
      const power = graph.exponent + n
      checkCycle(graph.loops[0].map((id, i, loop) => {
        const edge = graph.edges[id]
        assert.equal(edge.to, graph.edges[loop[(i + 1) % loop.length]].from)
        const p = graph.points[edge.from]
        assert.equal(BigInt(p.u), 0n)
        assert.equal(BigInt(p.v), 0n)
        const convert = value => {
          const num = BigInt(value) << BigInt(Math.max(power, 0))
          const den = BigInt(p.w) << BigInt(Math.max(-power, 0))
          assert.equal(num % den, 0n)
          return num / den
        }
        return [convert(p.x) - ticks(shift), convert(p.y)]
      }))

      const frame = await computePlanarContourFrame(request)
      assert.equal(frame.status, 'verified_checked', frame.reason)
      assert.equal(frame.cumulativeDistanceUpper, 0)
      assert.equal(frame.symmetricDifferenceUpper, 0)
      assert.equal(frame.localContours.length, 1)
      const [ring] = frame.localContours
      assert.equal(ring.closed, true)
      const [ox, oy, oz] = frame.origin
      assert.equal(oz, 0)
      checkCycle(ring.vertices.map(({ point: [x, y, z], bulge }) => {
        assert.equal(z, 0)
        assert.equal(bulge, 0)
        return [ticks(ox) + ticks(x) - ticks(shift), ticks(oy) + ticks(y)]
      }))
    })
  }

  if (n !== 50) continue
  for (const [side, height, sign] of [['below', 0, -1], ['above', 4*h, 1]]) {
    test(`frame rejects one residual probe ${side} the close cuts despite exact set equality`, async () => {
      const request = requestAt(500000000)
      const file = await exportPlanarContourFrame(request, 'JSON', 'meter')
      assert.equal(file.status, 'verified_checked', file.reason)
      const data = JSON.parse(file.data)
      const { origin, localContours } = data
      const { vertices } = localContours[0]
      assert.equal(vertices.length, 8)

      // Reinsert just one observed probe along the slope-four clip edge.
      // Locate its cut by world height regardless of frame origin or cycle start.
      const i = vertices.findIndex(({ point }) => ticks(point[1]) + ticks(origin[1]) === ticks(height))
      assert.notEqual(i, -1)
      const [x, y] = vertices[i].point
      const point = [x + sign/64, y + sign/16, 0]
      vertices.splice(sign < 0 ? i : i + 1, 0, { point, bulge: 0 })
      assert.equal(vertices.length, 9)

      const local = structuredClone(request)
      for (const ring of local.contours) for (const v of ring.vertices) {
        v.point[0] -= origin[0]
        v.point[1] -= origin[1]
      }
      const proof = certifyPlanarBoolean(local, localContours)
      assert.equal(proof.status, 'verified_exact', proof.reason)
      assert.equal(proof.symmetricDifferenceAreaBound, 0)
      const refused = { status: 'refused', reason: 'frame-mismatch' }
      assert.deepEqual(await verifyPlanarContourFrame(request, { origin, localContours }), refused)
      assert.deepEqual(await verifyPlanarContourFrameFile(request, JSON.stringify(data), 'JSON', 'meter'), refused)
    })
  }
}
