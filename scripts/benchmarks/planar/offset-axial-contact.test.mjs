import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const circle = (x, y, r, bulge) => ({
  closed: true,
  vertices: [-r, r].map((dx) => ({ point: [x + dx, y, 0], bulge })),
})

function input(sign, pair) {
  if (pair) return [circle(-6, 0, 4, 1), circle(6, 0, 4, 1)]
  const contours = [circle(0, 0, 50, -sign)]
  if (sign > 0) contours.unshift(circle(0, 0, 100, 1))
  for (const x of [-6, 6]) {
    for (const y of [-8, 8]) {
      contours.push(circle(x, y, 4, sign), circle(x, y, 3, -sign), circle(x, y, 1, sign))
    }
  }
  return contours
}

// The axial coordinate of a native arc has positive denominator and numerator
// A(1-t)^2 + M(1-t)t + B*t^2. Lift the emitted binary64 values exactly.
// BigInt rejects a nonintegral scaled value instead of rounding it onto the grid.
const scale = 1n << 128n
const lift = (value) => BigInt(value * Number(scale))

function section(vertices, axis) {
  const sides = new Set()
  const cuts = []
  for (const [i, { point: p, bulge }] of vertices.entries()) {
    const q = vertices[(i + 1) % vertices.length].point
    const a = lift(p[axis])
    const b = lift(q[axis])
    const u = lift(p[1 - axis])
    const v = lift(q[1 - axis])
    const k = lift(axis === 0 ? bulge : -bulge)
    const m = (a + b) * (scale * scale - k * k) + 2n * k * scale * (v - u)

    // After overlap the two exposed arcs meet at a corner on the axis.
    // A smooth arc may touch the axis internally, but cannot cross it.
    assert.ok(a * b >= 0n, 'arc straddles the axis away from a corner')
    const side = (a || b || m) > 0n ? 1 : -1
    sides.add(side)
    if (a === 0n) cuts.push(p[1 - axis])
    if (BigInt(side) * m >= 0n) continue
    const disc = m * m - 4n * a * b * (scale * scale + k * k) ** 2n
    assert.ok(disc <= 0n, 'arc crosses the axis between its endpoints')
    if (disc === 0n) {
      // At a double root the transverse coordinate equals the circle center's.
      // All exact tangencies in this family occur at integer sites.
      const num = 2n * k * scale * (u + v) + (b - a) * (scale * scale - k * k)
      const den = 4n * k * scale * scale
      assert.equal(num % den, 0n, 'off-site tangency')
      cuts.push(Number(num / den))
    }
  }
  return { side: sides.size === 1 ? [...sides][0] : 0, cuts: cuts.sort((a, b) => a - b) }
}

// Factor r^2 - a^2 before adding 4 to d, which can round both neighbors
// of a transition to the same radius as the exact tangent.
function halfChord(d, a) {
  return Math.sqrt(Math.max(0, d - (a - 4)) * (d + 4 + a))
}

function reference(d, sign, pair) {
  const disk = (r) => Math.PI * r * r
  const r = 4 + d
  const cap = (a) => {
    const theta = 2 * Math.atan2(halfChord(d, a), a)
    return (r * r * (theta - Math.sin(theta))) / 2
  }
  // The nested bands have vanished by d=1. Each disk contributes its
  // quadrant up to the two bisectors. No diagonal pair overlaps here.
  const union = (pair ? 2 : 4) * (disk(r) - cap(6) - cap(8))
  const frames = pair ? [] : [-sign * disk(50 - d)]
  if (!pair && sign > 0) frames.unshift(disk(100 + d))
  if (d <= 4) {
    const count = (pair ? 1 : 2) * (d <= 2 ? 2 : 1)
    return { frames, fronts: Array(count).fill((sign * union) / count) }
  }
  const x = 6 - halfChord(d, 8)
  const y = 8 - halfChord(d, 6)
  const theta = 2 * Math.asin(Math.hypot(x, y) / (2 * r))
  const pocket = 2 * (x * y - r * r * (theta - Math.sin(theta)))
  return { frames, fronts: [sign * (union + pocket), -sign * pocket] }
}

