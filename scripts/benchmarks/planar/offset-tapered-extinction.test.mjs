import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const ulp = 2 ** -52
const point = (x, y, bulge = 0) => ({ point: [x, y, 0], bulge })

function input(h, hole, start) {
  const v = [
    point(-2, -h),
    point(2, -h),
    point(2, -2),
    point(0, -1),
    point(0, 1),
    point(2, 2),
    point(2, h),
    point(-2, h),
  ]
  const vertices = v.map((_, i) => v[(start + (hole ? -i : i) + v.length) % v.length])
  const contours = [{ closed: true, vertices }]
  if (hole) contours.unshift({ closed: true, vertices: [point(-16, 0, 1), point(16, 0, 1)] })
  return contours
}

// d > 1 seals the neck. Above (0,1), the forbidden envelope increases
// along sqrt(d²-x²) to x=-d/sqrt(5), then along (x+sqrt(5)d)/2.
// It suffices to test the leftmost corner (d-2,h-d). Reflect for the lower bay.
function reference(h, d) {
  assert.ok(d > 1 && d < 2)
  const unit = 1n << 52n
  const D = BigInt(d / ulp)
  const A = 2n * unit - D
  const a = 2 - d
  let leg,
    angle = 0
  if (h === 3) {
    // Both endpoints lie on the finite corner arc. Rationalize a-sqrt(d²-a²).
    assert.ok(D * D < 5n * A * A && 5n * A * A < 4n * D * D)
    const power = 2n * A * A - D * D
    if (power <= 0n) return { state: 'gone', area: 0 }
    const sum = a + 2 * Math.sqrt(d - 1)
    leg = Number(power) / Number(unit ** 2n) / sum
    angle = 2 * Math.atan2(leg, sum)
  } else {
    // Beyond the tangency, the two legs are L and 2L. The sloped side
    // meets the top before the right wall. L=(8-3d-sqrt(5)d)/2.
    assert.equal(h, 4)
    assert.ok(5n * A * A < D * D && (4n * unit - D) ** 2n < 5n * D * D)
    const power = (8n * unit - 3n * D) ** 2n - 5n * D * D
    if (power <= 0n) return { state: 'gone', area: 0 }
    leg = Number(power) / Number(unit ** 2n) / (2 * (8 - 3 * d + Math.sqrt(5) * d))
  }
  const width = h === 3 ? leg : 2 * leg
  const segment = angle < 0.001 ? (angle ** 3 / 6) * (1 - angle ** 2 / 20) : angle - Math.sin(angle)
  const area = (width * leg - d ** 2 * segment) / 2
  assert.ok(area > 0)
  const state = leg <= tolerance ? 'short' : area <= tolerance ** 2 ? 'area' : 'alive'
  return { state, area, leg, width, k: Math.tan(angle / 4) }
}

function near(actual, expected, budget) {
  assert.ok(Math.abs(actual - expected) <= budget, `${actual} vs ${expected} ± ${budget}`)
}

function checkBay(ring, side, sign, h, d, ref) {
  const v = ring.vertices
  assert.equal(v.length, 3)
  const x = d - 2
  const y = h - d
  const error = 4 * 2 ** -51 // four ulps at the larger world ordinate
  const i = v.findIndex(({ point: [u, w] }) => Math.hypot(u - x, side * w - y) <= error)
  assert.ok(i >= 0, 'missing outer corner')
  const step = side * sign
  const [corner, wall, cap] = [v[i], v[(i + step + 3) % 3], v[(i - step + 3) % 3]]
  for (const [p, dx, dy] of [
    [wall, 0, ref.leg],
    [cap, ref.width, 0],
  ]) {
    near(p.point[0], x + dx, error)
    near(side * p.point[1], y - dy, error)
  }
  for (const [p, q] of [
    [corner, wall],
    [wall, cap],
    [cap, corner],
  ]) {
    assert.ok(Math.hypot(p.point[0] - q.point[0], p.point[1] - q.point[1]) > tolerance)
  }
  const arcs = v.filter((p) => p.bulge !== 0)
  assert.equal(arcs.length, h === 3 ? 1 : 0)
  if (h === 3) {
    assert.equal(arcs[0], step === 1 ? wall : cap)
    near(-sign * arcs[0].bulge, ref.k, error)
  }
  assert.ok(sign * ring.area > tolerance ** 2)
  near(sign * ring.area, ref.area, 4 * error * ref.leg)
  near(measuredArea(v), ring.area, ref.area * 1e-8)
}

function check(out, h, d, hole, ref) {
  const rings = out.contours.filter((c) => c.hole === hole)
  assert.equal(rings.length, ref.state === 'alive' ? 2 : 0, 'surviving bays')
  assert.equal(out.contours.length, rings.length + Number(hole))
  assert.ok(out.contours.every((c) => c.closed))
  const sign = hole ? -1 : 1
  rings.sort((a, b) => a.vertices[0].point[1] - b.vertices[0].point[1])
  rings.forEach((c, i) => checkBay(c, i ? 1 : -1, sign, h, d, ref))
  const frame = hole ? Math.PI * (16 + d) ** 2 : 0
  if (hole) near(out.contours.find((c) => !c.hole).area, frame, 2e-12)
  near(out.area, frame + 2 * sign * ref.area, hole ? 2e-12 : 8 * 2 ** -49 * (ref.leg ?? 0))
}

// These rounded constants land on opposite sides of their exact roots.
// For the arc, a leg just above eps can still leave area below eps².
const arc = 4 - 2 * Math.SQRT2
const line = 8 / (3 + Math.sqrt(5))
const grid = 2 ** -36
for (const [h, d, state, starts = 1] of [
  [3, 1.125, 'alive'],
  [3, arc - 2 ** -31, 'alive'],
  [3, arc - 29 * grid, 'alive'],
  [3, arc - 28 * grid, 'area'],
  [3, arc - 16 * grid, 'short'],
  [3, arc, 'short'],
  [3, arc + ulp, 'gone'],
  [4, 1.5, 'alive'],
  [4, 1.527864044, 'alive'],
  [4, line - 2 ** -30, 'alive', 8],
  [4, line - 27 * grid, 'alive'],
  [4, line - 26 * grid, 'short'],
  [4, line - ulp, 'short'],
  [4, line, 'gone'],
]) {
  for (const hole of [false, true]) {
    for (let start = 0; start < starts; start++) {
      test(`tapered bays H=${h} ${state} d=${d} hole=${hole} start=${start}`, async () => {
        const ref = reference(h, d)
        assert.equal(ref.state, state)
        const run = () =>
          computePlanarContours({
            operation: 'offset',
            distance: hole ? d : -d,
            tolerance,
            contours: input(h, hole, start),
          })
        if (state === 'short' || state === 'area') {
          const reason =
            state === 'short'
              ? 'World writeback collapsed a boundary edge'
              : 'Kernel produced a non-finite or degenerate result'
          await assert.rejects(run, {
            name: 'KJValidationError',
            message: `Contour operation refused: ${reason}`,
            details: { status: 'refused', code: 'validation_failed' },
          })
          return
        }
        check(await run(), h, d, hole, ref)
      })
    }
  }
}
