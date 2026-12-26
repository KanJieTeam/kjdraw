import assert from 'node:assert/strict'
import test from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const offset = (contours, distance, tolerance = 1e-7) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })
const ring = rows => ({
  closed: true,
  vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
})
const input = ({ closed, vertices }) => ({ closed, vertices })
function move({ vertices }, turn, shift, reverse) {
  const rows = vertices.map(({ point: [x, y], bulge }) => {
    for (let i = 0; i < turn; i++) [x, y] = [-y, x]
    return [x + shift, y - shift, bulge]
  })
  if (reverse) rows.push(rows.shift())
  return ring(rows)
}
function checkAreas(out, expected, eps) {
  const areas = out.contours.map(c => {
    assert.ok(c.closed)
    assert.equal(c.hole, c.area < 0)
    return c.area
  }).sort((a, b) => a - b)
  assert.equal(areas.length, expected.length)
  expected.sort((a, b) => a - b).forEach((v, i) => {
    assert.ok(Math.abs(v - areas[i]) <= eps, `got ${areas[i]}, expected ${v}`)
  })
}

test('an external disk touches a straight side between rounded corners', async () => {
  for (const turn of [0, 1, 2, 3]) {
    for (const shift of [0, 2 ** 24]) {
      const source = [
        ring([[-6, -4], [0, -4], [0, 4], [-6, 4]]),
        ring([[2, 0, 1], [8, 0, 1]]),
      ]
      if (shift) source.reverse()
      const first = await offset(source.map(c => move(c, turn, shift, shift !== 0)), 1)
      checkAreas(first, [76 + Math.PI, 16 * Math.PI], 1e-10)
      const next = first.contours.map(input)
      checkAreas(await offset(next, -0.5), [62 + Math.PI / 4, 12.25 * Math.PI], 1e-10)
      const cap = 4.5 ** 2 * Math.acos(3.5 / 4.5) - 3.5 * Math.sqrt(8)
      checkAreas(await offset(next, 0.5), [90 + 22.5 * Math.PI - cap], shift ? 2e-7 : 1e-10)
    }
  }
})

test('one outside contact does not excuse crossings or incorrect winding', async () => {
  const t = Math.SQRT2 - 1
  const rounded = ring([[-6, -5], [0, -5, t], [1, -4], [1, 4, t], [0, 5], [-6, 5, t], [-7, 4], [-7, -4, t]])
  const secondHit = ring([[-6, -4], [1, -4], [1, 4], [6, 4], [6, 5], [-6, 5]])
  for (const d of [-0.5, 0.5]) {
    await assert.rejects(offset([rounded, ring([[0.99, 0, 1], [9, 0, 1]])], d), /intersect|overlap/)
    await assert.rejects(offset([secondHit, ring([[1, 0, 1], [11, 0, 1]])], d), /intersect|overlap|touch/)
    await assert.rejects(offset([rounded, ring([[1, 0, -1], [9, 0, -1]])], d), /touch|CCW/)
  }
})

test('the first contact preserves both semicircles for an eccentric follow-up', async () => {
  for (const h of [4, 6, 9]) for (const w of [5, 6]) {
    for (const y of [-0.25, 0, 0.25]) for (const r of [2, 3, 4]) {
      const first = await offset([
        ring([[-w, -h], [0, -h], [0, h], [-w, h]]),
        ring([[2, y, 1], [2 * r, y, 1]]),
      ], 1)
      const disk = first.contours.find(c => c.vertices.length === 2)
      assert.deepEqual(disk?.vertices.map(v => v.bulge), [1, 1])
      for (const d of [-0.5, -0.125, 0.125, 0.5]) {
        // The only overlap is a circular segment cut off by the shifted side.
        const radius = r + d
        const x = r - d
        const segment = d > 0
          ? radius ** 2 * Math.acos(x / radius) - x * Math.sqrt(radius ** 2 - x ** 2) : 0
        const box = 2 * w * h + (2 * w + 4 * h) * (1 + d) + Math.PI * (1 + d) ** 2
        const circle = Math.PI * radius ** 2
        const out = await offset(first.contours.map(input), d)
        checkAreas(out, d > 0 ? [box + circle - segment] : [box, circle], 1e-9)
      }
    }
  }
})
