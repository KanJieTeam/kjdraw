import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const step = 0.625
const tolerance = 1e-9
const dip = 1 / 16
const low = -3.375
const critical = -3.2738589289236826
const ulp = 2 ** -51

function source(high) {
  const rows = [
    [-4.5, -4],
    [low, -4 + dip],
    [0, -4, -0.5],
    [0, 4],
    [high, 4 - dip],
    [-4.5, 4],
  ]
  return [
    { closed: true, vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })) },
  ]
}

const inset = (contours) =>
  computePlanarContours({ operation: 'offset', contours, distance: -step, tolerance })

function near(value, expected, label, error = 3e-14) {
  assert.ok(Math.abs(value - expected) <= error, `${label}: ${value} vs ${expected}`)
}

// Integrate one half from the wall to the channel, reflecting the lower
// half. The two normal feet bound the full fillet before wall clipping.
// Nominal supports suffice for area only. Topology uses the actual refeed.
function half(p, d) {
  const wall = d - 4.5
  const m = dip / -p
  const left = dip / (4.5 + p)
  const c = 4 - d * Math.hypot(1, m)
  const line = (x) => c + m * x
  const radius = 5 + d
  const a = 1 + m * m
  const x = (3 - m * c - Math.sqrt(a * radius ** 2 - (3 * m + c) ** 2)) / a
  const y = line(x)
  const l = Math.max(wall, p - d * Math.sin(Math.atan(left)))
  const r = Math.max(wall, p + d * Math.sin(Math.atan(m)))
  const arc = (u) => 4 - dip - Math.sqrt(d * d - (u - p) ** 2)
  const turn = Math.asin((r - p) / d) - Math.asin((l - p) / d)
  const start = 4 - d * (left + Math.hypot(1, left))
  const twice =
    (l - wall) * (start + arc(l)) + (r - l) * (arc(l) + arc(r)) + (x - r) * (line(r) + y)
  const channel = radius ** 2 * Math.asin(y / radius) - y * (3 - x)
  const area = (twice - d * d * (turn - Math.sin(turn)) - channel) / 2
  return { x, y, area, end: l > wall ? start : r > wall ? arc(wall) : line(wall) }
}

function read(result, high, d) {
  const lower = half(low, d)
  const upper = half(high, d)
  assert.equal(result.receipt.backendTolerance, tolerance)
  assert.equal(result.receipt.resultCount, result.contours.length)
  near(result.area, lower.area + upper.area, 'analytic total area', 2e-13)
  const faces = result.contours.map(({ vertices, area, closed, hole }) => {
    assert.ok(closed && !hole && area > 0, 'positive closed channel')
    near(measuredArea(vertices), area, 'integrated face area', 2e-13)
    const arcs = vertices.filter((v) => Math.abs(v.bulge) > 0.1)
    assert.equal(arcs.length, 1, 'one native main arc per face')
    const i = vertices.indexOf(arcs[0])
    const rows = vertices.slice(i).concat(vertices.slice(0, i))
    const [a, b] = rows
    const radius = 5 + d
    const turn = Math.asin(b.point[1] / radius) - Math.asin(a.point[1] / radius)
    assert.ok(turn > 0, 'main arc ascends')
    near(a.bulge, -Math.tan(turn / 4), 'clockwise main sweep')
    if (a.point[1] < -2) {
      near(a.point[0], lower.x, 'lower hit x')
      near(a.point[1], -lower.y, 'lower hit y')
    }
    if (b.point[1] > 2) {
      near(b.point[0], upper.x, 'upper hit x')
      near(b.point[1], upper.y, 'upper hit y')
    }
    for (const [j, vertex] of rows.entries()) {
      const [x, y] = vertex.point
      const [u, v] = rows[(j + 1) % rows.length].point
      assert.ok(Math.hypot(x - u, y - v) > tolerance, 'writable chord')
    }
    const side = a.point[1] < -2 ? lower : upper
    const expected = result.contours.length === 1 ? lower.area + upper.area : side.area
    near(area, expected, 'analytic face area', 2e-13)
    return rows
  })
  return faces.sort((a, b) => a[0].point[1] - b[0].point[1])
}

