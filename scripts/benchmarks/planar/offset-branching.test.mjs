import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { extraArcContacts } from './offset-chain-audit.mjs'

function step(value, ulps) {
  const bits = new Float64Array([value])
  new BigUint64Array(bits.buffer)[0] += BigInt(ulps)
  return bits[0]
}

// Three or four arms around the same hub. Each pair of neck vertices is
// 30 times the scale apart. All cardinal tips and centers are dyadic.
function radial(shape, origin, scale, hole) {
  const point = (x, y) => [origin + x * scale, -origin + y * scale, 0]
  const axes = [[1, 0], [0, 1], [-1, 0], [0, -1]].slice(0, shape)
  const arc = (x, y, bulge) => ({ point: point(x, y), bulge })
  let vertices = []
  for (const [index, [x, y]] of axes.entries()) {
    const gap = shape === 3 && index === 2 ? Math.PI : Math.PI / 2
    const sweep = gap - 2 * Math.atan2(3, 4)
    vertices.push(arc(20*x + 15*y, 20*y - 15*x, 0.75), arc(65*x, 65*y, 0.75),
      arc(20*x - 15*y, 20*y + 15*x, Math.tan(sweep / 4)))
  }
  const contours = []
  if (hole) {
    contours.push({ closed: true, vertices: [arc(-100, 0, 1), arc(100, 0, 1)] })
    vertices = vertices.map(({ point }, i) => ({ point, bulge: -vertices.at(i-1).bulge })).reverse()
  }
  contours.push({ closed: true, vertices })
  return contours
}

for (const arms of [3, 4]) {
  test(`simultaneous neck closure in ${arms} directions`, async () => {
    for (const origin of [0, 99_000_000]) for (const scale of [0.125, 1, 4]) {
      for (const hole of [false, true]) {
        const contours = radial(arms, origin, scale, hole)
        assert.deepEqual(extraArcContacts(contours), [])
        for (const ulps of [-1, 0, 1]) {
          const d = step(15 * scale, ulps)
          const result = await computePlanarContours({
            operation: 'offset', distance: hole ? d : -d, tolerance: 1e-7, contours,
          })
          assert.deepEqual(extraArcContacts(result.contours), [])
          const parts = result.contours.filter(c => c.hole === hole)
          assert.equal(parts.length, ulps < 0 ? 1 : arms + 1)
          assert.equal(result.contours.length, parts.length + Number(hole))
          const points = parts.flatMap(c => c.vertices.map(v => String(v.point)))
          assert.equal(points.length - new Set(points).size, ulps === 0 ? arms : 0)
        }
      }
    }
  })
}
