import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computePlanarContourSequence, computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'
import { extraArcContacts } from './offset-chain-audit.mjs'

const offset = distance => ({ operation: 'offset', distance })
const area = r => Math.PI * r * r

// Two sectors minus the triangles on the center line. The only positive
// overlaps in the chain are adjacent pairs, so no triple term is required.
function lens(r, s, d) {
  if (d >= r + s) return 0
  if (d <= Math.abs(r - s)) return area(Math.min(r, s))
  const x = (r * r - s * s + d * d) / (2 * d)
  const h = Math.sqrt(r * r - x * x)
  return r * r * Math.atan2(h, x) + s * s * Math.atan2(h, d - x) - d * h
}

function disk(x, y, r, bulge = 1, vertical = false) {
  const vertices = [-r, r].map(t => ({
    point: [x + (vertical ? 0 : t), y + (vertical ? t : 0), 0], bulge,
  }))
  return { closed: true, vertices }
}

function reference(kind, circle, step) {
  if (kind === 'annulus' || kind === 'deep') {
    // Erode three concentric shells with eccentric holes. The three
    // tangencies happen simultaneously on alternating sides of the center.
    const shells = kind === 'deep' ? [[40, 5], [23, -5], [10, 5]] : [[20, 10]]
    const initial = shells.flatMap(([r, x]) => [
      circle(0, r + 1), circle(x, r - Math.abs(x) - 1, -1, true),
    ])
    const expected = shells.reduce((sum, [r, x]) => sum + area(r + step)
      - lens(r + step, r - Math.abs(x) - step, Math.abs(x)), 0)
    return { initial, first: -1, expected, outer: shells.length, holes: step > 0 ? shells.length : 0 }
  }
  const first = kind === 'holes' ? -1 : 1
  const radii = kind === 'chain' ? [5, 10, 15, 5, 10, 5] : [5, 10]
  const delta = first * step
  let center = -20
  const initial = radii.map((r, i) => {
    if (i) center += radii[i - 1] + r
    return circle(center, r - 1, first, i % 2 === 1)
  })
  const union = radii.reduce((sum, r, i) => sum + area(r + delta)
    - (i ? lens(r + delta, radii[i - 1] + delta, r + radii[i - 1]) : 0), 0)
  const count = delta > 0 ? 1 : radii.length
  if (kind === 'holes') {
    initial.unshift(circle(0, 71))
    return { initial, first, expected: area(70 + step) - union, outer: 1, holes: count }
  }
  if (kind === 'islands') {
    initial.unshift(circle(0, 100), circle(0, 71, -1))
    return { initial, first, expected: area(101 + step) - area(70 - step) + union, outer: 1 + count, holes: 1 }
  }
  return { initial, first, expected: union, outer: count, holes: 0 }
}

for (const kind of ['siblings', 'holes', 'annulus', 'deep', 'chain', 'islands']) {
  for (const origin of [0, 99000000]) {
    test(`offset through disk contact, ${kind}, origin ${origin}`, async () => {
      for (const [u, v] of [[1, 0], [0, 1], [0.6, 0.8], [-0.8, 0.6]]) {
        for (const reverse of [false, true]) for (const vertical of [false, true]) {
          const circle = (t, r, sign = 1, flip = false) =>
            disk(origin + u * t, -origin + v * t, r, sign, vertical !== flip)
          for (const step of [-1, -0.5, 0.25, 1]) {
            const { initial, first, expected, outer, holes } = reference(kind, circle, step)
            if (reverse) initial.reverse()
            const { geometry, steps } = await computePlanarContourSequence({
              initial, steps: [offset(first), offset(step)], tolerance: 1e-7,
            })
            assert.equal(steps[0].resultCount, initial.length)
            assert.equal(geometry.contours.length, outer + holes)
            assert.equal(geometry.contours.filter(ring => ring.hole).length, holes)
            assert.deepEqual(extraArcContacts(geometry.contours), [])
            const integral = geometry.contours.reduce((sum, ring) => sum + measuredArea(ring.vertices), 0)
            const limit = origin ? 2e-6 : 1e-9
            assert.ok(Math.abs(integral - expected) < limit, `integrated area ${integral} vs ${expected}`)
            assert.ok(Math.abs(geometry.area - expected) < limit, 'reported area')
          }
        }
      }
    })
  }
}

test('disk contacts do not relax crossing, winding, coincidence or strict zero probes', async () => {
  const base = disk(0, 0, 5)
  const op = (other, distance) => computePlanarContours({
    ...offset(distance), contours: [base, other], tolerance: 1e-7,
  })
  for (const d of [-1, 1]) {
    await assert.rejects(op(disk(10 - 2 ** -47, 0, 5), d), /intersect|overlap/)
    await assert.rejects(op(disk(0, 0, 5, -1, true), d), /intersect|overlap/)
    await assert.rejects(op(disk(3, 0, 2), d), /CCW/)
    await assert.rejects(op(disk(7, 0, 2, -1), d), /CCW/)
  }
  for (const d of [0, -0]) await assert.rejects(op(disk(10, 0, 5), d), /nonzero/)
})
