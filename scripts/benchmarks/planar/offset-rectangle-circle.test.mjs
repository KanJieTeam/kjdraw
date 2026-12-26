import assert from 'node:assert/strict'
import test from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const offset = (contours, distance, tolerance = 1e-7) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })
const ring = rows => ({
  closed: true,
  vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
})
const box = (w, h) => ring([[-w, -h], [w, -h], [w, h], [-w, h]])
const disk = (x, r, sign = -1, vertical = false) =>
  ring([-r, r].map(t => vertical ? [x, t, sign] : [x + t, 0, sign]))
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

for (const height of [8, 11]) {
  for (const island of [false, true]) {
    test(`line and disk contact after inset, height ${height}, island ${island}`, async () => {
      for (const turn of [0, 1, 2, 3]) {
        for (const vertical of [false, true]) {
          for (const shift of [0, 2 ** 24]) {
            const source = [box(8, height), disk(3, 3, -1, vertical)]
            if (island) source.push(disk(3, 2, 1, vertical))
            if (shift) source.reverse()
            const initial = source.map(p => move(p, turn, shift, shift !== 0))
            const first = await offset(initial, -1)
            const hole = first.contours.find(c => c.hole)
            assert.deepEqual(hole.vertices.map(v => v.bulge), [-1, -1])
            const h = 2 * (height - 1)
            checkAreas(first, [14 * h, -16 * Math.PI, ...(island ? [Math.PI] : [])], 1e-10)
            const next = first.contours.map(input)
            // The exterior gains a half-unit strip on four sides and four quarter disks.
            const grown = await offset(next, 0.5)
            checkAreas(grown, [14 * h + 14 + h + Math.PI / 4, -12.25 * Math.PI,
              ...(island ? [2.25 * Math.PI] : [])], 1e-10)
            // The inset clips a single cap. Half its chord is sqrt(4.5^2 - 3.5^2).
            const cap = 4.5 ** 2 * Math.acos(3.5 / 4.5) - 3.5 * Math.sqrt(8)
            const clipped = await offset(next, -0.5)
            checkAreas(clipped, [13 * (h - 1) - 4.5 ** 2 * Math.PI + cap,
              ...(island ? [Math.PI / 4] : [])], shift ? 2e-7 : 1e-10)
            const shell = clipped.contours.find(c => c.vertices.length > 2)
            assert.ok(shell.vertices.some(v => v.bulge < 0))
          }
        }
      }
    })
  }
}

test('offset produces exact semicircles at the first contact between sibling holes', async () => {
  const out = await offset([box(10, 8), disk(-3, 2), disk(3, 2)], -1)
  checkAreas(out, [252, -9 * Math.PI, -9 * Math.PI], 1e-10)
  for (const c of out.contours.filter(c => c.hole)) {
    assert.deepEqual(c.vertices.map(v => v.bulge), [-1, -1])
  }
  const next = out.contours.map(input)
  const overlap = 2 * (3.5 ** 2 * Math.acos(3 / 3.5) - 3 * Math.sqrt(3.5 ** 2 - 9))
  checkAreas(await offset(next, -0.5), [221, overlap - 24.5 * Math.PI], 1e-10)
  checkAreas(await offset(next, 0.5), [284 + Math.PI / 4, -6.25 * Math.PI, -6.25 * Math.PI], 1e-10)
})

test('only a verified moving contact can continue past the rectangle', async () => {
  for (const d of [-0.5, 0.5]) {
    for (const hole of [disk(3, 4 + 2 ** -50), disk(3, 4.2), disk(3, 4 + 2 ** -50, -1, true)]) {
      await assert.rejects(offset([box(7, 7), hole], d), /overlap|intersect|translation/)
      await assert.rejects(offset([hole, box(7, 7)], d), /overlap|intersect|translation/)
    }
    await assert.rejects(offset([box(7, 7), disk(3, 4, 1)], d), /CCW/)
  }
  await assert.rejects(offset([box(7, 7), disk(3, 4)], 0), /nonzero/)
})
