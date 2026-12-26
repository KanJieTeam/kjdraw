import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

// The split base passes through the seam. The three circular supports
// have (center x, center y, radius) as below. Above y=0 each cap is
// independent, so the three exact extinction depths are 3, 4 and 6.
const profile = [
  [0, -2, 0],
  [96, -2, 0],
  [34, 0, 1],
  [14, 0, 0],
  [6, 0, 1],
  [-6, 0, 0],
  [-16, 0, 0.5],
  [-32, 0, 0],
  [-96, -2, 0],
]
const supports = [
  [-24, -6, 10],
  [0, 0, 6],
  [24, 0, 10],
]

function reference(depth) {
  const caps = []
  for (const [x, y, radius] of supports) {
    const r = radius - depth
    const h = depth - 2 - y
    if (r <= h) continue
    const half = Math.sqrt((r - h) * (r + h))
    const area = r * r * Math.atan2(half, h) - h * half
    caps.push({ x, half, area, bulge: half / (r + h) })
  }
  return caps
}

function close(actual, expected, label) {
  assert.ok(
    Math.abs(actual - expected) <= 2e-10 * Math.max(1, Math.abs(expected)),
    `${label} ${actual} vs ${expected}`,
  )
}

for (const sign of [-1, 1]) {
  const radii = sign < 0 ? [512, 256] : [1024, 512, 256]
  for (const [a, b, scale] of [
    [1, 0, 1],
    [3, 4, 5],
  ]) {
    const ring = (rows, hole) => {
      const vertices = rows.map(([x, y, bulge], i) => ({
        point: [a * x - b * y, b * x + a * y, 0],
        bulge: hole ? -rows.at(i - 1)[2] : bulge,
      }))
      return { closed: true, vertices: hole ? vertices.reverse() : vertices }
    }
    for (const depths of [[2, 2.5, 3.5, 4.5, 5.5, 6.5], [2, 4], [2, 6], [3], [4], [6]]) {
      test(`offset nested caps sign=${sign} scale=${scale} depths=${depths.join('/')}`, async () => {
        const frames = radii.map((r, i) =>
          ring(
            [
              [-r, 0, 1],
              [r, 0, 1],
            ],
            i % 2 === 1,
          ),
        )
        let contours = [ring(profile, sign > 0), ...frames.reverse()]
        let previous = 0
        for (const depth of depths) {
          const result = await computePlanarContours({
            operation: 'offset',
            distance: scale * sign * (depth - previous),
            tolerance: 1e-9,
            contours,
          })
          const expected = reference(depth)
          const ordered = result.contours.toSorted((l, r) => Math.abs(r.area) - Math.abs(l.area))
          assert.equal(ordered.length, radii.length + expected.length, 'full nesting count')
          const unit = scale ** 2
          let sum = 0
          for (const [i, radius] of radii.entries()) {
            const winding = i % 2 ? -1 : 1
            const area = winding * Math.PI * (radius + winding * sign * depth) ** 2
            assert.equal(ordered[i].hole, winding < 0)
            close(ordered[i].area / unit, area, 'ancestor area')
            sum += area
          }
          const project = ([x, y]) => [(a * x + b * y) / unit, (a * y - b * x) / unit]
          const caps = ordered.slice(radii.length)
          caps.sort((l, r) => project(l.vertices[0].point)[0] - project(r.vertices[0].point)[0])
          for (const [i, cap] of caps.entries()) {
            const { x, half, area, bulge } = expected[i]
            assert.equal(cap.hole, sign > 0)
            assert.equal(cap.vertices.length, 2)
            const arc = cap.vertices.find((v) => v.bulge !== 0)
            const line = cap.vertices.find((v) => v.bulge === 0)
            close(arc.bulge, -sign * bulge, 'native bulge')
            for (const [v, dx] of [
              [arc, -sign * half],
              [line, sign * half],
            ]) {
              const [u, w] = project(v.point)
              close(u, x + dx, 'endpoint x')
              close(w, depth - 2, 'endpoint y')
            }
            close(cap.area / unit, -sign * area, 'local area')
            close(measuredArea(cap.vertices) / unit, -sign * area, 'integrated local area')
            sum -= sign * area
          }
          close(result.area / unit, sum, 'net area')
          contours = result.contours.map(({ closed, vertices }) => ({ closed, vertices })).reverse()
          previous = depth
        }
      })
    }
  }
}
