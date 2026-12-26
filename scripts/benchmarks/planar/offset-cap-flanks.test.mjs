import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

function ring(rows, hole = false) {
  const vertices = rows.map(([x, y, bulge], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : bulge,
  }))
  return { closed: true, vertices: hole ? vertices.reverse() : vertices }
}

async function offset(h, k, lower, upper, d, hole) {
  const contours = [
    ring(
      [
        [0, -1, -k],
        [0, 1, 0],
        [-h, 1 + upper, 0],
        [-h, -1 - lower, 0],
      ],
      hole,
    ),
  ]
  if (hole)
    contours.push(
      ring([
        [-4, 0, 1],
        [4, 0, 1],
      ]),
    )
  const result = await computePlanarContours({
    operation: 'offset',
    distance: hole ? d : -d,
    tolerance: 1e-9,
    contours,
  })
  const parts = result.contours.filter((c) => c.hole === hole)
  assert.equal(result.contours.length, parts.length + Number(hole))
  return parts
}

// In signed local coordinates z=-x, t=±y, the surviving corner has
// straight supports z=H-d, t=1+s*z-d*sqrt(1+s²). The circular cut is
// centered at (-3/4,0). Integrate the triangle minus its circular segment.
function corner(d, s) {
  const top = 1.25 - d
  const radius = 1.25 + d
  const intercept = 1 - d * Math.hypot(1, s)
  const outer = intercept + s * top
  const cut = Math.sqrt(radius ** 2 - (top + 0.75) ** 2)
  if (cut >= outer) return null
  const b = 0.75 + s * intercept
  const a = 1 + s * s
  const c = 0.75 ** 2 + intercept ** 2 - radius ** 2
  const z = (Math.sqrt(b * b - a * c) - b) / a
  const theta = Math.atan2(intercept + s * z, z + 0.75) - Math.atan2(cut, top + 0.75)
  return {
    area: ((outer - cut) * (top - z) - radius ** 2 * (theta - Math.sin(theta))) / 2,
    bulge: Math.tan(theta / 4),
  }
}

for (const hole of [false, true]) {
  // Narrow original chord. For the larger sample the two shifted
  // flanks meet above z=d, inside the expanded disk. Reference values
  // use 80-digit decimal evaluation of the exact binary64 inputs:
  // triangle minus the minor circular segment of each corner.
  for (const [size, r, k, d, cut, area] of [
    [1, 0.25, 0.01, 0.49875011891919935, 0.0024867244250393996, 1.628375389722824e-14],
    [32, 7.968, 0.004, 15.984064008534272, 0.0058776468998863185, 5.137632974850278e-13],
  ]) {
    test(`surviving corners past the half-chord hole=${hole} size=${size}`, async () => {
      const contours = [
        ring(
          [
            [0, -r, -k],
            [0, r, 0],
            [-size, size, 0],
            [-size, -size, 0],
          ],
          hole,
        ),
      ]
      if (hole)
        contours.push(
          ring([
            [-4 * size, 0, 1],
            [4 * size, 0, 1],
          ]),
        )
      const result = await computePlanarContours({
        operation: 'offset',
        distance: hole ? d : -d,
        tolerance: 1e-9,
        contours,
      })
      const parts = result.contours.filter((part) => part.hole === hole)
      assert.equal(parts.length, 2)
      for (const part of parts) {
        assert.equal(part.vertices.length, 3)
        const tip = Math.min(...part.vertices.map((v) => Math.abs(v.point[1])))
        assert.ok(Math.abs(tip - cut) < 1e-12)
        // theta - sin(theta) loses precision at these near-zero sweeps.
        // Integrate the native segment as a series in signed bulge.
        const i = part.vertices.findIndex((v) => v.bulge !== 0)
        const {
          point: [x, y],
          bulge: b,
        } = part.vertices[i]
        const [u, v] = part.vertices[(i + 1) % 3].point
        assert.ok(Math.abs(b) < 1e-6)
        const triangle = measuredArea(part.vertices.map(({ point }) => ({ point, bulge: 0 })))
        const segment = ((x - u) ** 2 + (y - v) ** 2) * b * (1 / 3 + (b * b) / 15)
        for (const value of [part.area, triangle + segment]) {
          assert.ok(Math.abs(value / area - (hole ? -1 : 1)) < 5e-6)
        }
      }
    })
  }
  for (const upper of [true, false]) {
    for (const d of [0.375, 0.4, 0.45, 0.5, 0.51]) {
      test(`unequal flanks hole=${hole} upper=${upper} d=${d}`, async () => {
        const flare = 15 / 16
        const parts = await offset(1.25, 0.5, upper ? 0 : flare, upper ? flare : 0, d, hole)
        const expected = [false, true].map((side) => corner(d, side === upper ? 0.75 : 0))
        assert.equal(parts.length, expected.filter(Boolean).length)
        for (const [i, target] of expected.entries()) {
          if (!target) continue
          const part = parts.find((p) => p.vertices.some((v) => (i ? 1 : -1) * v.point[1] > 0))
          assert.equal(part.vertices.length, 3)
          const arcs = part.vertices.filter((v) => v.bulge !== 0)
          assert.equal(arcs.length, 1)
          const sign = hole ? -1 : 1
          assert.ok(Math.abs(arcs[0].bulge + sign * target.bulge) < 1e-12)
          for (const area of [part.area, measuredArea(part.vertices)]) {
            assert.ok(Math.abs(area / target.area - sign) < 1e-10)
          }
        }
      })
    }
  }

  // The offset circle meets the opposite straight line independently
  // of either flank. Bracket their contact without rounded radii.
  for (const k of [0.25, 0.5, 0.75, 0.875, 1]) {
    test(`unequal flanks channel hole=${hole} k=${k}`, async () => {
      for (const w of [2 ** -23, 2 ** -16, 2 ** -7]) {
        for (const flare of [w, 0.125, 0.5]) {
          for (const delta of [-(2 ** -48), 0, 2 ** -48]) {
            const parts = await offset(k + w, k, 2 * flare, flare, w / 2 + delta, hole)
            assert.equal(parts.length, delta < 0 ? 1 : 2)
            if (delta < 0) continue
            const cut = Math.sqrt(2 * delta * ((1 + k * k) / k + w))
            const tips = parts
              .map(
                (p) =>
                  p.vertices.map((v) => v.point[1]).sort((a, b) => Math.abs(a) - Math.abs(b))[0],
              )
              .sort((a, b) => a - b)
            assert.ok(Math.abs(tips[0] + cut) <= 1e-12 && Math.abs(tips[1] - cut) <= 1e-12)
          }
        }
      }
    })
  }
}
