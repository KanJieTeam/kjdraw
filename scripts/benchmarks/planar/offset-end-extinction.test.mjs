import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const h = Math.SQRT2
const nominal = 4 * h - 4
const ulp = Number.EPSILON
const point = (x, y, bulge = 0) => ({ point: [x, y, 0], bulge })

function input(hole) {
  const rows = [
    [-2, -6],
    [2, -6],
    [2, -4],
    [0, -4],
    [0, -2],
    [2, -2],
    [2, 2],
    [0, 2],
    [0, 4],
    [2, 4],
    [2, 6],
    [-2, 6],
  ]
  const vertices = rows.map(([x, y]) => point(x - y, x + y))
  const contours = [{ closed: true, vertices: hole ? vertices.reverse() : vertices }]
  if (hole) contours.unshift({ closed: true, vertices: [point(-64, 0, 1), point(64, 0, 1)] })
  return contours
}

// In the orthonormal frame of an end corner the wedge is the part of
// [0,a]^2 outside the radius-d disk. The two straight legs have length
// a-c. Factor 2a²-d² before dividing by a+c to retain even the last ulp.
function reference(d) {
  const unit = 1n << 52n
  const power = 32n * unit ** 2n - (4n * unit + BigInt(d * Number(unit))) ** 2n
  const a = 2 * h - d
  const c = Math.sqrt(d * d - a * a)
  const turn = Math.atan2(a, c)
  const center = 4 * a * a + 2 * a * d - a * c - d * d * turn
  if (power <= 0n) return { state: 'gone', center, turn, area: 0 }

  const remaining = Number(power) / Number(unit ** 2n) / (4 * h + 4 + d)
  const leg = (remaining * (4 * h + 4 - d)) / (a + c)
  const angle = 2 * Math.atan2(leg, a + c)
  // Triangle minus circular segment. At these angles direct subtraction
  // of sin(angle) from angle loses the segment entirely.
  const area = (leg ** 2 - (d ** 2 * angle ** 3 * (1 - angle ** 2 / 20)) / 6) / 2
  const state = leg <= tolerance ? 'short' : area <= tolerance ** 2 ? 'area' : 'alive'
  return { state, center, turn, area, leg, angle, a, c }
}

function near(actual, expected, budget) {
  assert.ok(Math.abs(actual - expected) <= budget, `${actual} vs ${expected} ± ${budget}`)
}

function checkEnd(ring, ref, sign, upper) {
  assert.equal(ring.vertices.length, 3)
  const i = ring.vertices.findIndex((v) => v.bulge !== 0)
  assert.ok(i >= 0, 'native corner arc')
  const [p, q, tip] = ring.vertices.slice(i).concat(ring.vertices.slice(0, i))
  assert.ok(q.bulge === 0 && tip.bulge === 0)
  const error = 8 * 2 ** -50 // eight world ulps near (4,-4√2)
  near(-sign * p.bulge, Math.tan(ref.angle / 4), error / 4)
  // Swapping world axes sends the upper wedge onto the lower one.
  const fold = ({ point: [x, y] }) => (upper ? [y, x] : [x, y])
  const [x, y] = fold(tip)
  near(x, 4, error)
  near(y, -4 - h * ref.a, error)
  const [u, v] = fold(p)
  const [w, z] = fold(q)
  near((u + w) / 2, 4, error)
  near(Math.abs(u - w), h * ref.leg, 2 * error)
  near(v, -4 - (ref.a + ref.c) / h, error)
  near(z, v, error)
  for (const length of [Math.hypot(x - u, y - v), Math.hypot(x - w, y - z)]) {
    assert.ok(length > tolerance)
    near(length, ref.leg, 2 * error)
  }
  assert.ok(sign * ring.area > tolerance ** 2)
  near(sign * ring.area, ref.area, 4 * error * ref.leg)
  near(measuredArea(ring.vertices), ring.area, ref.area * 1e-8)
}

function check(out, ref, hole, d) {
  const sign = hole ? -1 : 1
  const rings = out.contours.filter((c) => c.hole === hole)
  assert.equal(rings.length, ref.state === 'alive' ? 3 : 1)
  assert.equal(out.contours.length, rings.length + Number(hole))
  assert.ok(out.contours.every((c) => c.closed))
  const station = (c) => c.vertices[0].point[1] - c.vertices[0].point[0]
  rings.sort((a, b) => station(a) - station(b))
  if (ref.state === 'alive') {
    checkEnd(rings.shift(), ref, sign, false)
    checkEnd(rings.pop(), ref, sign, true)
  }
  const [middle] = rings
  assert.equal(middle.vertices.length, 6)
  const arcs = middle.vertices.filter((v) => v.bulge !== 0)
  assert.equal(arcs.length, 2)
  for (const v of arcs) near(-sign * v.bulge, Math.tan(ref.turn / 4), 2e-14)
  near(sign * middle.area, ref.center, 2e-13)
  near(measuredArea(middle.vertices), middle.area, 2e-13)
  const frame = hole ? Math.PI * (64 + d) ** 2 : 0
  if (hole) near(out.contours.find((c) => !c.hole).area, frame, 2e-11)
  near(out.area, frame + sign * (ref.center + 2 * ref.area), hole ? 2e-11 : 2e-13)
}

// Rounding sqrt(2) before multiplying places nominal two floats above
// the last surviving distance. The adjacent pair straddles true extinction.
for (const [d, state] of [
  [nominal - 4e-9, 'alive'],
  [nominal - 2e-9, 'alive'],
  [nominal - 1e-9, 'alive'],
  [nominal - 2 ** -31, 'alive'],
  [nominal - 3 * 2 ** -33, 'area'],
  [nominal - 2 ** -32, 'short'],
  [nominal - 2 * ulp, 'short'],
  [nominal - ulp, 'gone'],
  [nominal, 'gone'],
  [nominal + 1e-9, 'gone'],
  [nominal + 2e-9, 'gone'],
  [nominal + 4e-9, 'gone'],
]) {
  for (const hole of [false, true]) {
    test(`end wedges ${state} d=${d} hole=${hole}`, async () => {
      const ref = reference(d)
      assert.equal(ref.state, state)
      const run = () =>
        computePlanarContours({
          operation: 'offset',
          contours: input(hole),
          distance: hole ? d : -d,
          tolerance,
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
      check(await run(), ref, hole, d)
    })
  }
}
