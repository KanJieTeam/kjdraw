import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const centers = { A: [0, 5], B: [0, -5], C: [8, 0], D: [6, 0] }
const probe = [0.5, 0]

function permutations(ids) {
  if (ids.length === 1) return [ids]
  return [...ids].flatMap((id) => permutations(ids.replace(id, '')).map((rest) => id + rest))
}

function disk(id) {
  const [x, y] = centers[id]
  return {
    closed: true,
    vertices: [-0.5, 0.5].map((dx) => ({ point: [x + dx, y, 0], bulge: 1 })),
  }
}

function reference(distance) {
  const r = 0.5 + distance
  const lens = (separation) => {
    const a = separation / 2
    if (a >= r) return 0
    const h = Math.sqrt((r - a) * (r + a))
    return 2 * (r * r * Math.atan2(h, a) - a * h)
  }
  // A and B meet only near x=0, outside D. Their overlaps with C lie
  // entirely in D because every point of A or B has x < 7, the CD bisector.
  const filled = 4 * Math.PI * r * r - lens(10) - 2 * lens(Math.sqrt(61)) - lens(2)
  if (r < 5) return { filled, hole: 0 }

  // The hole tips are (p, 0) on AB and (x, ±y) on AD and BD. Factor
  // r² - 25 to preserve the one-ULP change in radius at first contact.
  const p = Math.sqrt((r - 5) * (r + 5))
  const s = Math.sqrt((r * r) / 61 - 0.25)
  const x = 3 - 5 * s,
    y = 2.5 - 6 * s
  const segment = (chord) => {
    const theta = 2 * Math.asin(chord / (2 * r))
    return (r * r * (theta - Math.sin(theta))) / 2
  }
  const hole = (x - p) * y - 2 * segment(Math.hypot(x - p, y)) - segment(2 * y)
  return { filled, hole, p }
}

function checkArea(label, actual, expected) {
  assert.ok(Math.abs(actual - expected) <= 1e-9, `${label} area ${actual}, expected ${expected}`)
}

function checkRing({ closed, hole, area, vertices }, expected, winding) {
  const label = hole ? 'hole' : 'exterior'
  assert.equal(closed, true)
  checkArea(`reported ${label}`, area, expected)
  let integrated = 0
  let angle = 0
  for (const [i, { point, bulge: k }] of vertices.entries()) {
    assert.ok(Number.isFinite(k) && k > 0, 'positive circular arc')
    const next = vertices[(i + 1) % vertices.length].point
    const x = point[0] - probe[0],
      y = point[1] - probe[1]
    const u = next[0] - probe[0],
      v = next[1] - probe[1]
    const cross = x * v - y * u,
      dot = x * u + y * v
    // This is 2k times the probe's power in the supporting circle.
    // Outside that disk, the chord and arc give the same change in angle.
    assert.ok(2 * k * dot - (1 - k * k) * cross > 0, 'probe clear of the arc disk')
    angle += Math.atan2(cross, dot)
    const radius = (Math.hypot(u - x, v - y) * (1 + k * k)) / (4 * k)
    const theta = 4 * Math.atan(k)
    integrated += (cross + radius * radius * (theta - Math.sin(theta))) / 2
  }
  checkArea(`integrated ${label}`, integrated, expected)
  assert.ok(Math.abs(angle - winding * 2 * Math.PI) < 1e-10, `${label} winding at ${probe}`)
}

const orders = permutations('ABCD')
for (const side of [-1, 1]) {
  const distance = 4.5 + side * 2 ** -50
  const { filled, hole, p } = reference(distance)
  const enclosed = side > 0
  for (const tolerance of [1e-7, 1e-9]) {
    for (const order of orders) {
      test(`offset critical disks ${order} d=${distance} tol=${tolerance}`, async () => {
        const { contours, area } = await computePlanarContours({
          operation: 'offset',
          contours: [...order].map(disk),
          distance,
          tolerance,
        })
        const outer = contours.filter((ring) => !ring.hole)
        const holes = contours.filter((ring) => ring.hole)
        assert.equal(outer.length, 1, 'one exterior')
        assert.equal(holes.length, enclosed ? 1 : 0, 'hole count across AB contact')
        checkArea('filled', area, filled)
        checkRing(outer[0], filled + hole, enclosed ? 1 : 0)
        if (enclosed) {
          checkRing(holes[0], -hole, -1)
          for (const [ring, tip] of [
            [outer[0], -p],
            [holes[0], p],
          ]) {
            assert.ok(
              ring.vertices.some(
                ({ point: [x, y] }) => x * tip > 0 && Math.hypot(x - tip, y) <= tolerance,
              ),
              `missing AB tip at x=${tip}`,
            )
          }
        }
      })
    }
  }
}
