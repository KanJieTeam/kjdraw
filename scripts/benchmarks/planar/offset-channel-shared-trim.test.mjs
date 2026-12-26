import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const right = -2.875
const height = 3.9375

function source(x, hole) {
  const rows = [
    [-4.5, -4, 0],
    [0, -4, -0.5],
    [0, 4, 0],
    [right, height, 0],
    [x, height, 0],
    [-4.5, 4, 0],
  ]
  const vertices = rows.map(([u, v, k], i) => ({
    point: [u, v, 0],
    bulge: hole ? -rows.at(i - 1)[2] : k,
  }))
  if (!hole) return [{ closed: true, vertices }]
  return [
    { closed: true, vertices: [-8, 8].map((u) => ({ point: [u, 0, 0], bulge: 1 })) },
    { closed: true, vertices: vertices.reverse() },
  ]
}

// Read both windings CCW from the lower end of the main arc.
function read({ vertices }, hole) {
  const start = vertices.findIndex((v) => Math.abs(v.bulge) > 0.1)
  assert.ok(start >= 0, 'native channel arc')
  return vertices.map((_, j) => {
    const i = (start + (hole ? 1 - j : j) + vertices.length) % vertices.length
    const [x, y] = vertices[i].point
    return [x, y, hole ? -vertices.at(i - 1).bulge : vertices[i].bulge]
  })
}

// Clear 4k in C=(A+B)/2+(1-k²)(dy,-dx)/(4k) for actual bulge -k.
// Lift before subtracting so refeed can change even the sign at 1.25.
function support(rows, step, tip) {
  const unit = 1n << 160n
  const lift = (x) => BigInt(x * Number(unit))
  const [[x, y, b], [u, v]] = rows
  const [ax, ay, bx, by, k] = [x, y, u, v, -b].map(lift)
  const q = 4n * k * unit
  const den = q * unit
  const f = unit ** 2n - k ** 2n
  const cx = (q * (ax + bx)) / 2n + f * (by - ay)
  const cy = (q * (ay + by)) / 2n - f * (bx - ax)
  assert.ok(k > 0n && (1 - b * b) * (v - y) > -2 * b * Math.abs(u - x), 'monotone main arc')
  const [wall, end] = rows.at(-1)
  if (tip !== undefined) {
    const [tx, ty] = rows[tip].slice(0, 2).map(lift)
    const dot = (cx - q * tx) * (lift(wall) - tx) + (cy - q * ty) * (lift(end) - ty)
    assert.ok(dot <= 0n, 'wall must leave the main disk at the tip')
    return
  }
  const [wx, top, line] = rows.at(-2)
  assert.ok(!line && wx === wall && top > 2 && end < -2 && y < -2 && v > 2, 'finite vertical wall')
  assert.ok(q * lift(Math.max(end, y)) < cy && cy < q * lift(Math.min(top, v)), 'interior normal')
  const h = cx - q * lift(wall)
  const z = h - 2n * q * lift(step)
  const r2 = (cx - q * ax) ** 2n + (cy - q * ay) ** 2n
  assert.ok(z > 0n && h * h > r2, 'strictly open input or written throat')
  const value = (n) => Number(n) / Number(den)
  const radius = Math.sqrt(Number(r2)) / Number(den)
  // Rationalize H-R-2*step before factoring (R+step)²-(H-step)².
  const gap = Number(z * z - r2) / Number(den * den) / (value(z) + radius)
  const cut = Math.sqrt(Math.max(0, -gap * (value(h) + radius)))
  return { wall: wall + step, cx: value(cx), cy: value(cy), r: radius + step, gap, cut }
}

