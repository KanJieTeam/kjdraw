import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const eps = 1e-7
const delta = 2 ** -28
const ys = [-24, -12, -10, -4, -2, 6, 8, 24]
const frameRadius = 64

// The transverse cuts are independent. In a bay the expanded outer
// disk removes one circular segment from a rectangle. Each neck then
// adds a pair of circular wedges and, if open, a narrow rectangle.
function bayArea(i, d, bulges) {
  const half = (ys[2 * i + 1] - ys[2 * i]) / 2
  const k = bulges[i]
  const rect = 2 * (half - d)
  if (!k) return rect * (24 - 2 * d)
  const radius = (half * (1 + k * k)) / (2 * k) + d
  const center = 24 + (half * (1 - k * k)) / (2 * k)
  const angle = Math.asin((half - d) / radius)
  return rect * (center - d) - radius ** 2 * (angle + Math.cos(angle) * Math.sin(angle))
}

function reference(gaps, d, bulges) {
  let area = bayArea(0, d, bulges)
  const pieces = []
  let start = ys[0] + d
  for (const [i, g] of gaps.entries()) {
    const t = ys[2 * i + 1],
      u = ys[2 * i + 2]
    const cut = g < 0 ? Math.sqrt(-g * (2 * d + g)) : 0
    const wedge =
      (d + g) * (d - cut) -
      (Math.PI * d * d) / 4 +
      (cut * Math.sqrt(d * d - cut * cut) + d * d * Math.asin(cut / d)) / 2
    area += wedge
    if (g > 0) area += g * (u - t)
    else {
      pieces.push({ area, start, end: t - cut })
      area = 0
      start = u + cut
    }
    area += wedge + bayArea(i + 1, d, bulges)
  }
  pieces.push({ area, start, end: ys.at(-1) - d })
  return pieces
}

function contours(gaps, d, a, b, hole, bulges) {
  const xs = [0, ...gaps.map((g) => 2 * d + g), 0]
  const rows = bulges.flatMap((k, i) => {
    const [s, t] = ys.slice(2 * i, 2 * i + 2)
    return [
      [xs[i], s, 0],
      [24, s, -k],
      [24, t, 0],
      [xs[i + 1], t, 0],
    ]
  })
  const vertices = rows.map(([x, y, k], i) => ({
    point: [a * x - b * y, b * x + a * y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : k,
  }))
  const channel = { closed: true, vertices: hole ? vertices.reverse() : vertices }
  if (!hole) return [channel]
  const r = frameRadius * Math.hypot(a, b)
  return [{ closed: true, vertices: [-r, r].map((x) => ({ point: [x, 0, 0], bulge: 1 })) }, channel]
}

for (const bulges of [
  [0.25, 0, 0.5, 0.125],
  [0, 0, 0, 0],
]) {
  for (const [a, b] of [
    [1, 0],
    [3, 4],
    [4, -3],
  ]) {
    for (const hole of [false, true]) {
      for (const gaps of [
        [-delta, 0, delta],
        [0, delta, -delta],
        [delta, -delta, 0],
        [-delta, -delta, -delta],
        [delta, delta, delta],
      ]) {
        test(`concurrent necks (${a},${b}) arcs=${bulges.some(Boolean)} hole=${hole} signs=${gaps.map(Math.sign)}`, async () => {
          const d = 1.125
          const scale = Math.hypot(a, b)
          const sign = hole ? -1 : 1
          const result = await computePlanarContours({
            operation: 'offset',
            contours: contours(gaps, d, a, b, hole, bulges),
            distance: -sign * d * scale,
            tolerance: eps,
          })
          const parts = result.contours
            .filter((c) => c.hole === hole)
            .map((c) => {
              const yy = c.vertices.map(({ point: [x, y] }) => (a * y - b * x) / (scale * scale))
              return { c, start: Math.min(...yy), end: Math.max(...yy) }
            })
            .sort((u, v) => u.start - v.start)
          const refs = reference(gaps, d, bulges)
          assert.equal(parts.length, refs.length)
          assert.equal(result.contours.length, refs.length + Number(hole))
          for (const [i, { c, start, end }] of parts.entries()) {
            const ref = refs[i]
            assert.ok(c.closed && sign * c.area > 0)
            assert.ok(
              Math.abs(start - ref.start) < 1e-11 && Math.abs(end - ref.end) < 1e-11,
              'two finite cuts',
            )
            assert.ok(Math.abs((sign * c.area) / (scale * scale) - ref.area) < 1e-11, 'bay area')
            assert.ok(Math.abs(measuredArea(c.vertices) - c.area) < 1e-9, 'native arc integral')
          }
          const frame = hole ? Math.PI * (frameRadius + d) ** 2 : 0
          const total = frame + sign * refs.reduce((sum, r) => sum + r.area, 0)
          assert.ok(Math.abs(result.area / (scale * scale) - total) < 1e-10, 'complement area')
        })
      }
    }
  }
}
