import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

function source(sign, vertical) {
  const square = [
    [-5, -5],
    [5, -5],
    [5, 5],
    [-5, 5],
  ]
  if (sign > 0) square.reverse()
  const circle = (r, bulge, upright) => ({
    closed: true,
    vertices: [-r, r].map((v) => ({ point: upright ? [0, v, 0] : [v, 0, 0], bulge })),
  })
  const box = { closed: true, vertices: square.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })) }
  const contours = [box, circle(1, sign, vertical)]
  if (sign > 0) contours.unshift(circle(16, 1, false))
  return contours
}

function near(actual, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function checkArea(ring, expected) {
  assert.ok(ring.closed, 'closed boundary')
  assert.equal(ring.hole, expected < 0, 'ring role')
  near(ring.area, expected, 'reported signed area')
  near(measuredArea(ring.vertices), expected, 'integrated signed area')
}

const unit = 1n << 128n
const lift = (n) => BigInt(n * Number(unit))
const abs = (n) => (n < 0n ? -n : n)
const point = ({ point: [x, y] }) => [lift(x), lift(y)]

function intact(rings, sign, d) {
  assert.equal(rings.length, 2, 'square and one full disk')
  const square = rings.find((c) => c.vertices.every((v) => v.bulge === 0))
  const disk = rings.find((c) => c !== square)
  assert.equal(square?.vertices.length, 4, 'four straight walls')
  assert.deepEqual(
    disk.vertices.map((v) => v.bulge),
    [sign, sign],
    'two native semicircles',
  )
  const boxArea = 4 * (5 - d) ** 2
  const diskArea = Math.PI * (1 + d) ** 2
  checkArea(square, -sign * boxArea)
  checkArea(disk, sign * diskArea)

  // Just below contact both 5-d and 1+d round to 3. Allow four ULPs
  // of safe writeback there, but keep all four exact contacts at d=2.
  const slack = d === 2 ? 0n : lift(4 * 2 ** -51)
  const half = lift(5) - lift(d)
  const diameter = 2n * (unit + lift(d))
  const [[x, y], [u, v]] = disk.vertices.map(point)
  const diameter2 = (x - u) ** 2n + (y - v) ** 2n
  assert.ok(abs(x + u) <= 2n * slack && abs(y + v) <= 2n * slack, 'disk center')
  assert.ok(
    diameter2 >= (diameter - 2n * slack) ** 2n && diameter2 <= (diameter + 2n * slack) ** 2n,
    'disk diameter',
  )
  // Compare the actual doubled center-to-edge distance with the diameter
  // before dividing by the edge length or taking either square root.
  const corners = square.vertices.map(point)
  for (const [i, [a, b]] of corners.entries()) {
    assert.ok(abs(abs(a) - half) <= slack && abs(abs(b) - half) <= slack, 'square corner')
    const [p, q] = corners[(i + 1) % 4]
    const dx = p - a
    const dy = q - b
    const cross = BigInt(-sign) * (dx * (y + v - 2n * b) - dy * (x + u - 2n * a))
    const power = cross ** 2n - (dx ** 2n + dy ** 2n) * diameter2
    assert.ok(cross > 0n, 'center inside square')
    if (d === 2) assert.equal(power, 0n, `exact contact on wall ${i}`)
    else assert.ok(power > 0n, `strict positive clearance on wall ${i}`)
  }
  return boxArea - diskArea
}

// For a minor arc, the endpoint tangents have the same x and y signs
// exactly when both inequalities hold. The arc then stays between its tips.
function checkMonotone(a, b) {
  const [x, y] = point(a)
  const [u, v] = point(b)
  const k = abs(lift(a.bulge))
  const p = unit ** 2n - k ** 2n
  const q = 2n * k * unit
  const dx = abs(u - x)
  const dy = abs(v - y)
  assert.ok(p * dx > q * dy && p * dy > q * dx, 'arc turns back across a tip')
}

function separated(rings, sign, d) {
  assert.equal(rings.length, 4, 'four separate corner regions')
  const h = 5 - d
  const r = 1 + d
  // Factor r²-h² = 12(d-2) before rounding. The corner area is the
  // triangle between the two wall tips minus the circular segment.
  const cut = Math.sqrt(12 * (d - 2))
  const sweep = Math.PI / 2 - 2 * Math.atan2(cut, h)
  const area = ((h - cut) ** 2 - r ** 2 * (sweep - Math.sin(sweep))) / 2
  assert.ok(area > 0 && cut > 0)
  const quadrants = new Set()
  const tips = new Map()
  for (const ring of rings) {
    checkArea(ring, -sign * area)
    const { vertices } = ring
    assert.equal(vertices.length, 3, 'two walls and one arc')
    const arcs = vertices.filter((v) => v.bulge !== 0)
    assert.equal(arcs.length, 1, 'native corner arc')
    const [a] = arcs
    const i = vertices.indexOf(a)
    const b = vertices[(i + 1) % 3]
    const [x, y] = vertices[(i + 2) % 3].point
    const sx = Math.sign(x)
    const sy = Math.sign(y)
    quadrants.add(`${sx},${sy}`)
    near(Math.abs(x), h, 'corner x')
    near(Math.abs(y), h, 'corner y')
    near(a.bulge, sign * Math.tan(sweep / 4), 'signed bulge', 2e-14)
    checkMonotone(a, b)
    for (const {
      point: [u, v],
    } of [a, b]) {
      assert.ok(sx * u > 0 && sy * v > 0, 'strictly inside corner quadrant')
      const horizontal = Math.abs(u) < Math.abs(v)
      near(sx * u, horizontal ? cut : h, 'arc tip x', 2e-13)
      near(sy * v, horizontal ? h : cut, 'arc tip y', 2e-13)
      const wall = horizontal ? `y=${sy}` : `x=${sx}`
      if (!tips.has(wall)) tips.set(wall, [])
      tips.get(wall).push(horizontal ? u : v)
    }
  }
  assert.equal(quadrants.size, 4, 'one region per quadrant')
  assert.equal(tips.size, 4, 'all walls represented')
  for (const [wall, pair] of tips) {
    assert.equal(pair.length, 2, `two tips on ${wall}`)
    const [lo, hi] = pair.sort((a, b) => a - b)
    assert.ok(lo < 0 && hi > 0, `open interval on ${wall}`)
    near(hi - lo, 2 * cut, `separation on ${wall}`, 4e-13)
  }
  return 4 * area
}

function check(out, sign, d) {
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  const rings = [...out.contours]
  let frame = 0
  if (sign > 0) {
    const index = rings.findIndex((c) => c.area > 100)
    assert.ok(index >= 0, 'outer circle')
    const [shell] = rings.splice(index, 1)
    frame = Math.PI * (16 + d) ** 2
    checkArea(shell, frame)
    for (const {
      point: [x, y],
      bulge,
    } of shell.vertices) {
      assert.ok(bulge > 0, 'native outer circle')
      near(Math.hypot(x, y), 16 + d, 'outer radius')
    }
  }
  const area = d <= 2 ? intact(rings, sign, d) : separated(rings, sign, d)
  near(out.area, frame - sign * area, 'filled area', 1e-11)
}

for (const sign of [-1, 1]) {
  for (const vertical of [false, true]) {
    const label = `inscribed ${sign < 0 ? 'inset' : 'complement'} vertical=${vertical}`
    for (const d of [2 - 2 ** -52, 2, 2 + 2 ** -51]) {
      test(`${label} direct ${d}`, async () => {
        const out = await offset(source(sign, vertical), sign * d)
        check(out, sign, d)
      })
    }
    for (const step of [2 ** -24, 0.25]) {
      test(`${label} contact then ${step}`, async () => {
        const contact = await offset(source(sign, vertical), sign * 2)
        check(contact, sign, 2)
        const feed = contact.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        const out = await offset(feed, sign * step)
        check(out, sign, 2 + step)
      })
    }
  }
}
