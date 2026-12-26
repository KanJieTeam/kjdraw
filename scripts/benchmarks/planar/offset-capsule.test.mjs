import assert from 'node:assert/strict'
import test from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })
const ring = rows => ({
  closed: true,
  vertices: rows.map(([x, y, bulge]) => ({ point: [x, y, 0], bulge })),
})
const disk = (r, sign) => ring([[-r, 0, sign], [r, 0, sign]])
function capsule(x, r, sign, vertical) {
  const y = sign * r
  const corners = [[-5, -y, 0], [5, -y, sign], [5, y, 0], [-5, y, sign]]
  const world = corners.map(([a, b, k]) => vertical ? [x - b, a, k] : [x + a, b, k])
  return ring(vertical ? world.slice(1).concat(world.slice(0, 1)) : world)
}

// Compare exact directed edges up to cyclic start and ring permutation.
// Equal-area rings of opposite orientation can belong to different branches.
function signature(contours) {
  return contours.map(({ closed, vertices }) => {
    assert.equal(closed, true)
    const rows = vertices.map(({ point, bulge }) => [...point, bulge].join(','))
    return rows.map((_, i) => rows.slice(i).concat(rows.slice(0, i)).join('|')).sort()[0]
  }).sort()
}

test('a two-line pocket at radius 2^-29 survives until the medial segment', async () => {
  const h = 2 ** -29
  const first = await offset([capsule(0, 4, 1, false)], h - 4)
  const area = 20 * h + Math.PI * h * h
  assert.deepEqual(signature(first.contours), signature([capsule(0, h, 1, false)]))
  assert.ok(Math.abs(first.area - area) <= 8 * Number.EPSILON * area)
  assert.equal((await offset([capsule(0, 4, 1, false)], -4)).contours.length, 0)
})

test('a rotated capsule keeps its spine and exact tangent semicircles', async () => {
  // Half spine (12,16), unit normal (4/5,-3/5).
  const original = ring([[-4, -22, 0], [20, 10, 1], [4, 22, 0], [-20, -10, 1]])
  const smaller = ring([[-8, -19, 0], [16, 13, 1], [8, 19, 0], [-16, -13, 1]])
  const first = await offset([original], -5)
  assert.deepEqual(signature(first.contours), signature([smaller]))
  assert.equal((await offset([smaller], -5)).contours.length, 0)
})

function nested(sign, d, vertical) {
  const contours = [disk(200 + d, sign)]
  if (sign < 0) contours.unshift(disk(512 - d, 1))
  for (const [x, r, s, u] of [[-50, 28, 20, 4], [50, 26, 16, 3]]) {
    const add = (radius, role) => contours.push(capsule(x, radius, role, x < 0 ? vertical : !vertical))
    // The gap disappears when r - d meets s + d, without a seam.
    if (r - s > 2 * d) {
      add(r - d, -sign)
      add(s + d, sign)
    }
    if (u > d) add(u - d, -sign)
  }
  return contours
}

for (const sign of [-1, 1]) {
  test(`nested capsule offsets preserve two independent branches, sign ${sign}`, async () => {
    for (const vertical of [false, true]) {
      let contours = nested(sign, 0, vertical).reverse()
      let previous = 0
      for (const d of [1, 2, 3 - 2 ** -29, 3, 4 - 2 ** -26, 4 - 2 ** -29, 4, 4.5, 5 - 2 ** -25, 5, 6]) {
        const result = await offset(contours, sign * (d - previous))
        const expected = nested(sign, d, vertical)
        const caps = rows => rows.filter(c => c.vertices.length !== 2)
        assert.deepEqual(signature(caps(result.contours)), signature(caps(expected)), `d = ${d}`)
        assert.equal(result.contours.length, expected.length)
        for (const c of result.contours.filter(r => r.vertices.length === 2)) {
          const radius = c.hole ? 200 + d : sign > 0 ? 200 + d : 512 - d
          for (const { point: [x, y], bulge } of c.vertices) {
            assert.ok(Math.abs(Math.hypot(x, y) - radius) < tolerance)
            assert.ok(Math.abs(Math.abs(bulge) - 1) * radius < tolerance)
          }
        }
        for (const c of result.contours) {
          const arc = c.vertices.find(v => v.bulge !== 0)
          assert.equal(c.hole, arc.bulge < 0)
        }
        contours = result.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        previous = d
      }
    }
  })
}
