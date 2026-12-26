import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const source = [
  [-3.5, 0, -1],
  [3.5, 0, 0],
  [3.5, 2.375, 0],
  [0, 5, 0],
  [-3.5, 2.375, 0],
]
const tolerance = 1e-9

function ring(rows, hole = false, start = 0) {
  const v = rows.map(([x, y, b], i) => ({ point: [x, y, 0], bulge: hole ? -rows.at(i - 1)[2] : b }))
  if (hole) v.reverse()
  return { closed: true, vertices: [...v.slice(start), ...v.slice(0, start)] }
}

// Both inclined walls have unit normals (±3/5,4/5) and are exactly
// four units from the origin. At d=1/4 they touch the same concave
// semicircle at two distinct points. The three resulting corners do
// not vanish together. Each reference cycle ends with a clockwise arc.
function expected(d) {
  const r = 3.5 + d
  const x = 3.5 - d
  const y = Math.sqrt(14 * d)
  const h = 4 - d
  const side = [x, 2.375 - 0.5 * d]
  const peak = [0, 5 - 1.25 * d]
  const mirror = ([u, v]) => [-u, v]
  const cycles = []
  if (d < 0.25) {
    cycles.push([[x, y], side, peak, mirror(side), [-x, y]])
  } else {
    // Rationalized circle/line discriminant also works one ULP past contact.
    const half = Math.sqrt(15 * (d - 0.25))
    const cut = (t) => [(3 * h + 4 * t) / 5, (4 * h - 3 * t) / 5]
    if (peak[1] > r) cycles.push([cut(-half), peak, mirror(cut(-half))])
    if (side[1] ** 2 > 14 * d) {
      const right = [[x, y], side, cut(half)]
      cycles.push(right, right.toReversed().map(mirror))
    }
  }
  return cycles.map((points) => {
    const det = ([a, b], [c, f]) => a * f - b * c
    const a = points.at(-1),
      b = points[0]
    const angle = Math.atan2(Math.abs(det(a, b)), a[0] * b[0] + a[1] * b[1])
    const twice = points.reduce((s, v, i) => s + det(points.at(i - 1), v), 0)
    return { points, area: (twice - r * r * (angle - Math.sin(angle))) / 2, k: Math.tan(angle / 4) }
  })
}

function near(actual, expected, err = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= err, `${actual} vs ${expected}`)
}

function checkParts(parts, hole, d, dx = 0) {
  const sign = hole ? -1 : 1
  const targets = expected(d)
  assert.equal(parts.length, targets.length, 'number of surviving islands or holes')
  for (const { points, area, k } of targets) {
    const matches = parts.filter((c) =>
      points.every(([x, y]) =>
        c.vertices.some(({ point: [u, v] }) => Math.hypot(u - dx - x, v - y) < 2e-12),
      ),
    )
    assert.equal(matches.length, 1, 'unique owner of the expected endpoints')
    assert.equal(matches[0].hole, hole)
    const [{ vertices, area: reported }] = matches
    assert.equal(vertices.length, points.length)
    const arcs = vertices.filter((v) => v.bulge !== 0)
    assert.equal(arcs.length, 1)
    near(arcs[0].bulge, -sign * k)
    near(reported, sign * area)
    near(measuredArea(vertices), sign * area)
    if (d === 0.25 - 2 ** -55) {
      // Here the emitted walls round to the exact tangent-case lines.
      // Prove a positive gap on both of them with the emitted bulge.
      const [x, y] = arcs[0].point
      const tip = vertices.find((v) => v.point[0] === 0)
      assert.equal(tip.point[1], 4.6875)
      for (const t of [-1, 1])
        assert.ok(vertices.some((v) => v.point[0] === t * 3.25 && v.point[1] === 2.25))
      assert.ok(vertices.some((v) => v.point[0] === -x && v.point[1] === y))
      const scale = 2 ** 56
      const [S, X, Y, H, K] = [1, Math.abs(x), y, tip.point[1], Math.abs(arcs[0].bulge)].map((v) =>
        BigInt(v * scale),
      )
      assert.ok(
        8n * S * K * (H - Y) > X * (S * S + 9n * K * K),
        'positive clearance after world writeback',
      )
    }
  }
  return sign * targets.reduce((a, t) => a + t.area, 0)
}

function check(result, hole, d) {
  const parts = result.contours.filter((c) => c.hole === hole)
  assert.equal(result.contours.length, parts.length + Number(hole))
  const frame = hole ? Math.PI * (12 + d) ** 2 : 0
  near(result.area, frame + checkParts(parts, hole, d), 2e-11)
}

for (const hole of [false, true]) {
  for (const start of [0, 2, 4]) {
    for (const d of [0.25 - 2 ** -55, 0.25, 0.25 + 2 ** -54, 0.32, 0.36, 0.65, 0.67]) {
      test(`two wall contacts hole=${hole} start=${start} d=${d}`, async () => {
        const contours = [ring(source, hole, start)]
        if (hole)
          contours.push(
            ring([
              [-12, 0, 1],
              [12, 0, 1],
            ]),
          )
        const result = await computePlanarContours({
          operation: 'offset',
          tolerance,
          contours,
          distance: hole ? d : -d,
        })
        check(result, hole, d)
      })
    }
  }
}

// Two disjoint copies share concentric ancestors. Their shrinking
// components follow 2,2,6,6,2,2,0 regardless of their nesting depth.
// Only feed back the actual vertices, never the ideal reference cycles.
for (let depth = 0; depth <= 5; depth++) {
  for (const start of [0, 3]) {
    test(`nested channels depth=${depth} seam=${start} seven offsets`, async () => {
      const hole = depth % 2 === 1
      const centers = [-6, 6]
      const direction = hole ? 1 : -1
      const shells = Array.from({ length: depth }, (_, i) => ({
        r: 14 + 6 * i,
        inner: Boolean(i % 2) === hole,
      }))
      let contours = centers.map((dx) =>
        ring(
          source.map(([x, y, k]) => [x + dx, y, k]),
          hole,
          start,
        ),
      )
      for (const { r, inner } of shells)
        contours.push(
          ring(
            [
              [-r, 0, 1],
              [r, 0, 1],
            ],
            inner,
          ),
        )
      if (start) contours.reverse()
      let d = 0
      for (const step of [0.125, 0.1, 0.03125, 0.0625, 0.05, 0.25, 0.0625]) {
        d += step
        const result = await computePlanarContours({
          operation: 'offset',
          tolerance,
          distance: direction * step,
          contours,
        })
        const disks = result.contours.filter((c) => c.vertices.length === 2)
        const parts = result.contours.filter((c) => c.vertices.length !== 2)
        assert.equal(disks.length, depth)
        let total = 0
        for (const { r, inner } of shells) {
          const sign = inner ? -1 : 1
          const radius = r + sign * direction * d
          const expectedArea = sign * Math.PI * radius ** 2
          const matches = disks.filter((c) =>
            c.vertices.every(({ point: [x, y] }) => Math.abs(Math.hypot(x, y) - radius) < 2e-12),
          )
          assert.equal(matches.length, 1)
          assert.equal(matches[0].hole, inner)
          near(matches[0].area, expectedArea, 2e-11)
          near(measuredArea(matches[0].vertices), expectedArea, 2e-11)
          total += expectedArea
        }
        assert.equal(parts.length, 2 * expected(d).length)
        for (const dx of centers) {
          const local = parts.filter((c) => c.vertices.every((v) => v.point[0] * dx > 0))
          total += checkParts(local, hole, d, dx)
        }
        near(result.area, total, 4e-11)
        contours = result.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      }
    })
  }
}
