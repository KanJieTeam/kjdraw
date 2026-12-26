import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const source = [
  [-3, 0],
  [3, 0],
  [3, 6],
  [0, 2],
  [-3, 6],
]
const first = 5 / 8
const tolerance = 1e-9
const unit = 1n << 128n
const lift = (x) => BigInt(x * Number(unit))

function input(start, hole) {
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

function offset(contours, d, hole) {
  return computePlanarContours({
    operation: 'offset',
    distance: hole ? d : -d,
    tolerance,
    contours: contours.map(({ closed, vertices }) => ({ closed, vertices })),
  })
}

function near(actual, expected, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${actual} vs ${expected} ± ${limit}`)
}

// Traverse each inset CCW, starting with the floor from left to right.
function rows(ring) {
  const v = ring.vertices.map(({ point: [x, y], bulge }, i) => [
    x,
    y,
    ring.hole ? -ring.vertices.at(i - 1).bulge : bulge,
  ])
  if (ring.hole) v.reverse()
  const start = v.findIndex(([x, y, b], i) => {
    const [u, w] = v[(i + 1) % v.length]
    return b === 0 && y === w && x < u
  })
  assert.ok(start >= 0, 'horizontal floor')
  return v.slice(start).concat(v.slice(0, start))
}

// A clockwise, x-monotone arc has its lowest point at the vertical
// radius or an endpoint. Keep the center denominator until the power
// comparison, including both advances of the re-fed floor and arc.
function clearance([x, y, b], [u, v], floor, step = 0) {
  const [X, Y, U, V, k] = [x, y, u, v, -b].map(lift)
  const f = unit ** 2n - k ** 2n
  const den = 4n * k * unit
  const rise = 2n * k * unit * (V - Y)
  assert.ok(k > 0n && (X - U) * f > (rise < 0n ? -rise : rise), 'monotone concave arc')
  const cx = (den * (X + U)) / 2n + f * (V - Y)
  const cy = (den * (Y + V)) / 2n + f * (X - U)
  const level = lift(floor) + 2n * lift(step)
  if (cx < U * den || cx > X * den) {
    return Number((Y < V ? Y : V) - level) / Number(unit)
  }
  const height = cy - den * level
  const r2 = (den * X - cx) ** 2n + (den * Y - cy) ** 2n
  assert.ok(height > 0n)
  return Number(height ** 2n - r2) / (Number(height) + Math.sqrt(Number(r2))) / Number(den * unit)
}

function reference(step, prefix) {
  const d = prefix ? first + step : step
  let gap = 2 * (1 - d)
  let radius = d
  if (prefix) {
    // At step=3/8 a single ulp in the first bulge can change the sign.
    const [p, q] = prefix.slice(3, 5)
    gap = clearance(p, q, prefix[0][1], step)
    radius = step + (Math.hypot(p[0] - q[0], p[1] - q[1]) * (1 + p[2] ** 2)) / (-4 * p[2])
  }
  const cut = gap < 0 ? Math.sqrt(-gap * (2 * radius + gap)) : 0
  const join = (4 * d) / 5
  const wall = 3 - d
  // Integrate half the area from the central cut to the tangent,
  // then to the wall under the line 3y = 4x + 6 - 5d.
  const primitive = (x) =>
    (radius + gap) * x -
    (x * Math.sqrt(radius ** 2 - x ** 2) + radius ** 2 * Math.asin(x / radius)) / 2
  const height = (x) => (4 * x + 6 - 8 * d) / 3
  const half =
    primitive(join) - primitive(cut) + ((wall - join) * (height(join) + height(wall))) / 2
  return { d, gap, radius, cut, join, wall, half }
}

function check(out, hole, ref) {
  const { d, gap, radius, cut, join, wall, half } = ref
  const parts = out.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, gap > 0 ? 1 : 2, `component count at gap ${gap}`)
  assert.equal(out.contours.length, parts.length + Number(hole))
  const sign = hole ? -1 : 1
  const frame = hole ? Math.PI * (32 + d) ** 2 : 0
  if (hole) near(out.contours.find((c) => !c.hole).area, frame, 1e-11)
  const cycles = parts.map(rows).sort((a, b) => a[0][0] - b[0][0])
  if (gap <= 0) {
    const [left, right] = [cycles[0][1], cycles[1][0]]
    if (gap === 0) assert.ok(left[0] === right[0] && left[1] === right[1], 'shared contact')
    else assert.ok(left[0] < right[0], 'strictly separated lips')
    near(right[0] - left[0], 2 * cut)
  }
  for (const [i, v] of cycles.entries()) {
    const left = gap > 0 || i === 0
    const right = gap > 0 || i === 1
    near(v[0][0], left ? -wall : cut)
    near(v[1][0], right ? wall : -cut)
    near(v[0][1], d)
    const begin = right ? 3 : 1
    const end = v.length - (left ? 2 : 0)
    assert.ok(end > begin && end - begin <= (gap > 0 ? 2 : 1), 'native apex arc')
    if (right) {
      near(v[2][0], wall)
      near(v[2][1], 6 - 3 * d)
      near(v[begin][0], join)
    }
    if (left) {
      near(v.at(-1)[0], -wall)
      near(v.at(-1)[1], 6 - 3 * d)
      near(v[end][0], -join)
    }
    let minimum = Infinity
    for (const [j, p] of v.entries()) {
      const q = v[(j + 1) % v.length]
      if (j < begin || j >= end) {
        assert.equal(Math.abs(p[2]), 0)
        continue
      }
      const f = (1 - p[2] ** 2) / (4 * p[2])
      near((p[0] + q[0]) / 2 - f * (q[1] - p[1]), 0)
      near((p[1] + q[1]) / 2 + f * (q[0] - p[0]), 2)
      near((Math.hypot(p[0] - q[0], p[1] - q[1]) * (1 + p[2] ** 2)) / (-4 * p[2]), radius)
      minimum = Math.min(minimum, clearance(p, q, v[0][1]))
    }
    if (gap > 0) assert.ok(minimum > 0, 'strict clearance along the entire apex')
    else assert.equal(minimum, 0, 'cut arc ends on the floor without crossing it')
    near(minimum, Math.max(0, gap), 4e-15)
  }
  for (const ring of parts) {
    assert.ok(ring.closed)
    const area = sign * (gap > 0 ? 2 : 1) * half
    near(ring.area, area)
    near(measuredArea(ring.vertices), area)
  }
  near(out.area, frame + sign * 2 * half, hole ? 1e-11 : 4e-12)
  return cycles[0]
}

for (const hole of [false, true]) {
  for (let start = 0; start < source.length; start++) {
    for (const refeed of [false, true]) {
      const at = refeed ? 1 - first : 1
      const below = refeed ? 2 ** -54 : 2 ** -53
      const above = refeed ? 2 ** -54 : 2 ** -52
      const shifts = [-(2 ** -29), -(2 ** -31), -below, 0, above, 2 ** -31, 2 ** -29]
      for (const shift of shifts) {
        const step = at + shift
        test(`tapered apex hole=${hole} start=${start} refeed=${refeed} step=${step}`, async () => {
          let contours = input(start, hole)
          let prefix
          if (refeed) {
            const mid = await offset(contours, first, hole)
            prefix = check(mid, hole, reference(first))
            assert.equal(prefix.length, 6, 'one incoming 106-degree arc')
            contours = mid.contours
          }
          const ref = reference(step, prefix)
          check(await offset(contours, step, hole), hole, ref)
        })
      }
    }
  }
}
