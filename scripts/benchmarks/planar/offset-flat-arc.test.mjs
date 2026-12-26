import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-7
const halfWidth = 1024
const height = 1 / 8
const bulge = -(2 ** -15)
const sagitta = -bulge * halfWidth
const slope = height / halfWidth
const limit = (height - sagitta) / 2

function inset(d) {
  const vertices = [
    { point: [-halfWidth, 0, 0], bulge },
    { point: [halfWidth, 0, 0], bulge: 0 },
    { point: [0, height, 0], bulge: 0 },
  ]
  return computePlanarContours({
    operation: 'offset',
    contours: [{ closed: true, vertices }],
    distance: -d,
    tolerance,
  })
}

// The arc lies above both chords from its midpoint to the endpoints.
// Vertical thickness is at most (height - sagitta) * (1 - |x| / halfWidth).
// A disk of diameter 2d needs that much thickness through its center.
// Even at equality only x = 0 is possible, so no positive area survives.
for (const [label, d] of [
  ['above', limit + 2 ** -32],
  ['at', limit],
]) {
  test(`offset flat arc is empty ${label} the thickness bound`, async () => {
    const out = await inset(d)
    assert.deepEqual([out.contours.length, out.area], [0, 0], `spurious face at d=${d}`)
  })
}

test('offset flat arc retains the face with positive clearance', async () => {
  const d = limit - 2 ** -15
  const normal = Math.hypot(1, slope)
  // At (0, y) the nearest arc point is its midpoint. The two infinite
  // lines give a lower bound on the distance to the finite sides.
  const y = (height + sagitta) / 2
  const clearance = Math.min(y - sagitta, (height - y) / normal) - d
  assert.ok(clearance > 300 * tolerance)

  const out = await inset(d)
  assert.equal(out.contours.length, 1)
  const [{ closed, hole, area, vertices }] = out.contours
  assert.ok(closed && !hole && vertices.length === 3)
  const i = vertices.findIndex((v) => v.bulge < 0)
  assert.ok(i >= 0, 'expected the inward circular arc')
  const a = vertices[i]
  const b = vertices[(i + 1) % 3]
  const tip = vertices[(i + 2) % 3]
  assert.ok(b.bulge === 0 && tip.bulge === 0 && a.point[0] < 0 && b.point[0] > 0)
  const arcY = (a.point[1] + b.point[1] - a.bulge * (b.point[0] - a.point[0])) / 2
  const top = height - d * normal
  assert.ok(Math.abs(arcY - (sagitta + d)) <= tolerance, 'offset arc midpoint')
  assert.ok(Math.hypot(tip.point[0], tip.point[1] - top) <= tolerance, 'offset apex')

  // The triangle above the horizontal tangent fits inside the inset.
  // Allow one writeback tolerance on each of its two height limits.
  const rise = top - (sagitta + d) - 2 * tolerance
  assert.ok(area >= rise ** 2 / slope, 'missing part of the surviving face')
  assert.equal(out.area, area)
})

function nearHalfTurnInset(w, h, k, d) {
  const vertices = [
    { point: [-w, 0, 0], bulge: -k },
    { point: [w, 0, 0], bulge: 0 },
    { point: [0, h, 0], bulge: 0 },
  ]
  return computePlanarContours({
    operation: 'offset',
    contours: [{ closed: true, vertices }],
    distance: -d,
    tolerance,
  })
}

test('offset near half turn at half-width 3 exceeds the maximum thickness', async () => {
  const w = 3
  const h = 3 * 2 ** -22
  const k = 15 * 2 ** -27
  const d = 51 * 2 ** -28 + 2 ** -32
  // The two half-chords of the arc bound the vertical thickness from above.
  assert.equal(2 * d - (h - w * k), 2 ** -31)
  const out = await nearHalfTurnInset(w, h, k, d)
  assert.deepEqual([out.contours.length, out.area], [0, 0], 'spurious face beyond extinction')
})

