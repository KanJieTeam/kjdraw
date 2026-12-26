import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
// The unscaled depths lie in [8, 16). Scaling by 1024 preserves this lattice.
const unit = 2 ** 49
const lift = (x) => BigInt(x * unit)
const rightDeath = 587 / 70
const leftDeath = 589 / 70 // with the left wall extended to x = -19.25

function input(left, scale, start, hole) {
  const rows = [
    [-2 - left, -13],
    [-5.5, -13],
    [-2, -1],
    [2, -1],
    [7, -13],
    [20, -13],
    [20, 13],
    [18, 13],
    [2, 1],
    [-2, 1],
    [-11, 13],
    [-2 - left, 13],
  ]
  const vertices = rows.map((_, i) => {
    const [x, y] = rows[(start + (hole ? -i : i) + rows.length) % rows.length]
    return { point: [x * scale, y * scale, 0], bulge: 0 }
  })
  const contours = [{ closed: true, vertices }]
  if (hole) {
    const frame = [-48, 48].map((x) => ({ point: [x * scale, 0, 0], bulge: 1 }))
    contours.unshift({ closed: true, vertices: frame })
  }
  return contours
}

// Write t = |x| - 2s. The translated lower and upper flanks are
// -s + (L_a*d - 12t)/a and s + (12t - L_b*d)/b. Their separation
// increases monotonically, reaching E/(ab) at the wall t = A*s - d.
function triangle(side, a, b, A, s, d) {
  const la = Math.sqrt(144 + a * a)
  const lb = Math.sqrt(144 + b * b)
  const p = 12 * (a + b)
  const q = la * b + lb * a
  const tip = (q * d - 2 * a * b * s) / p
  const wall = A * s - d
  // The tip is beyond both circular joins. Neither end of a surviving
  // triangle reaches the horizontal box edges. If wall <= tip it is gone.
  for (const [run, length] of [
    [a, la],
    [b, lb],
  ]) {
    assert.equal(length ** 2, 144 + run ** 2)
    assert.ok(tip > (12 * d) / length)
    assert.ok(Math.max(tip, wall) < run * s + ((length - run) * d) / 12)
  }
  // Use the actual binary64 depth, including the last ULP before extinction.
  const power = lift((2 * a * b + p * A) * s) - BigInt(p + q) * lift(d)
  if (power <= 0n) return null
  const e = Number(power) / unit
  const base = e / (a * b)
  const height = e / p
  const x = side * (2 * s + wall)
  const y = -s + (la * d - 12 * wall) / a
  return {
    points: [
      [x, y],
      [x, y + base],
      [x - side * height, y + (12 * height) / a],
    ],
    area: (base * height) / 2,
    edges: [base, (height * la) / a, (height * lb) / b],
  }
}

function check(out, refs, scale, d, hole) {
  const sign = hole ? -1 : 1
  const parts = out.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, refs.length, 'surviving triangles')
  assert.equal(out.contours.length, refs.length + Number(hole))
  const frame = hole ? Math.PI * (48 * scale + d) ** 2 : 0
  if (hole) {
    const shell = out.contours.find((c) => !c.hole)
    assert.ok(shell.closed && shell.vertices.length === 2)
    assert.ok(Math.abs(shell.area - frame) <= 16 * Number.EPSILON * frame)
  }
  // At these distances world-coordinate rounding dominates tiny face areas.
  // Bound it per triangle, independently of the much larger circular frame.
  const bound = 64 * Number.EPSILON * scale
  let total = frame
  let error = 16 * Number.EPSILON * frame
  for (const { points, area, edges } of refs) {
    const index = parts.findIndex((c) => c.vertices[0].point[0] * points[0][0] > 0)
    assert.ok(index >= 0, `missing triangle at x=${points[0][0]}`)
    const [ring] = parts.splice(index, 1)
    assert.ok(ring.closed && sign * ring.area > tolerance ** 2)
    assert.equal(ring.vertices.length, 3)
    for (const [i, vertex] of ring.vertices.entries()) {
      const {
        point: [x, y],
        bulge,
      } = vertex
      assert.equal(Math.abs(bulge), 0)
      const [u, v] = ring.vertices.at(i - 1).point
      assert.ok(Math.hypot(x - u, y - v) > tolerance, 'written edge length')
      assert.ok(
        points.some(([a, b]) => Math.hypot(x - a, y - b) <= bound),
        'translated flank intersection',
      )
    }
    const areaError = bound * edges.reduce((sum, edge) => sum + edge, 0)
    assert.ok(Math.abs(sign * ring.area - area) <= areaError, 'reported triangle area')
    assert.ok(
      Math.abs(sign * measuredArea(ring.vertices) - area) <= areaError,
      'written triangle area',
    )
    total += sign * area
    error += areaError
  }
  assert.ok(Math.abs(out.area - total) <= error, 'net area')
}

for (const start of [0, 5]) {
  for (const hole of [false, true]) {
    function trial(left, scale, depth) {
      const d = depth * scale
      const refs = [triangle(-1, 3.5, 9, left, scale, d), triangle(1, 5, 16, 18, scale, d)].filter(
        Boolean,
      )
      const run = () =>
        computePlanarContours({
          operation: 'offset',
          contours: input(left, scale, start, hole),
          distance: hole ? d : -d,
          tolerance,
        })
      return { d, refs, run }
    }

    // Both quotients round up to the first binary64 depth past extinction.
    for (const [left, scale, depth, count] of [
      [12, 1, rightDeath - 2 ** -30, 1],
      [12, 1024, rightDeath - 2 ** -30, 1],
      [12, 1024, rightDeath - 2 ** -31, 1],
      [12, 1024, rightDeath, 0],
      [17.25, 1, 8, 2],
      [17.25, 1, rightDeath - 2 ** -30, 2],
      [17.25, 1, rightDeath, 1],
      [17.25, 1, leftDeath - 2 ** -30, 1],
      [17.25, 1, leftDeath, 0],
    ]) {
      test(`tapered opposed left=${left} d=${depth * scale} hole=${hole} start=${start}`, async () => {
        const { d, refs, run } = trial(left, scale, depth)
        assert.equal(refs.length, count)
        for (const { edges, area } of refs) {
          assert.ok(Math.min(...edges) > tolerance && area > tolerance ** 2)
        }
        check(await run(), refs, scale, d, hole)
      })
    }

    for (const [left, scale, depth] of [
      [12, 1, rightDeath - 2 ** -33],
      [12, 1024, rightDeath - 2 ** -49],
      [17.25, 1, rightDeath - 2 ** -33],
      [17.25, 1, leftDeath - 2 ** -49],
    ]) {
      test(`tapered opposed short left=${left} d=${depth * scale} hole=${hole} start=${start}`, async () => {
        const { refs, run } = trial(left, scale, depth)
        assert.ok(
          refs.some((r) => r.area > 0 && Math.max(...r.edges) < tolerance),
          'positive triangle below writeback length',
        )
        await assert.rejects(run, {
          name: 'KJValidationError',
          message: 'Contour operation refused: World writeback collapsed a boundary edge',
          details: { status: 'refused', code: 'validation_failed' },
        })
      })
    }
  }
}
