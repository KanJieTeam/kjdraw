import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

function ring(points, reverse, start) {
  const n = points.length
  const vertices = points.map((_, i) => {
    const j = (start + (reverse ? -i : i) + n) % n
    const arc = j === (reverse ? 1 : 0)
    return { point: [...points[j], 0], bulge: arc ? (reverse ? -0.5 : 0.5) : 0 }
  })
  return { closed: true, vertices }
}

function segment(half, rise, endpoint) {
  const bulge = rise / half
  const radius = (half ** 2 + rise ** 2) / (2 * rise)
  // Expand the circular segment area in bulge when the sector and
  // triangle would cancel. The leading term is 4/3 * half-chord * rise.
  const area =
    bulge < 0.001
      ? (4 * half * rise * (1 + bulge ** 2 / 5 - bulge ** 4 / 35)) / 3
      : 2 * radius ** 2 * Math.atan(bulge) - half * (radius - rise)
  return { half, rise, radius, bulge, area, left: endpoint(-half), right: endpoint(half) }
}

// Lift the actual binary64 endpoints and bulge of each step before
// subtracting. For chord length L the remaining height is bL/2 - 2d.
// Rationalize it with (bL)^2 - (4d)^2, whose sign is exact on this grid.
const unit = 1n << 128n
const lift = (x) => BigInt(x * Number(unit))

function capExcess([a, z], d) {
  const dx = lift(z.point[0]) - lift(a.point[0])
  const dy = lift(z.point[1]) - lift(a.point[1])
  const b = lift(a.bulge || z.bulge)
  return b ** 2n * (dx ** 2n + dy ** 2n) - (4n * lift(d) * unit) ** 2n
}

function refeedTarget({ vertices }, d) {
  const i = vertices.findIndex((v) => v.bulge !== 0)
  const { point: p, bulge } = vertices[i]
  const q = vertices[1 - i].point
  const [[x, y], [u, v]] = bulge > 0 ? [p, q] : [q, p]
  const b = Math.abs(bulge)
  const length = Math.hypot(u - x, v - y)
  const excess = capExcess(vertices, d)
  assert.ok(excess > 0n, 'the supplied cap must survive this step')
  const rise = Number(excess) / Number(unit ** 4n) / (2 * (b * length + 4 * d))
  // 2(R-d) - rise = L/(2b). Shift the chord inward along its right normal.
  const half = Math.sqrt((rise * length) / (2 * b))
  const tx = (u - x) / length
  const ty = (v - y) / length
  return segment(half, rise, (t) => [(x + u) / 2 + ty * d + tx * t, (y + v) / 2 - tx * d + ty * t])
}

function near(value, expected, label) {
  assert.ok(Math.abs(value / expected - 1) <= 1e-7, `${label} ${value} vs ${expected}`)
}

async function erode(input, d, tolerance, target) {
  const out = await computePlanarContours({
    operation: 'offset',
    distance: -d,
    tolerance,
    contours: [input],
  })
  assert.equal(out.receipt.resultCount, out.contours.length)
  if (target === null) {
    assert.equal(out.contours.length, 0, `a vanished cap cannot leave an island at step d=${d}`)
    assert.equal(out.area, 0)
    return
  }
  assert.equal(out.contours.length, 1, `expected one cap of area ${target.area} at step d=${d}`)
  const [{ vertices, closed, hole, area }] = out.contours
  assert.equal(closed, true)
  assert.equal(hole, false)
  assert.equal(vertices.length, 2, 'one native arc and its chord')
  const i = vertices.findIndex((v) => v.bulge > 0)
  assert.notEqual(i, -1, 'missing CCW arc')
  const { point: a, bulge: b } = vertices[i]
  const { point: z, bulge: line } = vertices[1 - i]
  assert.ok(line === 0, 'straight closing chord')
  near(b, target.bulge, 'native bulge')
  const limit = Math.min(tolerance, target.half * 1e-7)
  for (const [point, expected] of [
    [a, target.left],
    [z, target.right],
  ]) {
    assert.ok(Math.hypot(point[0] - expected[0], point[1] - expected[1]) <= limit, 'arc endpoint')
  }

  // Reintegrate the returned geometry using sweep, independent of the
  // reference area series. Some surviving areas are below 1e-17.
  const chord = Math.hypot(z[0] - a[0], z[1] - a[1])
  const radius = (chord * (1 + b * b)) / (4 * b)
  const theta = 4 * Math.atan(b)
  const delta =
    theta < 0.01
      ? theta ** 3 * (1 / 6 - theta ** 2 / 120 + theta ** 4 / 5040)
      : theta - Math.sin(theta)
  near(radius, target.radius, 'native radius')
  near((chord * b) / 2, target.rise, 'sagitta')
  near((radius ** 2 * delta) / 2, target.area, 'integrated area')
  near(area, target.area, 'ring area')
  near(out.area, target.area, 'filled area')
  return { closed, vertices }
}

