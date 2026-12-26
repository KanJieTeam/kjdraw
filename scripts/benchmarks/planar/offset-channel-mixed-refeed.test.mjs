import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9

function source(x, hole) {
  const rows = [
    [-4.5, -4, 0],
    [x, -3.9375, 0],
    [0, -4, -0.5],
    [0, 4, 0],
    [-2.75, 3.9375, 0],
    [-2.9375, 3.9365234375, 0],
    [-3.125, 3.9375, 0],
    [-4.5, 4, 0],
  ]
  const vertices = rows.map(([x, y, b], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : b,
  }))
  if (!hole) return [{ closed: true, vertices }]
  return [
    { closed: true, vertices: [-8, 8].map((x) => ({ point: [x, 0, 0], bulge: 1 })) },
    { closed: true, vertices: vertices.reverse() },
  ]
}

// Read either winding CCW, starting at the lower end of the main clockwise arc.
function read({ vertices }, hole) {
  const start = vertices.findIndex((v) => Math.abs(v.bulge) > 0.1)
  assert.ok(start >= 0, 'native main arc')
  const rows = vertices.map((_, j) => {
    const i = (start + (hole ? 1 - j : j) + vertices.length) % vertices.length
    const [x, y] = vertices[i].point
    return [x, y, hole ? -vertices.at(i - 1).bulge : vertices[i].bulge]
  })
  const [[x, y, b], [u, v]] = rows
  assert.ok(b < 0 && (1 - b * b) * (v - y) > -2 * b * Math.abs(u - x), 'y-monotone main arc')
  return rows
}

// Lift binary64 values before subtraction. For bulge -k, the center is
// (A+B)/2 + (1-k²)(dy,-dx)/(4k). Sign (H-2d)²-R² before rounding H or R.
function throat(rows, d) {
  const w = rows.findIndex(([, y, b], i) => b === 0 && y > 2 && rows[i + 1]?.[1] < -2)
  assert.ok(w > 1 && rows[w][0] === rows[w + 1][0], 'vertical wall across the throat')
  const [[x, y, b], [u, v]] = rows
  const unit = 1n << 128n
  const lift = (n) => BigInt(n * Number(unit))
  const [ax, ay, bx, by, k] = [x, y, u, v, -b].map(lift)
  const q = 4n * k * unit
  const den = q * unit
  const f = unit ** 2n - k ** 2n
  const cx = (q * (ax + bx)) / 2n + f * (by - ay)
  const cy = (q * (ay + by)) / 2n - f * (bx - ax)
  const r2 = (cx - q * ax) ** 2n + (cy - q * ay) ** 2n
  const h = cx - q * lift(rows[w][0])
  const z = h - 2n * q * lift(d)
  assert.ok(ay * q < cy && cy < by * q && z > 0n, 'normal inside the finite arc')
  assert.ok(q * lift(rows[w + 1][1]) < cy && cy < q * lift(rows[w][1]), 'foot inside wall')
  const value = (n) => Number(n) / Number(den)
  const r = Math.sqrt(Number(r2)) / Number(den)
  // Rationalize the gap, then factor (R+d)²-(H-d)² = -gap*(H+R).
  const gap = Number(z ** 2n - r2) / Number(den ** 2n) / (value(z) + r)
  const cut = Math.sqrt(Math.max(0, -gap * (value(h) + r)))
  return { w, wall: rows[w][0] + d, cx: value(cx), cy: value(cy), radius: r + d, gap, cut }
}

// Reflect and reverse the lower chain so both ends run from the disk to the wall.
const flip = (rows) => rows.map(([x, y], i) => [x, -y, rows[i - 1]?.[2] ?? 0]).reverse()
const slope = ([x, y], [u, v]) => (y - v) / (x - u)

function flank(rows, sign, d, { wall, cx, cy, radius }) {
  const [x, y] = rows[0]
  const m = slope(rows[0], rows[1])
  const c = y - m * x - d * Math.hypot(1, m)
  const h = c + m * cx - sign * cy
  const hit = cx - (m * h + Math.sqrt((1 + m * m) * radius ** 2 - h * h)) / (1 + m * m)
  const points = [[hit, m * hit + c, 0]]
  for (let i = 1; i < rows.length - 1; i++) {
    // A sharp bend grows a radius-d fillet. On refeed expand the actual
    // native arc radially, retaining both endpoint normals.
    const a = rows[i]
    const k = -a[2]
    const b = k ? rows[++i] : a
    const mid = k ? Math.atan2(a[1] - b[1], a[0] - b[0]) : 0
    const right = k ? mid + 2 * Math.atan(k) : Math.atan(slope(rows[i - 1], a))
    const left = k ? mid - 2 * Math.atan(k) : Math.atan(slope(b, rows[i + 1]))
    const foot = ([u, v], t) => [u + d * Math.sin(t), v - d * Math.cos(t)]
    const start = foot(a, right)
    const end = foot(b, left)
    assert.ok(start[0] < points.at(-1)[0] && start[0] > wall && right > left, 'finite flank')
    if (end[0] <= wall) {
      // Only the lower bend at x=-3.21875 loses its final straight flank.
      const chord = Math.hypot(a[0] - b[0], a[1] - b[1])
      const r = d + (k ? (chord * (1 + k * k)) / (4 * k) : 0)
      const t = Math.asin(Math.sin(right) + (wall - start[0]) / r)
      assert.ok(sign < 0 && left <= t && t < right, 'wall cuts the finite fillet')
      points.push([...start, right - t], [wall, start[1] + r * (Math.cos(right) - Math.cos(t)), 0])
      return points
    }
    points.push([...start, right - left], [...end, 0])
  }
  const [u, v] = points.at(-1)
  points.push([wall, v + (wall - u) * slope(rows.at(-2), rows.at(-1)), 0])
  return points
}