// Lift binary64 values before subtraction. The line and circle can differ
// by only 1e-30 in height at the wall, even when their feet straddle it.
const unit = 1n << 256n
const lift = (x) => BigInt(x * Number(unit))
const value = (x) => Number(x) / Number(unit)
const delta = lift(step)
const point = (v) => v.point.slice(0, 2).map(lift)

function sqrt(n) {
  assert.ok(n > 0n)
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2))
  for (;;) {
    const next = (x + n / x) >> 1n
    if (next >= x) return x
    x = next
  }
}

function positive(x) {
  const guard = unit >> 160n
  assert.ok(x > guard || x < -guard, 'resolved fixed-point sign')
  return x > 0n
}

function disk(a, b) {
  const [ax, ay] = point(a)
  const [bx, by] = point(b)
  const k = lift(-a.bulge)
  assert.ok(k > 0n && k < unit)
  const h = unit ** 2n - k ** 2n
  const q = 4n * k * unit
  const x = (ax + bx) / 2n + (h * (by - ay)) / q
  const y = (ay + by) / 2n - (h * (bx - ax)) / q
  return { x, y, r: sqrt((ax - x) ** 2n + (ay - y) ** 2n) }
}

function throat(rows, advance) {
  const { x, y, r } = disk(rows[0], rows[1])
  const wall = rows.find(({ point: [u, v], bulge }, i) => {
    const [s, t] = rows[(i + 1) % rows.length].point
    return !bulge && u === s && v > 2 && t < -2
  })
  assert.ok(wall && rows[0].point[1] < -2 && rows[1].point[1] > 2, 'finite throat supports')
  const w = lift(wall.point[0]) + advance
  const gap = x - w - (r + advance)
  const open = positive(gap)
  const cut = open ? 0n : sqrt(-gap * (x - w + r + advance))
  return { w, gap, open, bottom: value(y - cut), top: value(y + cut) }
}

// At the first upper join, project A both along the incoming line normal
// and along CA. A positive clearance is to the right of the inset wall.
function endpoint(rows, w) {
  const [, flank, a, b] = rows
  const [u, v] = point(flank)
  const [ax, ay] = point(a)
  const { x, y, r } = disk(a, b)
  const dx = ax - u
  const dy = ay - v
  const length = sqrt(dx * dx + dy * dy)
  const line = ax - w - (delta * dy) / length
  const radial = ax - w + (delta * (ax - x)) / r
  const [bx] = point(b)
  assert.ok(dx < 0n && dy < 0n && bx - w + (delta * (bx - x)) / r < 0n, 'outer flank consumed')
  assert.ok(10n * (ax - x) < r && 10n * (x - bx) < r && -10n * dy < length, 'shallow normals')
  const lineInside = positive(line)
  const arcInside = positive(radial)

  // If the projections overlap at the wall, the lower of the two
  // translated supports bounds the channel. In the reverse ordering
  // the radius-step sector about A bridges the gap to the line.
  let survives = arcInside
  if (arcInside && !lineInside) {
    const lineY = ay + (delta * length + dy * (w - ax)) / dx
    const arcY = y - sqrt((r + delta) ** 2n - (w - x) ** 2n)
    survives = positive(lineY - arcY)
  }
  // With |nx| < 0.1, 1.01 times the projected width bounds the
  // remaining chord, including a sector about A if only the line survives.
  const width = Math.max(value(radial), value(line))
  const short = (survives || lineInside) && 1.01 * width < tolerance
  return { line: value(line), radial: value(radial), survives, short }
}

