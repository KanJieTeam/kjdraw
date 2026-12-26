import assert from 'node:assert/strict'
import test from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const offset = (contours, d) => computePlanarContours({
  operation: 'offset', contours, distance: -d, tolerance: 1e-7,
})
const ring = rows => ({
  closed: true,
  vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
})
const input = ({ closed, vertices }) => ({ closed, vertices })
const box = (w, h) => ring([[-w, -h], [w, -h], [w, h], [-w, h]])
const disk = (x, y, r = 3, sign = -1) => ring([[x - r, y, sign], [x + r, y, sign]])

function frame(loops, quarter) {
  if (!quarter) return loops
  return loops.reverse().map(({ vertices }) =>
    ring(vertices.map(({ point: [x, y], bulge }) => [-y, x, bulge])))
}

function cap(r, d) {
  return r * r * Math.acos(d / r) - d * Math.sqrt(r * r - d * d)
}

// Adjacent centers are 8 apart. No diagonal pair intersects in this
// range and no pair overlap reaches a wall. Hence inclusion/exclusion
// stops after the lenses. Every grid cell leaves an independent island.
for (const [cols, rows] of [[2, 1], [3, 1], [4, 2], [5, 3]]) {
  for (const walls of [0, 2, 4]) {
    const pierce = walls > 0
    test(`simultaneous rectangular cuts: ${cols} by ${rows}, wall crossings ${walls}`, async () => {
      const w = 4 * (cols - 1) + (pierce ? 5 : 8)
      const h = 4 * (rows - 1) + (walls === 4 ? 5 : 8)
      const n = rows * cols
      const pairs = (cols - 1) * rows + (rows - 1) * cols
      // A wall punctured by two neighbors also cuts off a side pocket.
      const islands = (cols - 1) * (rows - 1) + (pierce ? 2 * (rows - 1) : 0)
      const openings = (pierce ? 2 * rows : 0) + (walls === 4 ? 2 * cols : 0)
      // Four open walls leave a pocket in each corner as well.
      const count = walls === 4 ? (cols + 1) * (rows + 1) : 2 + islands
      for (const rotated of [false, true]) {
        for (const steps of [[1.5], [1, 0.5], [1, 0.25, 0.25]]) {
          const source = [box(w, h)]
          for (let i = 0; i < cols; i++) {
            for (let j = 0; j < rows; j++) {
              source.push(disk(8 * i - 4 * (cols - 1), 8 * j - 4 * (rows - 1)))
            }
          }
          let contours = frame(source, rotated)
          let depth = 0
          for (const d of steps) {
            const out = await offset(contours, d)
            depth += d
            const r = 3 + depth
            const area = 4 * (w - depth) * (h - depth) - n * Math.PI * r * r
              + 2 * pairs * cap(r, 4) + openings * cap(r, 5 - depth)
            assert.ok(Math.abs(area - out.area) <= 1e-10, `${area} vs ${out.area}`)
            const holes = out.contours.filter(c => c.hole)
            if (depth === 1) {
              assert.equal(holes.length, n)
              for (const c of holes) assert.deepEqual(c.vertices.map(v => v.bulge), [-1, -1])
            } else {
              assert.equal(holes.length, pierce ? 0 : 1)
              assert.equal(out.contours.length, count)
            }
            contours = out.contours.map(input)
          }
        }
      }
    })
  }
}

test('the frame can open twice without consuming a separate merged hole', async () => {
  const contours = [box(19, 9), ...[-14, -4, 4, 14].map(x => disk(x, 0))]
  const first = await offset(contours, 1)
  const next = await offset(first.contours.map(input), 0.5)
  assert.equal(next.contours.length, 2)
  assert.equal(next.contours.filter(c => c.hole).length, 1)
  const area = 35 * 15 - 4 * Math.PI * 4.5 ** 2 + 2 * (cap(4.5, 3.5) + cap(4.5, 4))
  assert.ok(Math.abs(next.area - area) < 1e-10)
})

