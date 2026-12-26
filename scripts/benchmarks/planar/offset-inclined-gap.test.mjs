import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const source = [
  [2, -6],
  [6, -2],
  [3, 1],
  [1, -1],
  [-1, 1],
  [1, 3],
  [-2, 6],
  [-6, 2],
]
const tolerance = 1e-9
const root = Math.SQRT2
const unit = 1n << 256n
const lift = (x) => BigInt(x * Number(unit))
const sub = ([x, y], [u, v]) => [x - u, y - v]
const dot = ([x, y], [u, v]) => x * u + y * v
const cross = ([x, y], [u, v]) => x * v - y * u

function input(start, hole) {
  const vertices = source.map((_, i) => {
    const j = (start + (hole ? -i : i) + source.length) % source.length
    return { point: [...source[j], 0], bulge: 0 }
  })
  const contours = [{ closed: true, vertices }]
  if (hole) {
    contours.unshift({
      closed: true,
      vertices: [-16, 16].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
    })
  }
  return contours
}

// In (u,v) = (x+y,y-x)/sqrt(2), the outer box has half sizes 2L,4L
// and the notch removes u >= 0, |v| <= L, where L = sqrt(2).
// Math.SQRT2 is already on the split side. Recover d-L from d^2-2.
function reference(d) {
  const excess = lift(d) ** 2n - 2n * unit ** 2n
  const open = excess < 0n
  const delta = Number(excess) / Number(unit ** 2n) / (d + root)
  const a = 2 * root - d
  const height = 4 * root - d
  // The wall u=-a cuts the corner circle at |v|=L+t, t^2=d^2-a^2.
  const t = open ? 0 : Math.sqrt(4 * root * delta)
  const sweep = Math.atan2(Math.min(a, d), t)
  const k = -Math.tan(sweep / 4)
  const world = (u, v, bulge = 0) => [(u - v) / root, (u + v) / root, bulge]
  const lower = [
    world(-a, -height),
    world(a, -height),
    world(a, -root - d),
    world(0, -root - d, k),
    world(-Math.min(a, d), -root - t),
  ]
  const upper = lower.toReversed().map(([x, y], i) => [y, x, i === 0 ? k : 0])
  // Integrate widths across one lobe. The curved strip contributes
  // integral from t to d of a - sqrt(d^2-s^2). Add half the neck if open.
  const strip = a * (d - t) - (d * d * sweep - t * a) / 2
  const half = 2 * a * (height - root - d) + strip + (open ? -2 * root * delta : 0)
  const cycles = open ? [[...lower, ...upper]] : [lower, upper]
  return { open, gap: -2 * delta, t, cycles, area: open ? 2 * half : half }
}

function near(actual, expected, budget = 2e-12) {
  assert.ok(Math.abs(actual - expected) < budget, `got ${actual}, expected ${expected}`)
}

// Normalize the actual result to CCW without changing any point or arc.
function match(parts, tips, area, hole) {
  const start = (v) => Math.hypot(...sub(v.point, tips[0])) < 2e-12
  const index = parts.findIndex((c) => c.vertices.some(start))
  assert.ok(index >= 0, `missing boundary at ${tips[0]}`)
  const [c] = parts.splice(index, 1)
  assert.ok(c.closed)
  assert.equal(c.hole, hole)
  assert.equal(c.vertices.length, tips.length)
  const signed = hole ? -area : area
  near(c.area, signed)
  near(measuredArea(c.vertices), signed)
  const v = c.vertices
  const first = v.findIndex(start)
  return tips.map(([x, y, k], j) => {
    const i = (first + (hole ? -j : j) + v.length) % v.length
    const point = v[i].point
    const bulge = hole ? -v.at(i - 1).bulge : v[i].bulge
    near(Math.hypot(point[0] - x, point[1] - y), 0)
    if (k === 0) assert.equal(Math.abs(bulge), 0)
    else near(bulge, k)
    return { point, bulge }
  })
}

function checkOpening(vertices, gap) {
  const points = vertices.map(({ point: [x, y] }) => [lift(x), lift(y)])
  const relative = points.map((p) => sub(p, points[9]))
  const wall = relative[0]
  const length2 = dot(wall, wall)
  for (const i of [3, 4, 5, 6]) {
    const side = cross(wall, relative[i])
    assert.ok(side > 0n, 'strict clearance from the actual outer wall')
    if (i === 4 || i === 5) {
      const along = dot(wall, relative[i])
      assert.ok(along > 0n && along < length2, 'projection on the finite wall')
      near(Number(side) / Math.sqrt(Number(length2)) / Number(unit), gap, 2e-14)
    }
  }
  // The straight neck has positive clearance by linearity. A clockwise
  // minor arc can be closer than its endpoints only if it sweeps through
  // the radial direction toward the wall. Keep the center denominator.
  for (const i of [3, 5]) {
    const p = relative[i]
    const q = relative[i + 1]
    const [dx, dy] = sub(q, p)
    const b = -lift(vertices[i].bulge)
    assert.ok(b > 0n && b < unit)
    const den = 4n * b * unit
    const center = [-dy, dx].map(
      (n, j) => 2n * b * unit * (p[j] + q[j]) - (unit ** 2n - b ** 2n) * n,
    )
    const ray = (v) => v.map((x, j) => den * x - center[j])
    const toward = [wall[1], -wall[0]]
    const from = ray(p)
    if (cross(from, toward) <= 0n && cross(toward, ray(q)) <= 0n) {
      const h = cross(wall, center)
      assert.ok(h > 0n && h * h > length2 * dot(from, from), 'corner arc clears the wall')
    }
  }
}

function check(out, d, hole) {
  const { open, gap, t, cycles, area } = reference(d)
  const parts = out.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, cycles.length)
  assert.equal(out.contours.length, cycles.length + Number(hole))
  const [lower, upper] = cycles.map((tips) => match(parts, tips, area, hole))
  if (open) checkOpening(lower, gap)
  else {
    const span = sub(upper[0].point, lower[4].point)
    const separation = (span[1] - span[0]) / root
    assert.ok(separation > 2 * root, 'two strictly separated tips')
    near(separation, 2 * (root + t))
  }
  const frame = hole ? Math.PI * (16 + d) ** 2 : 0
  if (hole) {
    const shell = out.contours.find((c) => !c.hole)
    assert.ok(shell.closed && shell.vertices.length === 2)
    near(shell.area, frame, 2e-11)
    near(measuredArea(shell.vertices), frame, 2e-11)
  }
  near(out.area, frame + (hole ? -1 : 1) * cycles.length * area, 2e-11)
}

const ulp = 2 ** -52
const distances = [
  root - 2 ** -24,
  root - 2 ** -30,
  root - 2 ** -32,
  root - 4 * ulp,
  root - 2 * ulp,
  1.414213562373095,
  root,
  root + ulp,
  root + 3 * ulp,
  root + 2 ** -32,
  root + 2 ** -30,
  root + 2 ** -24,
]
for (const d of distances) {
  for (const hole of [false, true]) {
    for (let start = 0; start < source.length; start++) {
      test(`inclined channel d=${d} hole=${hole} start=${start}`, async () => {
        const out = await computePlanarContours({
          operation: 'offset',
          tolerance,
          distance: hole ? d : -d,
          contours: input(start, hole),
        })
        check(out, d, hole)
      })
    }
  }
}
