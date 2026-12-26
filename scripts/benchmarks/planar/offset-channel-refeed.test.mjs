import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const total = 1.25
const ring = (rows) => ({
  closed: true,
  vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
})

function source(delta, hole) {
  const corner = [-3, 4 - delta]
  if (!hole) return [ring([[-4.5, -4], [0, -4, -0.5], [0, 4], corner, [-4.5, 4]])]
  return [
    ring([
      [-16, 0, 1],
      [16, 0, 1],
    ]),
    ring([[0, 4, 0.5], [0, -4], [-4.5, -4], [-4.5, 4], corner]),
  ]
}

function parts({ contours }, hole, depth) {
  const targets = contours.filter((c) => c.hole === hole)
  assert.equal(contours.length, targets.length + Number(hole), 'frame count')
  if (hole) {
    const frame = contours.find((c) => !c.hole)
    assert.ok(frame.closed && Math.abs(frame.area - Math.PI * (16 + depth) ** 2) < 1e-10)
  }
  return targets.map(({ closed, vertices, area }) => {
    assert.ok(closed && (hole ? area < 0 : area > 0), 'oriented channel boundary')
    // The reflex join is much smaller than the channel arc. Read the
    // main arc bottom to top in either winding without changing the feed.
    const arcs = vertices.filter((v) => Math.abs(v.bulge) > 0.1)
    assert.equal(arcs.length, 1, 'one main arc per face')
    const [arc] = arcs
    const end = vertices[(vertices.indexOf(arc) + 1) % vertices.length]
    const [a, b] = hole ? [end.point, arc.point] : [arc.point, end.point]
    const k = hole ? arc.bulge : -arc.bulge
    assert.ok(k > 0 && k < 1)
    assert.ok((1 - k * k) * (b[1] - a[1]) > 2 * k * Math.abs(b[0] - a[0]), 'y-monotone arc')
    return { a, b, k, vertices }
  })
}

// Lift binary64 operands before subtracting. For the clockwise arc A->B
// of bulge -k, 4k(C-A) = 2k(B-A) - (1-k²)perp(B-A). Keep the common
// denominator so even a sub-ULP shift of the center survives the test.
const unit = 1n << 160n
const lift = (x) => BigInt(x * Number(unit))
const abs = (x) => (x < 0n ? -x : x)

function channel({ a, b, k, vertices }, depth) {
  const i = vertices.findIndex(({ point: [x, y], bulge }, j) => {
    const [u, v] = vertices[(j + 1) % vertices.length].point
    return !bulge && x === u && y * v < 0
  })
  assert.ok(i >= 0, 'vertical wall across the throat')
  const [wall, y] = vertices[i].point
  const v = vertices[(i + 1) % vertices.length].point[1]
  assert.ok(
    Math.min(y, v) < -2 && Math.max(y, v) > 2 && a[1] < -2 && b[1] > 2,
    'the wall and arc both span the throat',
  )
  assert.ok(Math.abs(wall - (depth - 4.5)) <= tolerance, 'offset wall')
  const [ax, ay, bx, by, K] = [a[0], a[1], b[0], b[1], k].map(lift)
  const q = 4n * K * unit
  const den = q * unit
  const factor = unit ** 2n - K ** 2n
  const cx = (q * (ax + bx)) / 2n + factor * (by - ay)
  const cy = (q * (ay + by)) / 2n - factor * (bx - ax)
  const r2 = ((by - ay) ** 2n + (bx - ax) ** 2n) * (unit ** 2n + K ** 2n) ** 2n
  const h = cx - q * lift(wall)
  assert.ok(h > 0n && h * h > r2, 'written channel must be strictly open')
  assert.ok(
    abs(cx - 3n * den) < q * lift(tolerance) && abs(cy) < q * lift(tolerance),
    'main center',
  )
  const radius = Math.sqrt(Number(r2)) / Number(den)
  assert.ok(Math.abs(radius - (5 + depth)) < tolerance, 'main radius')
  // Rationalize before converting the small residual to binary64.
  function gap(step) {
    const z = h - 2n * q * lift(step)
    assert.ok(z > 0n)
    return Number(z * z - r2) / Number(den * den) / (Number(z) / Number(den) + radius)
  }
  return { h, r2, cy, wall, q, gap }
}