test('multi-front clipping never admits crossing or misoriented source rings', async () => {
  const outer = box(12, 8)
  for (const bad of [disk(9.125, 0), disk(5.875, 0), disk(0, 0), disk(8, 0, 3, 1)]) {
    await assert.rejects(offset([outer, disk(0, 0), bad], 1.5), /intersect|overlap|CCW/)
  }
})

test('corner pockets disappear exactly when the circle reaches the corner', async () => {
  const model = r => [box(9, 9), disk(-4, -4, r), disk(4, -4), disk(-4, 4), disk(4, 4)]
  const first = await offset(model(3), 1)
  for (const depth of [1.625, 1.686279296875, 1.6865234375, 1.75]) {
    const result = await offset(first.contours.map(input), depth - 1)
    const r = 3 + depth
    const g = 5 - depth
    const vanished = r * r > 2 * g * g
    // Integrate sqrt(r² - x²) - g from g to sqrt(r² - g²) to
    // remove the double-counted part of the two exterior caps.
    const corner = vanished
      ? r * r * (Math.acos(g / r) - Math.PI / 4) - g * (Math.sqrt(r * r - g * g) - g)
      : 0
    const area = 4 * (9 - depth) ** 2 - 4 * Math.PI * r * r
      + 8 * cap(r, 4) + 8 * cap(r, g) - 4 * corner
    assert.ok(Math.abs(area - result.area) < 1e-10)
    assert.equal(result.contours.length, vanished ? 5 : 9)
    assert.ok(result.contours.every(c => !c.hole))
  }
  // The smaller lower-left disk leaves precisely one corner.
  const mixed = await offset((await offset(model(2.625), 1)).contours.map(input), 0.75)
  assert.equal(mixed.contours.length, 6)
  const corners = mixed.contours.flatMap(c => c.vertices)
    .filter(({ point: [x, y] }) => Math.abs(x) === 7.25 && Math.abs(y) === 7.25)
  assert.deepEqual(corners.map(v => v.point), [[-7.25, -7.25, 0]])
})

// The witness points and diameters below are small integers. No
// tolerance or chord sampling is needed to check exact incidence.
function hasPoint(c, x, y) {
  return c.vertices.some(({ point: [a, b], bulge }, i, vertices) => {
    if (a === x && b === y) return true
    const [u, v] = vertices[(i + 1) % vertices.length].point
    if (!bulge) return a === u && a === x && (y - b) * (y - v) <= 0
    return bulge === -1 && [a, b, u, v].every(Number.isInteger)
      && (x - a) * (x - u) + (y - b) * (y - v) === 0
      && (u - a) * (y - b) - (v - b) * (x - a) >= 0
  })
}

test('a clipped hole keeps the exact oblique contact with its neighbor', async () => {
  for (const x of [4.5, 5, 5.5]) {
    const frame = ring([[-x, -16], [18, -16], [18, 16], [-x, 16]])
    for (const [u, v] of [[6, 8], [8, 6], [8, -6], [6, -8], [10, 0]]) {
      for (const reverse of [false, true]) {
        const contours = [frame, disk(0, 0, 4), disk(u, v, 4)]
        const result = await offset(reverse ? contours.reverse() : contours, 1)
        assert.equal(result.contours.length, 2)
        assert.ok(result.contours.every(c => hasPoint(c, u / 2, v / 2)))
      }
    }
  }
})

test('merged holes retain the contact on a wall or explicitly refuse the unrepresentable cut', async () => {
  const frame = ring([[-6, -16], [18, -16], [18, 16], [-6, 16]])
  const vertical = ring([[0, -4, -1], [0, 4, -1]])
  const merged = await offset([frame, vertical, disk(2, 8, 4)], 1)
  assert.equal(merged.contours.length, 2)
  assert.ok(merged.contours.every(c => hasPoint(c, -5, 0)))
  await assert.rejects(offset([frame, disk(0, 0, 4), disk(1, 8.5, 4)], 1),
    /cannot preserve a rectangular front contact/)
})
