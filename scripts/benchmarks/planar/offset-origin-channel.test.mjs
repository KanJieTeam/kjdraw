import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const originalExtent = 2 ** 28
const anchorExtent = originalExtent + 1
const halfUlpExtent = 2 ** 25 + 3
const controlExtent = 2 ** 23
const left = 2 ** -27
const top = 1 + 2 ** -21
const tolerance = 2 ** -19
const ulp = 2 ** -51
const delta = 2 ** -29

// Count in units of the spacing at right. At gap = -delta both smaller
// frames preserve every source coordinate. Only the larger of those two
// frames loses half a local ULP when the right wall moves left by one.
function checkFrame(extent, right, gap) {
  const mid = (extent + left) / 2
  const ticks = (x) => BigInt(x / ulp)
  const residual = (x) => ticks(x) - ticks(mid) - ticks(x - mid)
  if (extent === anchorExtent) {
    // Zero exceeds the normal-axis budget and the midpoint loses the left wall.
    // The lower end of the feasible interval preserves both unit displacements.
    const limit = tolerance / (32 * Number.EPSILON)
    const anchor = extent - limit
    assert.equal(anchor, 1)
    assert.notEqual(residual(left), 0n)
    for (const x of [left, right, extent, left + 1, right - 1, extent - 1]) {
      const local = x - anchor
      assert.ok(Math.abs(local) <= limit)
      assert.equal(ticks(local), ticks(x) - ticks(anchor))
      assert.equal(local + anchor, x)
    }
    assert.equal(right - anchor - 1 - (left - anchor + 1), gap)
    return
  }
  assert.equal(2n * ticks(mid), ticks(extent) + ticks(left))
  assert.equal(residual(left), 0n)
  assert.equal(residual(extent), 0n)
  const step = Math.abs(gap) <= ulp ? gap : gap + (gap < 0 ? delta : -delta)
  assert.equal(residual(right), ticks(step), 'source right wall')
  if (gap === -delta) {
    assert.equal(residual(right - 1), extent === halfUlpExtent ? ticks(delta) : 0n)

    // With the opposite wall as origin the three source abscissas are
    // 0, 2 - delta and (extent * 2^27 - 1) * 2^-27 (at most 53 bits).
    // The unit insets land exactly at 1 and 1 - delta on the same axis.
    for (const x of [left, right, extent, left + 1, right - 1]) {
      const local = x - left
      assert.equal(ticks(local), ticks(x) - ticks(left), 'exact wall-relative coordinate')
      assert.equal(local + left, x, 'exact return to source frame')
    }
    assert.equal(right - left - 1, 1 - delta)
  } else if (gap === delta) {
    // The opposite tie rounds the inset right wall outwards by delta.
    assert.equal(residual(right - 1), extent === halfUlpExtent ? -ticks(delta) : 0n)
  }
}

function source(extent, gap, start, rotated) {
  const right = left + 2 + gap
  assert.equal(right - left - 2, gap)
  if (extent !== originalExtent) checkFrame(extent, right, gap)
  const rows = [
    [left, -extent, 0],
    [extent, -extent, -0.25],
    [extent, -1, 0],
    [right, -1, 0],
    [right, top, 0],
    [extent, top, 0],
    [extent, extent, 0],
    [left, extent, 0],
  ]
  const vertices = rows.map((_, j) => {
    const i = (start + (rotated ? -j : j) + rows.length) % rows.length
    const [x, y, bulge] = rows[i]
    return rotated ? { point: [-y, x, 0], bulge: -rows.at(i - 1)[2] } : { point: [x, y, 0], bulge }
  })
  return { closed: true, vertices }
}

// Include interior y extrema of minor arcs so a loop cannot cross the
// blocked strip between two vertices on the same side.
function bounds(rows) {
  const ys = rows.map(([, y]) => y)
  for (const [i, [x, y, b]] of rows.entries()) {
    assert.ok(Math.abs(b) <= 1)
    const [u, v] = rows[(i + 1) % rows.length]
    const dx = u - x
    const dy = v - y
    if (Math.abs((1 - b * b) * dy) >= Math.abs(2 * b * dx)) continue
    const cy = (y + v) / 2 + ((1 - b * b) * dx) / (4 * b)
    const radius = ((1 + b * b) * Math.hypot(dx, dy)) / (4 * Math.abs(b))
    ys.push(cy - Math.sign(b * dx) * radius)
  }
  return { rows, low: Math.min(...ys), high: Math.max(...ys) }
}

function near(value, expected) {
  assert.ok(Math.abs(value - expected) <= tolerance, `${value} should be near ${expected}`)
}