// H is center-to-wall distance, R the radius of the returned arc.
// At step d the opening is H-R-2d. The squared half-separation is
// (R+d)²-(H-d)². Compare it to t² by testing t²+H(H-2d)-R²
// against 2dR, checking the sign before squaring.
function reference({ h, r2, cy, wall, q, gap }, step) {
  const d = q * lift(step)
  const power = (t) => {
    const lhs = t * t + h * (h - 2n * d) - r2
    return lhs < 0n ? lhs : lhs * lhs - 4n * d * d * r2
  }
  const sign = power(0n)
  return { sign, power, cy, q, x: wall + step, opening: gap(step) }
}

function checkNext(out, hole, { sign, power, cy, q, x, opening }, depth = total) {
  const faces = parts(out, hole, depth)
  assert.equal(faces.length, sign > 0n ? 1 : 2, `signed channel clearance ${opening}`)
  // Allow 16 coordinate ULPs at scale 4, well below the request tolerance.
  const slack = 2 ** -46
  if (sign > 0n) {
    const written = channel(faces[0], depth)
    assert.ok(Math.abs(written.gap(0) - opening) <= slack, 'written opening')
    return
  }
  const [lower, upper] = faces.sort((p, r) => p.a[1] - r.a[1])
  const lo = lower.b,
    hi = upper.a
  assert.ok(lower.a[1] < -2 && upper.b[1] > 2)
  assert.ok(
    lower.vertices.every((v) => v.point[1] <= lo[1]) &&
      upper.vertices.every((v) => v.point[1] >= hi[1]),
    'tips face each other',
  )
  for (const tip of [lo, hi]) assert.ok(Math.abs(tip[0] - x) <= slack, 'shifted wall')
  const low = q * lift(lo[1]),
    high = q * lift(hi[1])
  const error = q * lift(slack)
  assert.ok(abs(low + high - 2n * cy) <= 2n * error, 'tips straddle the projected center')
  if (sign === 0n) return assert.deepEqual(lo, hi, 'exact shared tip')
  assert.ok(high > low, `strict separation for clearance ${opening}`)
  // Bracket the true root with exact signs on either side of the
  // measured half-gap. No square root of a rounded discriminant.
  const half = (high - low) / 2n
  assert.ok(
    (half <= error || power(half - error) <= 0n) && power(half + error) >= 0n,
    `wrong projected separation ${hi[1] - lo[1]}`,
  )
}

for (const delta of [0.0625, 2 ** -25]) {
  for (const first of [0.625, 1, 0.25]) {
    for (const hole of [false, true]) {
      const next = total - first
      const label = hole ? 'shrink hole' : 'inset'
      test(`channel refeed ${label} delta=${delta} steps=${first}+${next}`, async () => {
        const offset = (contours, d) =>
          computePlanarContours({
            operation: 'offset',
            contours,
            distance: hole ? d : -d,
            tolerance,
          })
        const out = await offset(source(delta, hole), first)
        const initial = parts(out, hole, first)
        assert.equal(initial.length, 1)
        const target = reference(channel(initial[0], first), next)
        const feed = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        checkNext(await offset(feed, next), hole, target)
      })
    }
  }
}

// After the second writeback the two source midpoints differ in y.
// The exact wall normal can cross the arc without passing through
// its midpoint. The first two depths below straddle that crossing.
for (const hole of [false, true]) {
  for (const step of [2.6459063919922933e-17, 2.6459063919922936e-17, 2 ** -52, 1e-10]) {
    test(`third channel offset hole=${hole} depth=${step}`, async () => {
      const offset = (contours, d) =>
        computePlanarContours({
          operation: 'offset',
          tolerance,
          distance: hole ? d : -d,
          contours,
        })
      const feed = (out) => out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      const first = await offset(source(2 ** -25, hole), 0.625)
      const second = await offset(feed(first), 0.625)
      const before = parts(second, hole, total)
      assert.equal(before.length, 1)
      const target = reference(channel(before[0], total), step)
      assert.equal(target.sign > 0n, step === 2.6459063919922933e-17)
      checkNext(await offset(feed(second), step), hole, target, total + step)
    })
  }
}