function checkAreas({ contours, area }, { frames, fronts }) {
  const expected = [...frames, ...fronts]
  const holes = expected.filter((a) => a < 0).length
  const actual = contours.filter((ring) => ring.hole).length
  assert.deepEqual(
    [contours.length - actual, actual],
    [expected.length - holes, holes],
    'shells/holes',
  )
  const rings = [...contours].sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
  let total = 0
  for (const [i, ring] of rings.entries()) {
    assert.ok(
      ring.closed && ring.vertices.every((v) => Number.isFinite(v.bulge) && v.bulge !== 0),
      'expected closed native arcs',
    )
    assert.equal(ring.hole, expected[i] < 0, 'ring role')
    const measured = measuredArea(ring.vertices)
    assert.ok(Math.abs(ring.area - expected[i]) <= 1e-7, `reported ring area ${i}`)
    assert.ok(Math.abs(measured - expected[i]) <= 1e-7, `integrated ring area ${i}`)
    total += measured
  }
  const filled = expected.reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(area - filled) <= 1e-7, 'reported filled area')
  assert.ok(Math.abs(total - filled) <= 1e-7, 'integrated filled area')
  return rings.slice(frames.length)
}

function checkContacts(rings, pair, critical, d, tolerance) {
  const axis = critical === 2 ? 0 : 1
  const rows = axis === 0 && !pair ? [-8, 8] : [0]
  const occupied = []
  for (const [i, { vertices }] of rings.entries()) {
    const { side, cuts } = section(vertices, axis)
    let row = 0
    if (rows.length === 2) {
      const vertical = section(vertices, 1)
      assert.deepEqual(vertical.cuts, [], 'rows must stay strictly separated')
      row = 8 * vertical.side
    }
    occupied.push([row, side])
    if (d < critical) {
      assert.deepEqual(cuts, [], 'positive gap lost before tangency')
    } else if (d === critical) {
      assert.deepEqual(cuts, axis === 0 ? [row] : [-6, 6], 'exact contact sites')
    } else {
      const h = halfChord(d, critical + 4)
      // At 4+ the larger loop passes outside both centers, the pocket inside.
      const span = axis === 0 ? h : 6 + (i === 0 ? h : -h)
      assert.equal(cuts.length, 2, 'two exposed intersections per loop')
      for (const [j, expected] of [row - span, row + span].entries()) {
        assert.ok(
          Math.abs(cuts[j] - expected) <= Math.min(tolerance, h * 1e-6),
          `axis intersection ${cuts[j]} vs ${expected}`,
        )
      }
    }
  }
  // Point contacts preserve separate simple loops. Positive overlap joins
  // each row at 2+, then produces an outer boundary and a pocket at 4+.
  const sides = d <= critical ? [-1, 1] : axis === 0 ? [0] : [0, 0]
  const wanted = rows.flatMap((row) => sides.map((side) => [row, side]))
  assert.deepEqual(occupied.sort(), wanted.sort(), 'fronts on the two sides of the axis')
}

for (const tolerance of [1e-7, 1e-9]) {
  for (const [label, sign, pair] of [
    ['nested erode', -1, false],
    ['nested dilate', 1, false],
    ['two disks', 1, true],
  ]) {
    for (const critical of pair ? [2] : [2, 4]) {
      // At a power of two, the predecessor is half as far as the successor.
      const step = critical * Number.EPSILON
      for (const d of [critical - step / 2, critical, critical + step]) {
        test(`offset axial contact ${label} d=${d} tolerance=${tolerance}`, async () => {
          const out = await computePlanarContours({
            operation: 'offset',
            contours: input(sign, pair),
            distance: sign * d,
            tolerance,
          })
          const rings = checkAreas(out, reference(d, sign, pair))
          checkContacts(rings, pair, critical, d, tolerance)
        })
      }
    }
  }
}

for (const sign of [-1, 1]) {
  const direction = sign < 0 ? 'erode' : 'dilate'
  const tolerance = 1e-7
  for (const critical of [2, 4]) {
    const step = critical * Number.EPSILON
    // Exact tangencies share boundary points and cannot be offset again.
    for (const d of [critical - step / 2, critical + step]) {
      test(`offset axial chain nested ${direction} d=${d} then 0.5`, async () => {
        const first = await computePlanarContours({
          operation: 'offset',
          contours: input(sign, false),
          distance: sign * d,
          tolerance,
        })
        const rings = checkAreas(first, reference(d, sign, false))
        checkContacts(rings, false, critical, d, tolerance)

        const second = await computePlanarContours({
          operation: 'offset',
          contours: first.contours.map(({ vertices }) => ({ closed: true, vertices })),
          distance: sign * 0.5,
          tolerance,
        })
        // Same-sign offsets compose. Derive the final rings from the original disks.
        checkAreas(second, reference(d + 0.5, sign, false))
      })
    }
  }
}