test('offset near half turn at half-width 1 retains a writable face', async () => {
  const w = 1
  const h = 2 ** -14
  const k = 15 * 2 ** -19
  const d = 17 * 2 ** -20 - 2 ** -25
  const m = h / w
  // Above y = w*k + d the disk clears the entire arc. The inset sides
  // meet at y = h - d*sqrt(1+m²). Bound the root by 1 + m²/2 to obtain
  // an inscribed triangle with a strictly positive dyadic height.
  const rise = h - w * k - 2 * d - (d * m * m) / 2
  const minArea = rise ** 2 / m
  assert.ok(rise > 0 && rise / m > tolerance && minArea > tolerance ** 2)

  const out = await nearHalfTurnInset(w, h, k, d)
  assert.equal(out.contours.length, 1, 'lost the surviving face')
  const [face] = out.contours
  assert.ok(face.closed && !face.hole && face.vertices.some((v) => v.bulge < 0))
  assert.ok(face.area >= minArea, 'area below the inscribed triangle')
  assert.equal(out.area, face.area)
})

test('offset near half turn at half-width 3 vanishes below the thickness bound', async () => {
  const w = 3
  const h = 87 * 2 ** -26
  const k = 87 * 2 ** -29
  const d = 435 * 2 ** -30 - 2 ** -67

  // The half-chords require a disk center to satisfy y >= k*(w-|x|) + d.
  // The sloping sides require y <= h - m*|x| - d*sqrt(1+m²), m = h/w.
  // Since m > k, even the best location x = 0 needs A-d >= d*sqrt(1+m²)
  // with A = h-w*k. Lift all inputs exactly before squaring and clearing w².
  const unit = 1n << 67n
  const lift = (x) => BigInt(x * Number(unit))
  const A = lift(h) - BigInt(w) * lift(k)
  const D = lift(d)
  assert.equal(A - 2n * D, 2n, 'diameter is strictly below the vertical thickness bound')
  assert.ok(A * (A - 2n * D) * lift(w) ** 2n < (D * lift(h)) ** 2n, 'no disk of radius d fits')

  const out = await nearHalfTurnInset(w, h, k, d)
  assert.deepEqual([out.contours.length, out.area], [0, 0], 'spurious face past exact extinction')
})

// Consecutive positive binary64 distances straddle extinction for this arc.
const lastLive = 0x3e9b2ffffffffe9an
for (const [bits, label] of [
  [lastLive, 'refuses the last surviving face below tolerance'],
  [lastLive + 1n, 'returns empty at the next distance'],
]) {
  test(`offset near half turn at half-width 3 ${label}`, async () => {
    const w = 3
    const h = 87 * 2 ** -26
    const k = 87 * 2 ** -29
    const view = new DataView(new ArrayBuffer(8))
    view.setBigUint64(0, bits)
    const d = view.getFloat64(0)

    // At x = 0 the available height is G = A - d - d*sqrt(1+m²),
    // where A = h-w*k and m = h/w. The half-chords and sloping sides
    // bound it by G - (m-k)*|x| elsewhere. Lift even the tolerance exactly.
    const unit = 1n << 80n
    const lift = (x) => BigInt(x * Number(unit))
    const K = lift(k)
    const M = lift(h / w)
    const A = lift(h) - BigInt(w) * K
    const D = lift(d)
    assert.equal(BigInt(w) * M, lift(h))
    assert.ok(A > D && K < M && M < unit)
    // N / unit^4 = G * (A - d + d*sqrt(1+m²)) in unscaled units.
    const N = A * (A - 2n * D) * unit ** 2n - (D * M) ** 2n
    if (bits === lastLive) {
      assert.ok(N > 0n, 'strictly positive clearance at the arc midpoint')
      // |x| <= X = G/(m-k). The inset fits in the triangle cut from the
      // two sloping sides at depth m*X. Its diameter is 2X since m < 1.
      // The conjugate factor is at least A, giving this strict upper bound.
      assert.ok(2n * N < A * (M - K) * lift(tolerance) * unit, 'diameter below tolerance')
      await assert.rejects(nearHalfTurnInset(w, h, k, d), {
        name: 'KJValidationError',
        details: { status: 'refused', code: 'validation_failed' },
      })
    } else {
      assert.ok(N < 0n, 'no disk fits at the immediate successor')
      const out = await nearHalfTurnInset(w, h, k, d)
      assert.deepEqual([out.contours.length, out.area], [0, 0])
    }
  })
}
