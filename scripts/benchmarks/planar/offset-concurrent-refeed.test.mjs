import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea, projection } from './identities.mjs'

const levels = [-24, -12, -10, -4, -2, 6, 8, 24]
const depth = 1.125
const delta = 2 ** -28
const tolerance = 1e-7

function source(widths, sides, hole) {
  const x = [0, ...widths, 0]
  const rows = sides.flatMap((k, i) => {
    const [lo, hi] = levels.slice(2 * i, 2 * i + 2)
    return [
      [x[i], lo, 0],
      [24, lo, -k],
      [24, hi, 0],
      [x[i + 1], hi, 0],
    ]
  })
  const vertices = rows.map(([x, y, k], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : k,
  }))
  if (!hole) return [{ closed: true, vertices }]
  const frame = [-64, 64].map((x) => ({ point: [x, 0, 0], bulge: 1 }))
  return [
    { closed: true, vertices: frame },
    { closed: true, vertices: vertices.reverse() },
  ]
}

function near(actual, expected, label, limit = 1e-11) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label}: ${actual} vs ${expected}`)
}

// Integrate the width from the left wall to the straight or circular outer side.
function bay(i, d, k) {
  const h = (levels[2 * i + 1] - levels[2 * i]) / 2
  const y = h - d
  if (!k) return 2 * y * (24 - 2 * d)
  const r = (h * (1 + k * k)) / (2 * k) + d
  const cx = 24 + (h * (1 - k * k)) / (2 * k)
  return 2 * y * (cx - d) - y * Math.sqrt(r * r - y * y) - r * r * Math.asin(y / r)
}

// In local coordinates the incoming quarter join spans (0,0) to (a,a).
// Its actual bulge places the centre at (a+z,-z). Rationalize r-(a+z)
// before subtracting the gap, even for a join that rounds past tangency.
function cut({ a, k }, step, gap) {
  const z = (a * (1 - 2 * k - k * k)) / (4 * k)
  const r = Math.hypot(a + z, z)
  const overlap = (z * z) / (r + a + z) - gap
  if (gap > 0) {
    assert.ok(overlap < 0, 'entire supporting circle clears the opposite wall')
    return 0
  }
  return Math.sqrt(overlap * (2 * (r + step) - overlap)) - z
}

function check(out, widths, sides, hole, d, step, previous) {
  const sign = hole ? -1 : 1
  const parts = out.contours
    .filter((c) => c.hole === hole)
    .map((c) => ({
      ...c,
      low: -projection(c.vertices, 0, 0, -1),
      high: projection(c.vertices, 0, 0, 1),
    }))
    .sort((a, b) => a.low - b.low)
  const edges = parts.flatMap(({ vertices }) =>
    vertices.map(({ point, bulge }, i) => ({
      p: point,
      q: vertices[(i + 1) % vertices.length].point,
      bulge,
    })),
  )
  const next = new Map()
  const pieces = []
  let low = levels[0] + d
  let area = bay(0, d, sides[0])
  for (const [i, width] of widths.entries()) {
    const t = levels[2 * i + 1]
    const u = levels[2 * i + 2]
    const gap = (d === step ? width : previous.get(t).opening) - 2 * step
    assert.equal(gap, width - 2 * d, 'clearance from the incoming walls')
    const tip = Math.max(d, width - d)
    const walls = edges.filter(({ p, q }) => Math.min(p[1], q[1]) <= t && Math.max(p[1], q[1]) >= u)
    assert.equal(walls.length, gap > 0 ? 2 : 0, 'walls spanning the neck')
    let opening
    if (gap > 0) {
      for (const { p, q, bulge } of walls) assert.ok(!bulge && p[0] === q[0])
      const [left, right] = walls.map(({ p }) => p[0]).sort((a, b) => a - b)
      assert.equal(left, d)
      opening = right - left
      assert.equal(opening, gap, 'exact open width')
    }

    function shoulder(y, direction) {
      const h = d === step ? 0 : cut(previous.get(y), step, gap)
      const lip = y + direction * h
      const base = y + direction * d
      const arc = edges.find(({ p, q, bulge }) => {
        const [a, b] = direction * sign < 0 ? [p, q] : [q, p]
        return (
          sign * bulge < 0 &&
          Math.hypot(a[0] - width, a[1] - base) < 1e-11 &&
          Math.hypot(b[0] - tip, b[1] - lip) < 1e-11
        )
      })
      assert.ok(arc, `missing native join at y=${y}`)
      const { p, q, bulge } = arc
      const k = Math.abs(bulge)
      assert.ok(k < 1, 'minor arc')
      const chord = Math.hypot(p[0] - q[0], p[1] - q[1])
      near((chord * (1 + k * k)) / (4 * k), d, 'join radius')
      if (d < depth) {
        // Certify the dyadic legs used to recover the next support.
        const a = Math.abs(p[0] - q[0])
        assert.equal(a, d)
        assert.equal(Math.abs(p[1] - q[1]), a)
        near(k, Math.SQRT2 - 1, 'quarter join', 2e-15)
        next.set(y, { a, k, opening })
      }
      // Integral of width-d-sqrt(d²-v²) from the lip to the horizontal side.
      const run = width - tip
      const wedge = (width - d) * (d - h) - (d * d * Math.atan2(run, h) - h * run) / 2
      return { lip, wedge }
    }

    const lower = shoulder(t, -1)
    const upper = shoulder(u, 1)
    area += lower.wedge
    if (gap > 0) area += gap * (u - t)
    else {
      pieces.push({ low, high: lower.lip, area })
      low = upper.lip
      area = 0
    }
    area += upper.wedge + bay(i + 1, d, sides[i + 1])
  }
  pieces.push({ low, high: levels.at(-1) - d, area })
  assert.equal(parts.length, pieces.length, 'separate bays')
  assert.equal(out.contours.length, pieces.length + Number(hole))
  for (const [i, part] of parts.entries()) {
    assert.ok(part.closed && sign * part.area > 0)
    near(part.low, pieces[i].low, 'bottom')
    near(part.high, pieces[i].high, 'top')
    near(sign * part.area, pieces[i].area, 'component area')
    near(sign * measuredArea(part.vertices), pieces[i].area, 'native integral')
  }
  const frame = hole ? Math.PI * (64 + d) ** 2 : 0
  if (hole) near(out.contours.find((c) => !c.hole).area, frame, 'frame')
  near(out.area, frame + sign * pieces.reduce((s, p) => s + p.area, 0), 'total area', 1e-10)
  return next
}

for (const sides of [
  [0, 0, 0, 0],
  [0.25, 0, 0.5, 0.125],
  [0.125, 0.5, 0, 0.25],
  [0.5, 0.5, 0.5, 0.5],
]) {
  for (const signs of [
    [-1, -1, -1],
    [1, 1, 1],
    [-1, 0, 1],
    [0, 1, -1],
    [1, -1, 0],
  ]) {
    for (const steps of [
      [0.5, 0.625],
      [0.5, 0.5, 0.125],
    ]) {
      for (const hole of [false, true]) {
        test(`concurrent refeed sides=${sides} gaps=${signs} hole=${hole} steps=${steps}`, async () => {
          const widths = signs.map((s) => 2 * depth + s * delta)
          let contours = source(widths, sides, hole)
          let previous = new Map()
          let d = 0
          for (const step of steps) {
            const out = await computePlanarContours({
              operation: 'offset',
              contours,
              distance: hole ? step : -step,
              tolerance,
            })
            d += step
            previous = check(out, widths, sides, hole, d, step, previous)
            contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
          }
        })
      }
    }
  }
}
