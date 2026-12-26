import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const d = 2 ** -13
const t = 2 ** -16
const h0 = 2 * d
const tolerance = 1e-9

function offset(h, hole) {
  const rows = [
    [-64 - t, -16 + t / 4, -(2 ** -27)],
    [-64, -16, -0.25],
    [64, -16, 0],
    [64, h, 0],
    [-128, h, -1 / 256],
  ]
  const vertices = rows.map(([x, y, bulge], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : bulge,
  }))
  if (hole) vertices.reverse()
  const contours = [{ closed: true, vertices }]
  if (hole) {
    contours.unshift({
      closed: true,
      vertices: [-256, 256].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
    })
  }
  return computePlanarContours({
    operation: 'offset',
    contours,
    distance: hole ? d : -d,
    tolerance,
  })
}

// Orient each edge as in the inset, with k the magnitude of its clockwise bulge.
function read({ vertices, area, closed, hole }, h) {
  assert.ok(closed && (hole ? area < 0 : area > 0))
  const edges = vertices.map(({ point, bulge }, i) => {
    const next = vertices[(i + 1) % vertices.length].point
    return hole ? { a: next, b: point, k: bulge } : { a: point, b: next, k: -bulge }
  })
  const wall = edges.find(({ a, b, k }) => !k && a[0] > b[0])
  assert.ok(wall, 'horizontal wall')
  assert.equal(wall.a[1], h - d)
  assert.equal(wall.b[1], h - d)
  const arcs = edges.filter(({ k }) => k !== 0)
  for (const { a, b, k } of arcs) {
    assert.ok(k > 0 && k < 1, 'clockwise minor arc')
    // Both endpoint tangents advance in x, so no arc can cross a tip's
    // vertical support line between vertices.
    assert.ok((b[0] - a[0]) * (1 - k * k) > 2 * k * Math.abs(b[1] - a[1]))
  }
  const main = arcs.find(({ k }) => k > 0.1)
  assert.ok(main, 'native arc facing the wall')
  const { a, b, k } = main
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  assert.ok(Math.abs((length * (1 + k * k)) / (4 * k) - (136 + d)) < tolerance)
  for (const [x, y] of [a, b]) {
    assert.ok(Math.abs(Math.hypot(x, y + 136) - (136 + d)) < tolerance)
  }
  return { wall, main, vertices, arcs }
}

// Recover the center and radius of the written arc without rounding away
// the opening. All coordinates and bulges here are exact on this binary grid.
function checkOpen({ wall, main, vertices, arcs }) {
  assert.equal(vertices.length, 4)
  assert.equal(arcs.length, 2)
  const unit = 1n << 128n
  const lift = (x) => BigInt(x * Number(unit))
  const [x, y] = main.a.map(lift)
  const [u, v] = main.b.map(lift)
  const dx = u - x
  const dy = v - y
  const k = lift(main.k)
  const den = 4n * k * unit
  const f = unit ** 2n - k ** 2n
  const cx = 2n * k * unit * (x + u) + f * dy
  assert.ok(x * den < cx && cx < u * den, 'arc spans its crown')
  assert.ok(lift(wall.b[0]) * den < cx && cx < lift(wall.a[0]) * den, 'foot inside wall')
  const height = 2n * k * unit * (2n * lift(wall.a[1]) - y - v) + f * dx
  const radius2 = (dx * dx + dy * dy) * (unit ** 2n + k ** 2n) ** 2n
  assert.ok(height > 0n && height ** 2n > radius2, 'strict positive written opening')
}

function checkSplit(parts, h) {
  const [left, right] = parts.sort((a, b) => a.wall.a[0] - b.wall.a[0])
  assert.deepEqual([left.arcs.length, right.arcs.length], [2, 1])
  assert.equal(left.vertices.length, 3)
  assert.equal(right.vertices.length, 3)
  assert.deepEqual(left.main.b, left.wall.a)
  assert.deepEqual(right.main.a, right.wall.b)
  const x = left.wall.a[0]
  const u = right.wall.b[0]
  assert.ok(x < 0 && u > 0, 'separated tips')
  assert.ok(left.vertices.every((v) => v.point[0] <= x))
  assert.ok(right.vertices.every((v) => v.point[0] >= u))
  // Circle (0,-136), R=136+d meets y=h-d. Factor the difference
  // of squares before adding the tiny wall displacement to 136.
  const span = 2 * Math.sqrt((h0 - h) * (272 + h))
  assert.ok(Math.abs((u - x) / span - 1) < 1e-6, `tip gap ${u - x} vs ${span}`)
  assert.ok(Math.abs((u + x) / 2) < span * 1e-6, 'tips centered on the circle axis')
}

for (const hole of [false, true]) {
  const direction = hole ? 'complement' : 'inset'
  // The binary64 step doubles at h0.
  for (const i of [-1, -2, -3, 1, 2]) {
    const h = h0 + i * 2 ** (i < 0 ? -65 : -64)
    test(`trim channel ${direction} ${i < 0 ? 'split' : 'open'} step=${i}`, async () => {
      const out = await offset(h, hole)
      const parts = out.contours.filter((c) => c.hole === hole).map((c) => read(c, h))
      assert.equal(out.contours.length, parts.length + Number(hole))
      assert.equal(parts.length, i < 0 ? 2 : 1)
      if (hole) {
        const frame = out.contours.find((c) => !c.hole)
        assert.ok(frame.closed && Math.abs(frame.area - Math.PI * (256 + d) ** 2) < tolerance)
      }
      if (i < 0) checkSplit(parts, h)
      else checkOpen(parts[0])
    })
  }

  test(`trim channel ${direction} refuses exact wall contact`, async () => {
    await assert.rejects(offset(h0, hole), (e) => {
      assert.ok(e instanceof KJValidationError && e.details?.status === 'refused')
      assert.match(e.message, /^Contour operation refused: .*wall contact/i)
      return true
    })
  })
}