function check(result, extent, gap, rotated) {
  // A unit disk fits through the straight channel only for width > 2.
  // At equality the centre line alone cannot connect two positive faces.
  assert.equal(result.contours.length, gap > 0 ? 1 : 2, 'channel component count')
  const faces = result.contours
    .map(({ closed, hole, area, vertices }) => {
      assert.ok(closed && !hole && area > extent ** 2 / 2)
      return bounds(
        vertices.map(({ point: [x, y], bulge }) => (rotated ? [y, -x, bulge] : [x, y, bulge])),
      )
    })
    .sort((a, b) => a.low - b.low)
  near(faces[0].low, 1 - extent)
  near(faces.at(-1).high, extent - 1)
  const wall = left + 1
  if (gap <= 0) {
    // Intersect each radius-one reflex join with x = left + 1.
    const cut = Math.sqrt(-gap * (2 + gap))
    near(faces[0].high, -1 - cut)
    near(faces[1].low, top + cut)
    assert.ok(faces[0].high < faces[1].low)
    if (extent === anchorExtent && gap < 0) {
      assert.ok(faces[0].high < -1 && faces[1].low > top, 'both joins cut past tangency')
    }
    for (const [face, y] of [
      [faces[0], -1 - cut],
      [faces[1], top + cut],
    ]) {
      assert.ok(
        face.rows.some(([x, v]) => Math.hypot(x - wall, v - y) <= tolerance),
        'wall cut',
      )
    }
    return
  }

  // Linear interpolation at both ends certifies a positive opening over
  // the whole straight span, even when the gap is smaller than tolerance.
  const { rows } = faces[0]
  const walls = []
  const exactWidth = gap === delta || extent === anchorExtent
  for (const [i, [x, y, b]] of rows.entries()) {
    const [u, v] = rows[(i + 1) % rows.length]
    if (Math.min(y, v) >= 0 || Math.max(y, v) <= 0) continue
    assert.equal(Math.abs(b), 0)
    assert.ok(Math.min(y, v) <= -1 && Math.max(y, v) >= top)
    if (exactWidth) assert.equal(x, u, 'axis-aligned wall after world writeback')
    walls.push((h) => x + ((u - x) * (h - y)) / (v - y))
  }
  assert.equal(walls.length, 2)
  const [a, b] = walls.sort((f, g) => f(0) - g(0))
  for (const h of [-1, top]) {
    near(a(h), wall)
    near(b(h), wall + gap)
    assert.ok(a(h) < b(h), 'strictly open channel')
    if (exactWidth) assert.equal(b(h) - a(h), gap, 'exact world-space channel width')
  }
}

function registerCases(extent, gaps, allowRefusal, startCount = 8) {
  const mode = allowRefusal ? 'explicit refusal allowed' : 'geometry required'
  for (const rotated of [false, true]) {
    for (const gap of gaps) {
      for (let start = 0; start < startCount; start++) {
        const label = `offset origin channel ${rotated ? '90 deg CW winding' : 'CCW'} gap=${gap} start=${start}`
        const original = extent === originalExtent && allowRefusal
        test(original ? label : `${label} extent=${extent} ${mode}`, async (t) => {
          const contours = [source(extent, gap, start, rotated)]
          let result
          try {
            result = await computePlanarContours({
              operation: 'offset',
              distance: -1,
              tolerance,
              contours,
            })
          } catch (error) {
            if (!allowRefusal) throw error
            assert.ok(error instanceof KJValidationError)
            assert.equal(error.details?.status, 'refused')
            assert.ok(['validation_failed', 'precision_exhausted'].includes(error.details.code))
            assert.match(
              error.message,
              /^Contour operation refused: (?:Coordinate translation|Region extent|World writeback|Offset result|Cannot separate a pinched boundary)/,
            )
            t.diagnostic(error.message)
            return
          }
          check(result, extent, gap, rotated)
        })
      }
    }
  }
}

// At the original extent the unchanged y span masks the loss of the low
// bit of left when comparing the maximum scales of the two frames.
registerCases(originalExtent, [-delta, -ulp, 0, ulp, delta], true)

// Exercise the neighbours of both the failing right wall and exact closure.
const neighbours = [-delta - ulp, -delta + ulp, -ulp, ulp]
registerCases(halfUlpExtent, [-delta, 0, delta, ...neighbours], true)
registerCases(controlExtent, [-delta, 0, delta], false)
registerCases(controlExtent, neighbours, true)

// Even when the midpoint frame loses half a ULP on the inset wall,
// both separated faces must reach their analytic wall cuts within tolerance.
registerCases(halfUlpExtent, [-delta], false)
registerCases(halfUlpExtent, [delta], false)

// Require a split, exact closure and a full-width opening in both orientations.
registerCases(originalExtent, [-delta, 0, delta], false, 1)

// Keep the original world coordinates. Start on the bottom edge and on the arc.
registerCases(anchorExtent, [-delta, -ulp, 0, ulp, delta], false, 2)