const horizontal = [
  [-4096, 0],
  [4096, 0],
]
const oblique = [
  [-3072, -4096],
  [3072, 4096],
]
const first = 1024 - 2 ** -42
const next = 2 ** -43
const obliquePrefix = [960, 320 - 2 ** -44]

// In the oblique case 960 + (320 - 2^-44) rounds to 1280, the exact
// extinction distance. Use each returned chord at its actual coordinates.
for (const [name, points, steps, extinctionStep] of [
  ['4096 direct', horizontal, [first + next]],
  ['4096 refeed', horizontal, [first, next]],
  ['oblique refeed', oblique, [...obliquePrefix, 2 ** -46]],
  ['oblique strict extinction', oblique, obliquePrefix, 5.6843418789572354e-14],
]) {
  for (const reverse of [false, true]) {
    for (const start of [0, 1]) {
      test(`offset cap ${name} ${reverse ? 'CW' : 'CCW'} start=${start}`, async () => {
        let input = ring(points, reverse, start)
        for (const d of steps) {
          const target = refeedTarget(input, d)
          input = await erode(input, d, 1e-9, target)
        }
        if (extinctionStep !== undefined) {
          // The rounded second chord changes the critical distance. Prove
          // strict extinction on that chord, excluding even exact tangency.
          const excess = capExcess(input.vertices, extinctionStep)
          assert.ok(excess < 0n, 'the returned cap must be strictly past extinction')
          await erode(input, extinctionStep, 1e-9, null)
        }
      })
    }
  }
}

const h = 2 ** -22
const triangle = [
  [-4, 0],
  [4, 0],
  [-8, h],
]
const rotate = ([x, y]) => [3 * x - 4 * y, 4 * x + 3 * y]

// The arc has center (0,3) and radius 5. The sloping base is
// h*x + 12*y = 4h. The third edge is outside the surviving cap.
// Rationalize L-12 in the height 5-2d-(36-4h)/L before testing its sign.
function triangleTarget(d, scale) {
  const length = Math.hypot(12, h)
  const rise = 2 * (1 - d) + (4 * h + (3 * h ** 2) / (length + 12)) / length
  if (rise <= 0) return null
  const radius = 5 - d
  const half = Math.sqrt(rise * (2 * radius - rise))
  const depth = radius - rise
  return segment(scale * half, scale * rise, (t) => {
    const x = (12 * (t / scale) - h * depth) / length
    const y = 3 - (h * (t / scale) + 12 * depth) / length
    return scale === 1 ? [x, y] : rotate([x, y])
  })
}

for (const scale of [1, 5]) {
  const points = scale === 1 ? triangle : triangle.map(rotate)
  for (const reverse of [false, true]) {
    for (const start of [0, 1, 2]) {
      const label = `offset cap inclined base scale=${scale} ${reverse ? 'CW' : 'CCW'} start=${start}`
      for (const d of [1, 1 + h / 4]) {
        test(`${label} d=${scale * d}`, async () => {
          const target = triangleTarget(d, scale)
          assert.equal(target !== null, d === 1, 'straddle extinction')
          await erode(ring(points, reverse, start), scale * d, scale * 1e-7, target)
        })
      }
    }
  }
}
