import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const delta = 2 ** -31
const shellRadius = 128

function circle(radius, bulge) {
  return {
    closed: true,
    vertices: [-radius, radius].map((x) => ({ point: [x, 0, 0], bulge })),
  }
}

function input(sign) {
  const corners = [
    [-48, -32],
    [48, -32],
    [48, 64],
    [-48, 64],
  ]
  // Erode the frame or dilate its complement inside a distant shell.
  if (sign > 0) corners.reverse()
  const frame = {
    closed: true,
    vertices: corners.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
  }
  const contours = [frame, circle(16, sign)]
  if (sign > 0) contours.unshift(circle(shellRadius, 1))
  return contours
}

function near(actual, target, limit, label) {
  assert.ok(
    Math.abs(actual - target) <= limit,
    `${label} got ${actual}, expected ${target} within ${limit}`,
  )
}

// The upper line moves down by step and the circular support grows by
// step. Test their separation using the actual binary64 chord and bulge.
// Rounding the arc apex to a world coordinate first can erase the gap.
const unit = 1n << 96n
const lift = (x) => BigInt(x * Number(unit))
function clearance({ vertices }, step) {
  const i = vertices.findIndex((v) => v.bulge !== 0)
  const { point, bulge } = vertices[i]
  const [x, y] = point.map(lift)
  const [a, b] = vertices[(i + 1) % vertices.length].point.map(lift)
  const top = lift(Math.max(...vertices.map((v) => v.point[1]))) - 2n * lift(step)
  const k = lift(Math.abs(bulge))
  const dx = a > x ? a - x : x - a
  if (y === b) {
    // For a horizontal chord the exact sagitta is |bulge| * width / 2.
    return Number(2n * unit * (top - y) - k * dx) / Number(2n * unit ** 2n)
  }
  // The two ends may round to different heights. Clear 4|bulge| from
  // top - centerY and radius, then rationalize their difference.
  const h = 2n * k * unit * (2n * top - y - b) + dx * (unit ** 2n - k ** 2n)
  const r2 = (dx ** 2n + (b - y) ** 2n) * (unit ** 2n + k ** 2n) ** 2n
  assert.ok(h > 0n, 'top above arc center')
  return Number(h * h - r2) / (Number(h) + Math.sqrt(Number(r2))) / Number(4n * k * unit ** 2n)
}

// Integrate the vertical interval [sqrt(r²-x²), top] on each side.
// A strictly positive gap joins the halves. Point contact leaves two
// simple rings, and penetration opens an interval between their tips.
function reference(d, gap) {
  const width = 48 - d
  const top = 64 - d
  const r = 16 + d
  const cut = Math.sqrt(Math.max(0, -gap) * (2 * r + gap))
  const primitive = (x) => {
    const y = Math.sqrt((r - x) * (r + x))
    return top * x - (x * y + r * r * Math.asin(x / r)) / 2
  }
  const area = 2 * (primitive(width) - primitive(cut))
  return { width, top, cut, area, count: gap > 0 ? 1 : 2 }
}

function checkArea(ring, target, label) {
  assert.ok(ring.closed, 'closed ' + label)
  assert.equal(ring.hole, target < 0, label + ' winding')
  near(ring.area, target, 1e-9, 'reported ' + label)
  near(measuredArea(ring.vertices), target, 1e-9, 'integrated ' + label)
}

function check({ contours, area }, sign, d, gap) {
  const expected = reference(d, gap)
  const framed = sign > 0
  const fronts = contours.filter((ring) => ring.hole === framed)
  const shell = contours.filter((ring) => ring.hole !== framed)
  assert.equal(shell.length, Number(framed), 'outer shell count')
  assert.equal(fronts.length, expected.count, `corner regions at d=${d}, gap=${gap}`)
  const disk = framed ? Math.PI * (shellRadius + d) ** 2 : 0
  if (framed) checkArea(shell[0], disk, 'outer shell')
  const tips = []
  const sides = []
  for (const ring of fronts) {
    checkArea(ring, (-sign * expected.area) / expected.count, 'corner region')
    const { vertices } = ring
    const arcs = vertices.filter((v) => v.bulge !== 0)
    assert.equal(arcs.length, 1, 'one native circular arc per region')
    assert.ok(sign * arcs[0].bulge > 0, 'native arc direction')
    const i = vertices.indexOf(arcs[0])
    const a = arcs[0].point
    const b = vertices[(i + 1) % vertices.length].point
    if (gap > 0) {
      assert.equal(vertices.length, 4, 'two sides and an uninterrupted top')
      near(sign * a[0], expected.width, 1e-9, 'arc start')
      near(-sign * b[0], expected.width, 1e-9, 'arc end')
      const start = vertices[(i + 2) % 4].point
      const end = vertices[(i + 3) % 4].point
      assert.equal(start[1], end[1], 'horizontal top')
      near(start[1], expected.top, 1e-9, 'top height')
      near(start[0], b[0], 1e-9, 'first vertical side')
      near(end[0], a[0], 1e-9, 'second vertical side')
      const actual = clearance(ring, 0)
      assert.ok(actual > 0, `lost positive top clearance ${gap}`)
      near(actual, gap, 1e-12, 'top clearance')
    } else {
      assert.equal(vertices.length, 3, 'one side and a clipped top')
      const [tip, side] = Math.abs(a[0]) < Math.abs(b[0]) ? [a, b] : [b, a]
      near(Math.abs(side[0]), expected.width, 1e-9, 'outer side')
      near(tip[1], expected.top, 1e-9, 'tip height')
      near(tip[0], Math.sign(side[0]) * expected.cut, 1e-9, 'tip position')
      tips.push(tip)
      sides.push(Math.sign(side[0]))
    }
  }
  if (gap <= 0) assert.equal(sides[0] * sides[1], -1, 'opposite corners')
  if (gap === 0) assert.deepEqual(tips[0], tips[1], 'exact common tangent point')
  if (gap < 0) assert.ok(tips[0][0] * tips[1][0] < 0, 'strictly separated tips')
  near(area, disk - sign * expected.area, 1e-9, 'filled area')
  return fronts[0]
}