function check(faces, target, end, high) {
  const { open, w, bottom, top } = target
  assert.equal(faces.length, open ? 1 : 2, 'component count from the returned main disk and wall')
  const lower = faces[0]
  const upper = faces.at(-1)
  if (open) {
    const written = throat(lower, 0n)
    assert.ok(written.open, 'written throat stays strictly open')
    near(value(written.gap), value(target.gap), 'written clearance')
  } else {
    const lo = lower[1].point
    const hi = upper[0].point
    assert.ok(hi[1] > lo[1], 'two distinct wall hits required')
    near(lo[1], bottom, 'lower tip')
    near(hi[1], top, 'upper tip')
    near(lo[0], value(w), 'lower wall')
    near(hi[0], value(w), 'upper wall')
    assert.equal(lo[0], lower.at(-1).point[0], 'vertical lower wall')
    assert.equal(hi[0], upper.at(-1).point[0], 'vertical upper wall')
    assert.ok(
      disk(lower[0], lower[1]).y >= lift(lo[1]) && disk(upper[0], upper[1]).y <= lift(hi[1]),
      'wall rays leave the two main disks',
    )
  }

  assert.ok(!end.short, 'short surviving arc requires explicit refusal')
  const count = Number(end.survives)
  assert.equal(lower.length, open ? 4 + count : 3, 'lower fillet consumed')
  if (!open) assert.equal(upper.length, 3 + count, 'upper fillet count')
  for (const rows of faces) {
    for (let j = 1; j < rows.length; j++) {
      if (rows === upper && j === 2 && count) {
        const [x, y] = rows[j].point
        const [u, v] = rows[j + 1].point
        near(x, value(w) + end.radial, 'upper radial endpoint')
        near(y, 4 - dip - Math.sqrt((2 * step) ** 2 - (x - high) ** 2), 'upper fillet height')
        near(rows[j].bulge, -Math.hypot(x - u, y - v) / (8 * step), 'tiny clockwise fillet')
      } else assert.equal(Math.abs(rows[j].bulge), 0, 'straight flank or wall')
    }
  }
  for (const [vertex, p, sign] of [
    [upper[2 + count], high, 1],
    [lower.at(-1), low, -1],
  ]) {
    near(vertex.point[0], value(w), 'wall endpoint x')
    near(vertex.point[1], sign * half(p, 2 * step).end, 'wall endpoint y')
  }
}

function allowedRefusal(error, end) {
  // At -9 and -4 ULP the feet straddle the wall, but the line has
  // already consumed the fillet. Both cases require valid geometry.
  return (
    end.survives &&
    end.short &&
    error instanceof KJValidationError &&
    error.details?.status === 'refused' &&
    ['validation_failed', 'precision_exhausted'].includes(error.details.code)
  )
}

// The first writeback moves three distinct events. Adjacent inputs
// bracket the radial foot, the change of active support and the line foot.
// The last three controls exercise a short arc and two writable ones.
for (const shift of [
  -10 * ulp,
  -9 * ulp,
  -4 * ulp,
  -3 * ulp,
  -ulp,
  0,
  ulp,
  2 ** -30,
  1.01e-9,
  2 ** -29,
]) {
  const high = critical + shift
  test(`endpoint fan high=${high} low=${low} two 0.625 insets`, async (t) => {
    const first = await inset(source(high))
    const initial = read(first, high, step)
    assert.equal(initial.length, 1)
    const [rows] = initial
    assert.deepEqual(
      rows.map((v) => Math.sign(v.bulge)),
      [-1, 0, -1, 0, 0, 0, -1, 0],
    )
    const target = throat(rows, delta)
    const end = endpoint(rows, target.w)
    t.diagnostic(
      `line=${end.line} radial=${end.radial} arc=${end.survives} short=${end.short} gap=${value(target.gap)}`,
    )
    assert.equal(end.line > 0, shift > 0, 'shifted line foot')
    assert.equal(end.radial > 0, shift >= -9 * ulp, 'expanded finite arc endpoint')
    assert.equal(end.survives, shift >= -3 * ulp, 'active support at wall')
    assert.equal(end.short, end.survives && shift <= 2 ** -30, 'short-edge control')
    const feed = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
    let second
    try {
      second = await inset(feed)
    } catch (error) {
      if (!allowedRefusal(error, end)) throw error
      t.diagnostic(`explicit refusal ${error.details.code} ${error.message}`)
      return
    }
    check(read(second, high, 2 * step), target, end, high)
  })
}
