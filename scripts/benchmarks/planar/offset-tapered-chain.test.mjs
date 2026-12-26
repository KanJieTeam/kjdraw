import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const unit = 1n << 128n
const lift = (x) => BigInt(x * Number(unit))
const point = (x, y, bulge = 0) => ({ point: [x, y, 0], bulge })

function input(l, u, x, hole) {
  const vertices = [
    point(0, -12),
    point(12, -12),
    point(12, -2 - l),
    point(x, -2),
    point(x, 2),
    point(12, 2 + u),
    point(12, 12),
    point(0, 12),
  ]
  const contours = [{ closed: true, vertices: hole ? vertices.reverse() : vertices }]
  if (hole) contours.unshift({ closed: true, vertices: [point(-32, 0, 1), point(32, 0, 1)] })
  return contours
}

function near(value, expected, limit = 2e-12) {
  assert.ok(Math.abs(value - expected) <= limit, `${value} vs ${expected} ± ${limit}`)
}

// In (x, |y|) the inclined edge rises by s over a run of w. Its inward
// normal is (-s,w)/length. Parameterize the fillet from the left radius
// by (-d cos(t), d sin(t)), including sweeps greater than a quarter turn.
function lobe(s, x, d, gap) {
  const w = 12 - x
  const length = Math.hypot(w, s)
  const outer = 12 - d
  const side = 2 + s + (d * (length - s)) / w
  const joinX = x - (d * s) / length
  const joinY = 2 + (d * w) / length
  const cut = gap < 0 ? Math.sqrt(-gap * (2 * d + gap)) : 0
  const tip = d + Math.max(0, gap)
  const start = Math.atan2(cut, d + Math.min(0, gap))
  const end = Math.atan2(w, s)
  const bulge = -Math.tan((end - start) / 4)
  // Integrate vertical widths over the neck, arc and slanted line.
  const integral = (t) => t / 2 - Math.sin(2 * t) / 4
  const arc = (outer - 2) * (joinX - tip) - d * d * (integral(end) - integral(start))
  const area = (tip - d) * outer + arc + (outer - joinX) * (outer - (joinY + side) / 2)
  const rows = [
    [d, outer, 0],
    [outer, outer, 0],
    [outer, side, 0],
    [joinX, joinY, bulge],
    [tip, 2 + cut, 0],
  ]
  return { rows, area }
}

// Normalize winding and start just after the descending back wall.
function cycle(ring) {
  const rows = ring.vertices.map(({ point: [x, y], bulge }, i) => [
    x,
    y,
    ring.hole ? -ring.vertices.at(i - 1).bulge : bulge,
  ])
  if (ring.hole) rows.reverse()
  const start = rows.findIndex(([x, y], i) => {
    const [u, v, b] = rows.at(i - 1)
    return b === 0 && u === x && v > y
  })
  assert.ok(start >= 0, 'vertical back wall')
  return rows.slice(start).concat(rows.slice(0, start))
}

// Signed x-clearance along the actual rational quadratic, with its
// positive denominator removed. A zero endpoint still requires a
// nonnegative middle coefficient to prevent a second wall crossing.
function checkArc([x, y, k], [u, v], wall, open) {
  const a = lift(x) - lift(wall)
  const c = lift(u) - lift(wall)
  assert.ok(open ? a > 0n && c > 0n : (a === 0n) !== (c === 0n) && a + c > 0n)
  const b = lift(k)
  const m = (unit ** 2n - b ** 2n) * (a + c) + 2n * b * unit * (lift(v) - lift(y))
  assert.ok(m >= 0n || m * m < 4n * (unit ** 2n + b ** 2n) ** 2n * a * c, 'arc crosses back wall')
}

function check(out, l, u, x, hole, d, gap) {
  const open = gap > 0
  const lower = lobe(l, x, d, gap)
  const upper = lobe(u, x, d, gap)
  const bottom = lower.rows.map(([a, b, k]) => [a, -b, k])
  const top = upper.rows.toReversed().map(([a, b], i) => [a, b, i === 0 ? upper.rows[3][2] : 0])
  const expected = open ? [bottom.concat(top)] : [bottom, top]
  const sign = hole ? -1 : 1
  const shell = hole ? Math.PI * (32 + d) ** 2 : 0
  const area = lower.area + upper.area
  if (hole) near(out.contours.find((r) => !r.hole).area, shell, 2e-11)
  const parts = out.contours
    .filter((r) => r.hole === hole)
    .map((ring) => ({ ring, v: cycle(ring) }))
  parts.sort((a, b) => a.v[0][1] - b.v[0][1])
  assert.equal(parts.length, expected.length, `components at gap ${gap}`)
  assert.equal(out.contours.length, parts.length + Number(hole))
  for (const [i, { ring, v }] of parts.entries()) {
    assert.ok(ring.closed)
    assert.equal(v.length, expected[i].length)
    for (const [j, [a, b, k]] of expected[i].entries()) {
      near(v[j][0], a)
      near(v[j][1], b)
      if (k) {
        near(v[j][2], k)
        checkArc(v[j], v[j + 1], v[0][0], open)
      } else assert.equal(Math.abs(v[j][2]), 0)
    }
    const signed = sign * (open ? area : i === 0 ? lower.area : upper.area)
    near(ring.area, signed)
    near(measuredArea(ring.vertices), signed)
  }
  near(out.area, shell + sign * area, hole ? 2e-11 : 4e-12)
  const v = parts[0].v
  if (open) {
    assert.equal(v[4][0], v[5][0], 'straight neck')
    assert.ok(v[4][0] > v[0][0], 'strict opening')
    near(v[4][0] - v[0][0], gap, 2e-15)
    return v
  }
  const span = parts[1].v[0][1] - v.at(-1)[1]
  if (gap === 0) assert.equal(span, 4, 'connector collapsed onto the back wall')
  else assert.ok(span > 4, 'both corners cut back')
}

const gaps = [2 ** -29, 2 ** -32, 2 ** -50, 0, -(2 ** -51), -(2 ** -32), -(2 ** -29)]
for (const [l, u] of [
  [2, 3],
  [0, 3],
  [-2, -1],
]) {
  for (const g of gaps) {
    for (const hole of [false, true]) {
      for (const steps of [[2], [0.5, 0.5, 1]]) {
        test(`tapered chain l=${l} u=${u} g=${g} hole=${hole} steps=${steps}`, async () => {
          const x = 4 + g
          let contours = input(l, u, x, hole)
          let width = lift(x)
          let d = 0
          for (const step of steps) {
            const gap = Number(width - 2n * lift(step)) / Number(unit)
            const out = await computePlanarContours({
              operation: 'offset',
              distance: hole ? step : -step,
              tolerance,
              contours,
            })
            d += step
            const v = check(out, l, u, x, hole, d, gap)
            if (d === 2) assert.equal(Math.sign(gap), Math.sign(g), 'preserve the source event')
            else width = lift(v[4][0]) - lift(v[0][0])
            contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
          }
        })
      }
    }
  }
}