function reference(rows, d) {
  const support = throat(rows, d)
  const { w, wall, cy, radius, gap, cut } = support
  const upper = flank(rows.slice(1, w + 1), 1, d, support)
  const lower = flip(flank(flip([...rows.slice(w + 1), rows[0]]), -1, d, support))
  function ring(bottom, top) {
    const [x, y] = bottom.at(-1)
    const sweep = Math.asin((top[0][1] - cy) / radius) - Math.asin((y - cy) / radius)
    const edges = [[x, y, sweep], ...top, ...bottom.slice(0, -1)]
    // Integrate the support chords, subtracting each clockwise circular segment.
    let area = 0
    for (const [i, [a, b, turn]] of edges.entries()) {
      const [u, v] = edges[(i + 1) % edges.length]
      area += ((a - u) * (b + v)) / 2
      if (turn) {
        const r = i ? Math.hypot(a - u, b - v) / (2 * Math.sin(turn / 2)) : radius
        area -= (r ** 2 * (turn - Math.sin(turn))) / 2
      }
    }
    assert.ok(area > 0, 'positive analytic area')
    return { edges, area }
  }
  const rings =
    gap > 0
      ? [ring(lower, upper)]
      : [ring(lower, [[wall, cy - cut, 0]]), ring([[wall, cy + cut, 0]], upper)]
  return { rings, gap, cut }
}

function near(actual, expected, label, limit = 2e-13) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function check(out, hole, depth, { rings, gap, cut }) {
  const parts = out.contours.filter((c) => c.hole === hole).map((c) => ({ c, rows: read(c, hole) }))
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(out.contours.length - parts.length, Number(hole), 'frame count')
  assert.equal(parts.length, rings.length, `channel count for opening ${gap}`)
  parts.sort((a, b) => a.rows[0][1] - b.rows[0][1])
  if (gap > 0) {
    const written = throat(parts[0].rows, 0).gap
    assert.ok(written > 0, 'strict positive written clearance')
    near(written, gap, 'opening', 2e-14)
  } else {
    const [x, y] = parts[0].rows[1]
    const [u, v] = parts[1].rows[0]
    if (gap === 0) assert.ok(x === u && y === v, 'shared tangent point')
    else {
      assert.ok(v > y, `strict separation got ${v - y}, expected ${2 * cut}`)
      near(v - y, 2 * cut, 'projected separation', 2e-14)
      near(Math.hypot(u - x, v - y), 2 * cut, 'tip distance', 2e-14)
    }
  }
  let total = hole ? Math.PI * (8 + depth) ** 2 : 0
  if (hole) near(out.contours.find((c) => !c.hole).area, total, 'frame area', 1e-10)
  for (const [i, { c, rows }] of parts.entries()) {
    const { edges, area } = rings[i]
    assert.ok(c.closed && (hole ? c.area < 0 : c.area > 0), 'closed oriented channel')
    assert.equal(rows.length, edges.length, 'surviving support count')
    for (const [j, [x, y, turn]] of edges.entries()) {
      const [u, v, b] = rows[j]
      near(Math.hypot(u - x, v - y), 0, `ring ${i} endpoint ${j}`, j < 2 ? 2e-14 : 2e-13)
      if (turn) near(b, -Math.tan(turn / 4), `native arc ${j} bulge`, 4e-15)
      else assert.equal(Math.abs(b), 0, 'straight support')
    }
    const signed = hole ? -area : area
    near(c.area, signed, 'reported area')
    near(measuredArea(c.vertices), signed, 'integrated area')
    total += signed
  }
  near(out.area, total, 'filled area', 1e-10)
  return parts[0].rows
}

for (const x of [-3, -3.21875]) {
  for (const hole of [false, true]) {
    for (const first of [0, 0.625]) {
      for (const ulp of [-1, 0, 1]) {
        const depth = 1.25 + ulp * 2 ** -52
        test(`mixed bends x=${x} hole=${hole} first=${first} total=${depth}`, async () => {
          let contours = source(x, hole)
          let rows = read(contours.at(-1), hole)
          let previous = 0
          for (const target of first ? [first, depth] : [depth]) {
            const step = target - previous
            const expected = reference(rows, step)
            const out = await computePlanarContours({
              operation: 'offset',
              contours,
              distance: hole ? step : -step,
              tolerance,
            })
            rows = check(out, hole, target, expected)
            contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
            previous = target
          }
        })
      }
    }
  }
}
