import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const k = Math.SQRT2 - 1
const rows = [
  [0, -1, -k],
  [-1, 0, -k],
  [0, 1, -k],
  [1, 0, 0],
  [2, 1.5, 0],
  [-1.5, 1.5, 0],
  [-1.5, -2, 0],
]
const tolerance = 1e-9
const ring = (points) => ({
  closed: true,
  vertices: points.map(([x, y, bulge]) => ({ point: [x, y, 0], bulge })),
})
function source(hole) {
  if (!hole) return [ring(rows)]
  const reversed = rows.map(([x, y], i) => [x, y, -rows.at(i - 1)[2]]).reverse()
  return [
    ring([
      [-16, 0, 1],
      [16, 0, 1],
    ]),
    ring(reversed),
  ]
}

// The three actual centers are (-h,-h), (-h,h), (h,h). Evaluate the
// cancellation in k²+2k-1 exactly before converting the residual to Number.
const unit = 1n << 160n
const lift = (x) => BigInt(x * Number(unit))
const b = lift(k)
const h = Number(b * b + 2n * b * unit - unit * unit) / Number(4n * b * unit)
const radius = Math.hypot(1 - h, h)

function reference(d) {
  // The normal feet lie on the finite arcs. At d=1/4, R > 1-h,
  // so both expanded branches already cover the seam on the wall.
  const gap = 0.5 - 2 * d - h ** 2 / (radius + (1 - h))
  assert.ok(h > 0 && (d < 0.25 ? gap > 0 : gap < 0))
  return gap > 0 ? null : h + Math.sqrt(-gap * (radius + 1.5 - h))
}

// Test the entire finite arc against its wall. Its signed clearance has
// numerator p(1-t)² + m*t*(1-t) + q*t², up to a positive scale.
function checkArcs(vertices, axis, wall, open) {
  const side = axis === 0 ? -1n : 1n
  const clearance = (p) => side * (lift(wall) - lift(p[axis]))
  for (const [i, { point, bulge }] of vertices.entries()) {
    if (!bulge) continue
    const next = vertices[(i + 1) % vertices.length].point
    const p = clearance(point)
    const q = clearance(next)
    const a = lift(bulge)
    const delta = lift(next[1 - axis]) - lift(point[1 - axis])
    const m = (p + q) * (unit ** 2n - a * a) + 2n * a * unit * delta
    assert.ok(open ? p > 0n && q > 0n : p * q === 0n && p + q > 0n, 'wall clearance')
    assert.ok(m >= 0n || m * m < 4n * p * q * (unit ** 2n + a * a) ** 2n, 'arc crosses wall')
  }
}

function checkSeam(faces, axis, d, tip) {
  const wall = (axis === 0 ? -1 : 1) * (1.5 - d)
  const cuts = []
  for (const { vertices } of faces) {
    for (const [i, { point: p, bulge }] of vertices.entries()) {
      const q = vertices[(i + 1) % vertices.length].point
      if (bulge || p[axis] !== q[axis] || Math.abs(p[axis] - wall) > 2e-15) continue
      checkArcs(vertices, axis, p[axis], tip === null)
      const [a, b] = [p[1 - axis], q[1 - axis]].sort((x, y) => Math.abs(x) - Math.abs(y))
      if (tip === null) assert.ok(a * b < 0, 'continuous wall spans the seam')
      else assert.ok(a * b > 0, 'wall stops before the seam')
      cuts.push(a)
    }
  }
  assert.equal(cuts.length, tip === null ? 1 : 2)
  if (tip === null) return
  const [lo, hi] = cuts.sort((a, b) => a - b)
  assert.ok(lo < 0 && hi > 0, 'strictly separated tips')
  for (const x of [-lo, hi]) {
    assert.ok(Math.abs(x - tip) <= Number.EPSILON, `axis ${axis} tip ${x} vs ${tip}`)
  }
}

for (const hole of [false, true]) {
  for (const d of [0.25 - 2 ** -55, 0.25, 0.25 + 2 ** -54]) {
    test(`double seam ${hole ? 'complement' : 'inset'} d=${d}`, async () => {
      const tip = reference(d)
      const q = { operation: 'offset', contours: source(hole), distance: hole ? d : -d, tolerance }
      const out = await computePlanarContours(q)
      const faces = out.contours.filter((c) => c.hole === hole)
      assert.equal(out.receipt.resultCount, out.contours.length)
      assert.equal(out.contours.length - faces.length, Number(hole), 'frame count')
      assert.equal(faces.length, tip === null ? 1 : 3, 'channel regions')
      for (const face of faces) {
        assert.ok(face.closed && (hole ? face.area < 0 : face.area > 0))
        assert.ok(
          face.vertices.some((v) => (hole ? v.bulge > 0 : v.bulge < 0)),
          'native arc',
        )
      }
      checkSeam(faces, 0, d, tip)
      checkSeam(faces, 1, d, tip)
    })
  }
}