function reference(x, d, { wall, cx, cy, r, gap, cut }) {
  const alpha = Math.atan2(4 - height, -right)
  const beta = Math.atan2(4 - height, 4.5 + x)
  const phi = Math.asin(((4 - cy) * Math.cos(alpha) + cx * Math.sin(alpha) - d) / r) - alpha
  const top = [cx - r * Math.cos(phi), cy + r * Math.sin(phi), 0]
  const bottom = [cx - Math.sqrt(r * r - (d - 4 - cy) ** 2), d - 4]
  const base = [wall, d - 4, 0]

  // The shared horizontal segment starts at the right fillet's vertical
  // normal. The wall first cuts the left fillet, then passes its vertical normal.
  const leftFoot = x - d * Math.sin(beta)
  const full = wall < leftFoot
  const survives = wall < x
  assert.equal(full, d === 0.625)
  assert.equal(survives, full || x === -3.21875)
  const roof = [
    top,
    [right + d * Math.sin(alpha), height - d * Math.cos(alpha), alpha],
    [right, height - d, 0],
  ]
  if (survives) {
    const turn = full ? beta : Math.asin((x - wall) / d)
    roof.push([x, height - d, turn], [full ? leftFoot : wall, height - d * Math.cos(turn), 0])
    if (full) roof.push([wall, 4 - d * Math.tan(beta) - d / Math.cos(beta), 0])
  } else roof.push([wall, height - d, 0])
  assert.ok(top[0] > roof[1][0] && bottom[0] > wall, 'finite roof and floor')

  // Integrate the chord polygon and subtract each clockwise circular segment.
  function face([a, b], rest) {
    const turn = Math.asin((rest[0][1] - cy) / r) - Math.asin((b - cy) / r)
    const edges = [[a, b, turn], ...rest]
    let area = 0
    for (const [i, [u, v, angle]] of edges.entries()) {
      const [p, q] = edges[(i + 1) % edges.length]
      area += ((u - p) * (v + q) - (i ? d : r) ** 2 * (angle - Math.sin(angle))) / 2
    }
    assert.ok(area > 0, 'positive analytic area')
    return { edges, area }
  }
  return gap > 0
    ? [face(bottom, [...roof, base])]
    : [face(bottom, [[wall, cy - cut, 0], base]), face([wall, cy + cut], roof)]
}

function near(actual, expected, label, limit = 2e-13) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function check(out, hole, x, d, target) {
  const expected = reference(x, d, target)
  const parts = out.contours.filter((c) => c.hole === hole).map((c) => ({ c, rows: read(c, hole) }))
  parts.sort((a, b) => a.rows[0][1] - b.rows[0][1])
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(out.contours.length - parts.length, Number(hole), 'frame count')
  assert.equal(parts.length, expected.length, `channel count for clearance ${target.gap}`)
  if (target.gap > 0) {
    near(support(parts[0].rows, 0).gap, target.gap, 'written opening', 2e-14)
  } else {
    const [a, b] = parts[0].rows[1]
    const [u, v] = parts[1].rows[0]
    if (target.gap === 0) assert.ok(a === u && b === v, 'exact shared contact')
    else {
      assert.ok(v > b, 'strictly separated tips')
      near(v - b, 2 * target.cut, 'tip separation', 2e-14)
    }
  }

  const sign = hole ? -1 : 1
  const frame = hole ? Math.PI * (8 + d) ** 2 : 0
  if (hole) near(out.contours.find((c) => !c.hole).area, frame, 'frame area', 1e-10)
  let total = frame
  for (const [i, { c, rows }] of parts.entries()) {
    const { edges, area } = expected[i]
    assert.ok(c.closed && sign * c.area > 0, 'oriented channel')
    assert.equal(rows.length, edges.length, 'surviving supports')
    if (parts.length === 2) support(rows, 0, 1 - i)
    for (const [j, [u, v, angle]] of edges.entries()) {
      const [px, py, k] = rows[j]
      near(px, u, `endpoint ${j} x`, 2e-14)
      near(py, v, `endpoint ${j} y`, 2e-14)
      if (angle) near(k, -Math.tan(angle / 4), `arc ${j} bulge`, 4e-15)
      else assert.equal(Math.abs(k), 0, 'straight support')
    }
    near(c.area, sign * area, 'reported area')
    near(measuredArea(c.vertices), sign * area, 'written area')
    total += sign * area
  }
  const [p, q] = parts.at(-1).rows.slice(3, 5)
  near(p[1], q[1], 'horizontal shared segment', 4e-15)
  near(p[0] - q[0], right - Math.max(x, target.wall), 'shared length', 4e-15)
  near(out.area, total, 'filled area', 1e-10)
  return parts[0].rows
}

for (const x of [-3.21875, -3.375]) {
  for (const hole of [false, true]) {
    for (const first of [0, 0.625]) {
      for (const ulp of [-1, 0, 1]) {
        const d = 1.25 + ulp * 2 ** -52
        test(`shared trim x=${x} hole=${hole} first=${first} total=${d}`, async () => {
          let contours = source(x, hole)
          let rows = read(contours.at(-1), hole)
          let depth = 0
          for (const step of first ? [first, d - first] : [d]) {
            depth += step
            const target = support(rows, step)
            const out = await computePlanarContours({
              operation: 'offset',
              contours,
              distance: hole ? step : -step,
              tolerance,
            })
            rows = check(out, hole, x, depth, target)
            contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
          }
        })
      }
    }
  }
}
