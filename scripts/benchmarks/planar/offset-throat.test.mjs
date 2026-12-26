import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-7
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

function disk(x, y, r, bulge) {
  return {
    closed: true,
    vertices: [-r, r].map(dx => ({ point: [x + dx, y, 0], bulge })),
  }
}

// At the critical distance the two surviving regions touch exactly once.
// Before and after that event there must be no repeated point.
function checkLobes(result, hole, d, h) {
  const rings = result.contours.filter(c => c.hole === hole)
  assert.equal(rings.length, d < h ? 1 : 2)
  const seen = new Set()
  let contacts = 0
  for (const ring of rings) {
    assert.equal(ring.area < 0, hole)
    const local = new Set()
    for (const { point, bulge } of ring.vertices) {
      assert.ok(Number.isFinite(bulge) && bulge !== 0)
      const key = point.join(',')
      assert.ok(!local.has(key))
      local.add(key)
      if (seen.has(key)) contacts++
      seen.add(key)
    }
  }
  assert.equal(contacts, d === h ? 1 : 0)
  return rings.reduce((s, p) => s + Math.abs(p.area), 0)
}

// Independent area from the top half of the right lobe. Until x=t
// the boundary is a corner fillet. From t to c+r-d it is a disk arc.
function referenceArea(d) {
  const h = 3, r = 25 / 8, c = 7 / 8
  const integral = (radius, x) =>
    (x * Math.sqrt((radius - x) * (radius + x)) + radius ** 2 * Math.asin(x / radius)) / 2
  const z = d > h ? Math.sqrt((d - h) * (d + h)) : 0
  const t = c * d / r
  const fillet = h * (t - z) - integral(d, t) + integral(d, z)
  const cap = integral(r - d, r - d) - integral(r - d, t - c)
  return 4 * (fillet + cap)
}

test('a four-arc neck stays open until its exact erosion threshold', async () => {
  const ulp = 2 ** -51
  for (const origin of [0, 99_000_000]) {
    for (const hole of [false, true]) {
      const s = hole ? -1 : 1
      const vertices = [[-4, 0], [0, -3 * s], [4, 0], [0, 3 * s]].map(([x, y]) =>
        ({ point: [origin + x, y - origin, 0], bulge: s / 2 }))
      const contours = [{ closed: true, vertices }]
      if (hole) contours.unshift(disk(origin, -origin, 10, 1))
      for (const d of [3 - 2 ** -25, 3 - ulp, 3, 3 + ulp, 3 + 2 ** -25]) {
        const result = await offset(contours, -s * d)
        const area = checkLobes(result, hole, d, 3)
        assert.ok(Math.abs(area - referenceArea(d)) < 5 * tolerance)
      }
    }
  }
})

test('reversing a disk merger uses the previous native arcs without snapping the neck', async () => {
  // After the merger each radius is 13/4. The centers are six units
  // apart, so the half height at x=0 is sqrt((13/4)^2 - 3^2) = 5/4.
  for (const hole of [false, true]) {
    const s = hole ? -1 : 1
    const disks = [-3, 3].map(x => disk(x, 0, 2, s))
    if (hole) disks.unshift(disk(0, 0, 80, 1))
    const merged = await offset(disks, s * 1.25)
    const contours = merged.contours.map(({ vertices }) => ({ closed: true, vertices }))
    for (const delta of [-(2 ** -26), -(2 ** -40), 0, 2 ** -40, 2 ** -26]) {
      const d = 1.25 + delta
      checkLobes(await offset(contours, -s * d), hole, d, 1.25)
    }
  }
})
