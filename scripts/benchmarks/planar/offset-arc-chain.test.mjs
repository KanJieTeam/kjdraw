import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

// Exact integer in units of the smallest positive binary64 number.
function units(x) {
  const bits = new BigUint64Array(new Float64Array([Math.abs(x)]).buffer)[0]
  const exp = bits >> 52n
  const mantissa = bits & ((1n << 52n) - 1n)
  const magnitude = exp ? ((1n << 52n) + mantissa) << (exp - 1n) : mantissa
  return x < 0 ? -magnitude : magnitude
}

function assertDeparture(tip, end, bulge, [u, v]) {
  const dx = units(end[0]) - units(tip[0])
  const dy = units(end[1]) - units(tip[1])
  const abs = (n) => n < 0n ? -n : n
  const b = units(Math.abs(bulge))
  const one = units(1)
  // A tip can be shared, but the neighboring arcs must turn away from
  // the axis. Area and component counts miss a microscopic second crossing.
  assert.ok(b > 0n)
  assert.ok(abs(u * dy - v * dx) * (one * one - b * b) >
    2n * b * one * abs(u * dx + v * dy))
}

const unequal = [
  [-9, 0, 0.75], [0, -2.625, 0.5], [7.5, -3, 0.5],
  [11.5, 0, 0.5], [7.5, 3, 0.5], [0, 2.625, 0.75],
]

for (const origin of [0, 99_000_000]) {
  for (const hole of [false, true]) {
    for (const [u, v] of [[1, 0], [0, 1], [3, 4], [-4, 3], [5, 12], [1, 1], [7, 2]]) {
      test(`circular chain through split (axis ${u},${v}, origin ${origin}, hole ${hole})`, async () => {
        const sign = hole ? -1 : 1
        const point = (x, y) => [origin + x * u - y * v, -origin + x * v + y * u, 0]
        const lines = u === 3 ? [[-4, 0, 0.5], [0, -3, 0.5], [4, 0, 0.5], [0, 3, 0.5]] : unequal
        const contours = [{
          closed: true,
          vertices: lines.map(([x, y, b]) => ({ point: point(x, sign * y), bulge: sign * b })),
        }]
        if (v && u && origin) {
          const ring = contours[0].vertices
          ring.push(ring.shift())
        }
        if (hole) contours.unshift({
          closed: true,
          vertices: [-80, 80].map((x) => ({ point: point(x, 0), bulge: 1 })),
        })
        const tips = lines.filter(([, y]) => y < 0).map(([x, y]) => [x, -y])
        const height2 = (y) => units(y) ** 2n * BigInt(u * u + v * v)
        for (const [x, h] of tips) {
          for (const step of [-1n, 0n, 1n]) {
            const a = new Float64Array([h * Math.hypot(u, v)])
            new BigUint64Array(a.buffer)[0] += step
            const result = await computePlanarContours({
              operation: 'offset', contours, distance: -sign * a[0], tolerance: 1e-7,
            })
            const rings = result.contours.filter((ring) => ring.hole === hole)
            // A rounded irrational height need not be a contact.
            const d2 = units(a[0]) ** 2n
            const contact = height2(h) === d2
            assert.equal(rings.length, 1 + tips.filter(([, y]) => height2(y) <= d2).length)
            const seen = new Set()
            let copies = 0
            for (const { vertices } of rings) {
              for (const [i, vertex] of vertices.entries()) {
                const key = String(vertex.point)
                if (key === String(point(x, 0)) && contact) {
                  const prior = vertices.at(i - 1)
                  const next = vertices[(i + 1) % vertices.length]
                  const axis = [BigInt(u), BigInt(v)]
                  assertDeparture(vertex.point, prior.point, prior.bulge, axis)
                  assertDeparture(vertex.point, next.point, vertex.bulge, axis)
                  copies++
                } else {
                  assert.ok(!seen.has(key))
                  seen.add(key)
                }
              }
            }
            assert.equal(copies, contact ? 2 : 0)
          }
        }
      })
    }
  }
}