for (const tolerance of [1e-7, 1e-9]) {
  for (const sign of [-1, 1]) {
    const direction = sign < 0 ? 'erode' : 'dilate'
    for (const [path, first] of [
      ['direct', 0],
      ['refeed', 21],
    ]) {
      for (const [phase, shift] of [
        ['before', -delta],
        ['nominal 24', 0],
        ['after', delta],
      ]) {
        test(`offset frame contact ${direction} ${path} ${phase} tolerance=${tolerance}`, async (t) => {
          await run(t, sign, tolerance, first, 24 + shift - first)
        })
      }
    }
    test(`offset frame contact ${direction} refeed exact tolerance=${tolerance}`, async (t) => {
      await run(t, sign, tolerance)
    })
  }
}

async function run(t, sign, tolerance, first, step) {
  const offset = (contours, distance) =>
    computePlanarContours({
      operation: 'offset',
      contours,
      distance: sign * distance,
      tolerance,
    }).catch((error) => {
      if (error.details?.status === 'refused') {
        t.diagnostic(`refused ${error.details.code} at distance=${sign * distance}`)
      }
      throw error
    })
  const source = input(sign)
  if (first === 0) {
    check(await offset(source, step), sign, step, 2 * (24 - step))
    return
  }
  // The 21 + 3 case always uses that exact pair of distances. For the
  // separate true contact case, find a representable half-gap using only
  // the first output. Never retry a failed second offset or edit its input.
  const prefixes = first === undefined ? [23, 24 - 2 ** -22, 24 - 2 ** -23] : [first]
  for (const d of prefixes) {
    const out = await offset(source, d)
    const front = check(out, sign, d, 2 * (24 - d))
    const next = step ?? clearance(front, 0) / 2
    const gap = clearance(front, next)
    if (step === undefined && gap !== 0) continue
    if (step === undefined || step === 3) t.diagnostic(`steps ${d} + ${next}, gap=${gap}`)
    const contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
    check(await offset(contours, next), sign, d + next, gap)
    return
  }
  assert.fail('no exactly representable second step for the emitted arcs')
}

// Work with positive step magnitudes so consecutive bit patterns are ordered.
function adjacentStep(step, direction) {
  const bits = new DataView(new ArrayBuffer(8))
  bits.setFloat64(0, step)
  bits.setBigUint64(0, bits.getBigUint64(0) + BigInt(direction))
  return bits.getFloat64(0)
}

function besideContact(front, direction) {
  // If half the gap rounds to one side of contact, that rounded value
  // already supplies one of the two probes. At equality skip it on both sides.
  const rounded = clearance(front, 0) / 2
  const step =
    direction * clearance(front, rounded) < 0 ? rounded : adjacentStep(rounded, direction)
  const gap = clearance(front, step)
  assert.ok(direction * gap < 0, 'strictly on the requested side of contact')
  const toward = adjacentStep(step, -direction)
  assert.ok(direction * clearance(front, toward) >= 0, 'no closer binary64 step on this side')
  return { step, gap }
}

for (const tolerance of [1e-7, 1e-9]) {
  for (const sign of [-1, 1]) {
    const direction = sign < 0 ? 'erode' : 'dilate'
    for (const first of [23, 21]) {
      for (const side of [-1, 1]) {
        const phase = side < 0 ? 'before' : 'after'
        const name = `offset frame contact ${direction} first=${first} adjacent ${phase}`
        test(`${name} tolerance=${tolerance}`, async (t) => {
          const offset = (contours, distance) =>
            computePlanarContours({
              operation: 'offset',
              contours,
              distance: sign * distance,
              tolerance,
            }).catch((error) => {
              if (error.details?.status === 'refused') {
                t.diagnostic(`refused ${error.details.code} at distance=${sign * distance}`)
              }
              throw error
            })
          const out = await offset(input(sign), first)
          const front = check(out, sign, first, 2 * (24 - first))
          const { step, gap } = besideContact(front, side)
          t.diagnostic(`steps ${first} + ${step}, gap=${gap}`)
          const contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
          check(await offset(contours, step), sign, first + step, gap)
        })
      }
    }
  }
}
