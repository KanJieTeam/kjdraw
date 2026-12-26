import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

function input(left, right, start, hole) {
  const source = [
    [-3, 0],
    [3, 0],
    [right, 6],
    [0, 2],
    [-left, 6],
  ]
  const vertices = source.map((_, i) => {
    const j = (start + (hole ? -i : i) + source.length) % source.length
    return { point: [...source[j], 0], bulge: 0 }
  })
  const contours = [{ closed: true, vertices }]
  if (hole) {
    const frame = [-32, 32].map((x) => ({ point: [x, 0, 0], bulge: 1 }))
    contours.unshift({ closed: true, vertices: frame })
  }
  return contours
}

// Reflect the left half onto x >= 0. The shifted outer wall and roof
// satisfy 6x - (w-3)y = wall and wy - 4x = roof, respectively.
function half(w, d, cut) {
  const m = w - 3
  const length = Math.hypot(w, 4)
  const wall = 18 - d * Math.hypot(6, m)
  const roof = 2 * w - d * length
  const foot = (wall + m * d) / 6
  const y = (6 * roof + 4 * wall) / (6 * w - 4 * m)
  const x = (wall + m * y) / 6
  const tx = (4 * d) / length
  const ty = 2 - (w * d) / length
  assert.ok(cut < tx && tx < x && y > ty && ty > d)

  // Integrate 2-d-sqrt(d²-x²) up to the tangent. The signed triangle
  // accounts for either direction of the outer wall's lean.
  const integral = (u) =>
    (2 - d) * u - (u * Math.sqrt(d * d - u * u) + d * d * Math.asin(u / d)) / 2
  const area =
    integral(tx) - integral(cut) + ((x - tx) * (ty + y - 2 * d) + (foot - x) * (y - d)) / 2
  return { foot, x, y, tx, ty, area }
}

function near(actual, expected, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${actual} vs ${expected} ± ${limit}`)
}

// Normalize to CCW with the actual horizontal floor first.
function cycle(ring) {
  const v = ring.vertices.map(({ point: [x, y], bulge }, i) => [
    x,
    y,
    ring.hole ? -ring.vertices.at(i - 1).bulge : bulge,
  ])
  if (ring.hole) v.reverse()
  const start = v.findIndex(([x, y, k], i) => {
    const [u, z] = v[(i + 1) % v.length]
    return k === 0 && y === z && u > x
  })
  assert.ok(start >= 0, 'horizontal floor')
  return v.slice(start).concat(v.slice(0, start))
}

// Clear the positive rational quadratic denominator. The signed height
// has numerator D*a*(1-t)² + M*t*(1-t) + D*c*t². Its minimum sign
// must survive binary64 writeback even for a sub-ulp opening.
const unit = 1n << 128n
const lift = (x) => BigInt(x * Number(unit))
function checkArc([x, y, k], [u, v], floor, d, open) {
  const dx = u - x
  const dy = v - y
  assert.ok(k < 0 && -dx * (1 - k * k) > Math.abs(2 * k * dy), 'x-monotone concave arc')
  const f = (1 - k * k) / (4 * k)
  near((x + u) / 2 - f * dy, 0)
  near((y + v) / 2 + f * dx, 2)
  near((Math.hypot(dx, dy) * (1 + k * k)) / (-4 * k), d)
  const a = lift(y) - lift(floor)
  const c = lift(v) - lift(floor)
  const b = lift(k)
  const m = (unit ** 2n - b ** 2n) * (a + c) - 2n * b * unit * (lift(u) - lift(x))
  assert.ok(open ? a > 0n && c > 0n : a * c === 0n && a + c > 0n, 'apex endpoints')
  assert.ok(m >= 0n || m * m < 4n * (unit ** 2n + b ** 2n) ** 2n * a * c, 'arc crosses floor')
}

function check(out, left, right, d, hole) {
  // 1-d is exact throughout this interval. Factor d²-(2-d)² before sqrt.
  const gap = 2 * (1 - d)
  const cut = Math.sqrt(Math.max(0, -2 * gap))
  const l = half(left, d, cut)
  const r = half(right, d, cut)
  const open = gap > 0
  const parts = out.contours
    .filter((c) => c.hole === hole)
    .map((ring) => ({ ring, v: cycle(ring) }))
  parts.sort((a, b) => a.v[0][0] - b.v[0][0])
  assert.equal(parts.length, open ? 1 : 2, `component count at gap ${gap}`)
  assert.equal(out.contours.length, parts.length + Number(hole))
  if (!open) {
    const [a, b] = [parts[0].v[1], parts[1].v[0]]
    if (gap === 0) assert.ok(a[0] === b[0] && a[1] === b[1], 'shared contact')
    else assert.ok(a[0] < 0 && b[0] > 0, 'strictly separated lips')
    near(b[0] - a[0], 2 * cut)
  }
  const sign = hole ? -1 : 1
  for (const [i, { ring, v }] of parts.entries()) {
    assert.ok(ring.closed)
    const hasLeft = open || i === 0
    const hasRight = open || i === 1
    const begin = hasRight ? 3 : 1
    const end = v.length - (hasLeft ? 2 : 0)
    assert.ok(end > begin && end - begin <= (open ? 2 : 1), 'native apex arc')
    near(v[0][1], d)
    near(v[0][0], hasLeft ? -l.foot : cut)
    near(v[1][0], hasRight ? r.foot : -cut)
    if (hasRight) {
      near(v[2][0], r.x)
      near(v[2][1], r.y)
      near(v[begin][0], r.tx)
      near(v[begin][1], r.ty)
    }
    if (hasLeft) {
      near(v.at(-1)[0], -l.x)
      near(v.at(-1)[1], l.y)
      near(v[end][0], -l.tx)
      near(v[end][1], l.ty)
    }
    for (const [j, p] of v.entries()) {
      if (j < begin || j >= end) assert.equal(Math.abs(p[2]), 0)
      else checkArc(p, v[(j + 1) % v.length], v[0][1], d, open)
    }
    const area = sign * (open ? l.area + r.area : i === 0 ? l.area : r.area)
    near(ring.area, area)
    near(measuredArea(ring.vertices), area)
  }
  const frame = hole ? Math.PI * (32 + d) ** 2 : 0
  if (hole) near(out.contours.find((c) => !c.hole).area, frame, 1e-11)
  near(out.area, frame + sign * (l.area + r.area), hole ? 1e-11 : 4e-12)
}

const distances = [
  1 - 2 ** -29,
  1 - 2 ** -31,
  1 - 2 ** -53,
  1,
  1 + 2 ** -52,
  1 + 2 ** -31,
  1 + 2 ** -29,
]
for (const [left, right] of [
  [3, 3 + 2 ** -51],
  [3, 4],
  [4, 2.5],
]) {
  for (const hole of [false, true]) {
    for (let start = 0; start < 5; start++) {
      for (const d of distances) {
        test(`skew apex left=${left} right=${right} hole=${hole} start=${start} d=${d}`, async () => {
          const out = await computePlanarContours({
            operation: 'offset',
            distance: hole ? d : -d,
            tolerance: 1e-9,
            contours: input(left, right, start, hole),
          })
          check(out, left, right, d, hole)
        })
      }
    }
  }
}
