import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const diameter = (x, y, dx, dy, bulge = 1) => ({
  closed: true,
  vertices: [1, -1].map((s) => ({ point: [x + s * dx, y + s * dy, 0], bulge })),
})
const diagonal = (x, y, r, bulge) => diameter(x, y, r * Math.SQRT1_2, r * Math.SQRT1_2, bulge)
const centers = [-6, 6].flatMap((x) => [-8, 8].map((y) => [x, y]))
const offset = (contours, distance, tolerance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

// Lift the actual binary64 endpoints, including rounding in x +/- dx.
// BigInt rejects nonintegral scaled values. All input midpoints are exact here.
const unit = 1n << 128n
const lift = (x) => BigInt(x * Number(unit))
const real = (x) => Number(x) / Number(unit)
const square = (x) => x * x
const abs = (x) => (x < 0n ? -x : x)

function disk({ vertices }) {
  const [[x, y], [u, v]] = vertices.map(({ point }) => point.map(lift))
  const a = (x + u) / 2n
  const b = (y + v) / 2n
  return { a: abs(a), b: abs(b), r2: square(x - a) + square(y - b) }
}

function expanded(disks, distance) {
  const source = disk(disks[0])
  for (const ring of disks.slice(1)) assert.deepEqual(disk(ring), source, 'reflected disks')
  const { a, b, r2 } = source
  const r = Math.sqrt(Number(r2)) / Number(unit)
  const d = real(distance)
  // (r+d)^2 - limit = 2rd - h. Rationalize near zero so the sign
  // comes from an integer difference even when r+d rounds to the contact.
  function excess(limit) {
    const h = limit - r2 - square(distance)
    const hReal = Number(h) / Number(unit ** 2n)
    if (h <= 0n) return 2 * r * d - hReal
    const numerator = 4n * r2 * square(distance) - square(h)
    return Number(numerator) / Number(unit ** 4n) / (2 * r * d + hReal)
  }
  return {
    x: real(a),
    y: real(b),
    radius: r + d,
    horizontal: excess(square(a)),
    vertical: excess(square(b)),
    residual: -excess(square(a) + square(b)),
  }
}

// Check an entire native ring against x=0 or y=0. The signed coordinate
// has positive denominator and quadratic numerator A(1-t)^2 + M(1-t)t + Bt^2.
function sideOfAxis({ vertices }, axis, tangent = false) {
  const offAxis = vertices.find(({ point }) => point[axis] !== 0)
  assert.ok(offAxis, 'ring must extend off the separating axis')
  const side = Math.sign(offAxis.point[axis])
  let touches = 0
  for (const [i, { point: p, bulge }] of vertices.entries()) {
    const q = vertices[(i + 1) % vertices.length].point
    const a = lift(p[axis])
    const b = lift(q[axis])
    const u = lift(p[1 - axis])
    const v = lift(q[1 - axis])
    const k = lift(axis === 0 ? bulge : -bulge)
    assert.ok(a * BigInt(side) >= 0n, 'vertex crossed the separating axis')
    if (a === 0n) {
      assert.ok(tangent && u === 0n, 'unexpected contact at an endpoint')
      touches++
    }
    const m = (a + b) * (unit * unit - k * k) + 2n * k * unit * (v - u)
    if (m * BigInt(side) >= 0n) continue
    const disc = m * m - 4n * a * b * square(unit * unit + k * k)
    assert.ok(disc <= 0n, 'arc crossed the separating axis')
    if (disc === 0n) {
      // At an interior tangency the transverse coordinate is the center's.
      const center = 2n * k * unit * (u + v) + (b - a) * (unit * unit - k * k)
      assert.ok(tangent && center === 0n, 'unexpected contact inside an arc')
      touches++
    }
  }
  assert.equal(touches, Number(tangent), 'exact contacts at the origin')
  return side
}

const area = (r) => Math.PI * r * r
function segment(theta) {
  if (theta > 0.001) return theta - Math.sin(theta)
  return theta ** 3 * (1 / 6 - (theta * theta) / 120)
}

function cap(r, a, halfChordSquared) {
  const theta = 2 * Math.atan2(Math.sqrt(halfChordSquared), a)
  return (r * r * segment(theta)) / 2
}

function checkAreas(out, expected) {
  const rings = [...out.contours].sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
  const roles = (areas) => [areas.filter((a) => a > 0).length, areas.filter((a) => a < 0).length]
  assert.deepEqual(roles(rings.map((r) => r.area)), roles(expected), '[exteriors, holes]')
  let integrated = 0
  for (const [i, ring] of rings.entries()) {
    assert.ok(
      ring.closed && ring.vertices.every((v) => Number.isFinite(v.bulge) && v.bulge !== 0),
      'closed native arcs',
    )
    assert.equal(ring.hole, expected[i] < 0, 'ring role')
    const measured = measuredArea(ring.vertices)
    const limit = Math.min(1e-7, Math.abs(expected[i]) * 1e-6)
    assert.ok(Math.abs(ring.area - expected[i]) <= limit, `reported ring ${i} area`)
    assert.ok(Math.abs(measured - expected[i]) <= limit, `integrated ring ${i} area`)
    integrated += measured
  }
  const filled = expected.reduce((sum, a) => sum + a, 0)
  assert.ok(Math.abs(out.area - filled) <= 1e-7, 'reported filled area')
  assert.ok(Math.abs(integrated - filled) <= 1e-7, 'integrated filled area')
  return rings
}

function checkTips(ring, tips, limit) {
  for (const [x, y] of tips) {
    assert.ok(
      ring.vertices.some(({ point: [u, v] }) => Math.hypot(x - u, y - v) <= limit),
      `missing intersection near (${x}, ${y})`,
    )
  }
}

async function checkPair(disks, axis, d, relation, tolerance) {
  const { radius, horizontal, vertical, x, y } = expanded(disks, lift(d))
  const h2 = axis === 0 ? horizontal : vertical
  assert.equal(Math.sign(h2), relation, 'input disk relation after offset')
  const out = await offset(disks, d, tolerance)
  if (h2 <= 0) {
    const rings = checkAreas(out, [area(radius), area(radius)])
    const sides = rings.map((r) => sideOfAxis(r, axis, h2 === 0))
    assert.deepEqual(sides.sort(), [-1, 1], 'opposite sides of the bisector')
    return
  }
  const union = 2 * (area(radius) - cap(radius, axis === 0 ? x : y, h2))
  const [ring] = checkAreas(out, [union])
  const h = Math.sqrt(h2)
  const tips = [-h, h].map((t) => (axis === 0 ? [0, t] : [t, 0]))
  checkTips(ring, tips, Math.min(tolerance, h * 1e-6))
}

for (const tolerance of [1e-7, 1e-9]) {
  test(`offset 45 degrees two disks merge at 4+1 ULP, tolerance=${tolerance}`, async () => {
    const disks = [-8, 8].map((y) => diagonal(0, y, 4))
    await checkPair(disks, 1, 4 + 2 ** -50, 1, tolerance)
  })

  for (const step of [-1, 0, 1]) {
    const d = 10 + step * 2 ** -49
    test(`offset 3:4 diameter pair d=${d}, tolerance=${tolerance}`, async () => {
      const disks = [-30, 30].map((x) => diameter(x, 0, 12, 16))
      await checkPair(disks, 0, d, step, tolerance)
    })
  }

  test(`offset 45 degrees four disks retain a tiny hole, tolerance=${tolerance}`, async () => {
    const disks = centers.map(([x, y]) => diagonal(x, y, 4))
    const d = 6 - 2 ** -24
    const { radius: r, x, y, horizontal, vertical, residual } = expanded(disks, lift(d))
    assert.ok(horizontal > 0 && vertical > 0 && residual > 0, 'enclosed origin')
    const union = 4 * (area(r) - cap(r, x, horizontal) - cap(r, y, vertical))
    // Rationalize the intercepts and integrate the short segments locally.
    const a = residual / (x + Math.sqrt(vertical))
    const b = residual / (y + Math.sqrt(horizontal))
    const chord = Math.hypot(a, b)
    assert.ok(chord > tolerance, 'surviving hole edges exceed the length tolerance')
    const theta = 2 * Math.asin(chord / (2 * r))
    const pocket = 2 * (a * b - r * r * segment(theta))
    const out = await offset(disks, d, tolerance)
    const [, hole] = checkAreas(out, [union + pocket, -pocket])
    checkTips(
      hole,
      [
        [a, 0],
        [-a, 0],
        [0, b],
        [0, -b],
      ],
      chord * 1e-6,
    )
  })

  test(`offset 45 degrees nested chain 2-1 ULP then 0.5, tolerance=${tolerance}`, async () => {
    const frame = [diagonal(0, 0, 100), diagonal(0, 0, 50, -1)]
    const disks = centers.map(([x, y]) => diagonal(x, y, 4))
    const input = [...frame]
    for (const [i, [x, y]] of centers.entries()) {
      input.push(disks[i], diagonal(x, y, 3, -1), diagonal(x, y, 1))
    }
    const frameAreas = (d) => [
      area(expanded([frame[0]], d).radius),
      -area(expanded([frame[1]], -d).radius),
    ]
    const d = 2 - 2 ** -52
    const start = expanded(disks, lift(d))
    assert.ok(start.horizontal < 0 && start.vertical < 0, 'four separate disks')
    const first = await offset(input, d, tolerance)
    const rings = checkAreas(first, [...frameAreas(lift(d)), ...Array(4).fill(area(start.radius))])
    // Certify strict separation on the actual returned arcs before reusing them.
    const quadrants = rings.slice(2).map((r) => [sideOfAxis(r, 0), sideOfAxis(r, 1)])
    assert.deepEqual(
      quadrants.sort(),
      centers.map(([x, y]) => [Math.sign(x), Math.sign(y)]),
    )

    const next = first.contours.map(({ vertices }) => ({ closed: true, vertices }))
    const second = await offset(next, 0.5, tolerance)
    const total = lift(d) + lift(0.5)
    const { radius, horizontal, vertical, x } = expanded(disks, total)
    assert.ok(horizontal > 0 && vertical < 0, 'two merged rows')
    const row = 2 * (area(radius) - cap(radius, x, horizontal))
    checkAreas(second, [...frameAreas(total), row, row])
  })
}

// Rotate the line of centers onto +x. Its integer direction scales both axes
// equally, preserving bulges and the sign of the gap even for diagonal pairs.
// Each candidate is (x + sqrt(r2)) / den in lifted units, with ordinate y / den.
function supports({ vertices }, nx, ny) {
  const points = vertices.map(({ point }) => {
    const x = lift(point[0])
    const y = lift(point[1])
    return [nx * x + ny * y, nx * y - ny * x]
  })
  const candidates = []
  for (const [i, [x, y]] of points.entries()) {
    candidates.push({ x, y, r2: 0n, den: 1n })
    const [u, v] = points[(i + 1) % points.length]
    const k = lift(vertices[i].bulge)
    const turn = k > 0n ? 1n : -1n
    const den = 4n * unit * abs(k)
    const f = turn * (square(unit) - square(k))
    const cx = ((x + u) * den) / 2n - (v - y) * f
    const cy = ((y + v) * den) / 2n + (u - x) * f
    const from = turn * (cy - y * den) >= 0n
    const to = turn * (v * den - cy) >= 0n
    if (abs(k) <= unit ? from && to : from || to) {
      const r2 = square(x * den - cx) + square(y * den - cy)
      candidates.push({ x: cx, y: cy, r2, den })
    }
  }
  return candidates
}

// Opposite supports must sum to a strictly negative number. Clear denominators
// and test sqrt(a) + sqrt(b) < gap by squaring twice, retaining both sign tests.
function separated(left, right) {
  const gap = -(left.x * right.den + right.x * left.den)
  const a = left.r2 * square(right.den)
  const b = right.r2 * square(left.den)
  const rest = square(gap) - a - b
  return gap > 0n && rest > 0n && square(rest) > 4n * a * b
}

function checkTouch(candidates, coordinate) {
  let reached = false
  for (const { x, y, r2, den } of candidates) {
    const gap = lift(coordinate) * den - x
    assert.ok(gap >= 0n && square(gap) >= r2, 'arc passed the tangent line')
    if (square(gap) === r2) {
      assert.equal(y, 0n, 'contact must lie on the line of centers')
      reached = true
    }
  }
  assert.ok(reached, `missing contact at projected coordinate ${coordinate}`)
}

function reportGridAreas(t, positions, rings, reported, expected) {
  let integrated = 0
  const errors = (a, b, target) =>
    `reported=${Math.abs(a - target)} integrated=${Math.abs(b - target)}`
  for (const [i, ring] of rings.entries()) {
    const measured = measuredArea(ring.vertices)
    integrated += measured
    t.diagnostic(
      `ring (${positions[i]}) absolute area error ${errors(ring.area, measured, expected)}`,
    )
  }
  t.diagnostic(`total absolute area error ${errors(reported, integrated, rings.length * expected)}`)
}

async function checkLattice(rows, d, tolerance, shift = 0, t) {
  const positions = rows.flatMap((y) => [-60, 0, 60].map((x) => [x + shift, y + shift]))
  const disks = positions.map(([x, y]) => diameter(x, y, 12, 16))
  const out = await offset(disks, d, tolerance).catch((error) => {
    if (error.details?.status === 'refused') {
      t?.diagnostic('SDK refusal left no geometry for gap or area measurements.')
    }
    throw error
  })
  const r = 20 + d
  if (d > 10) {
    // Only the single row crosses the threshold. The two lenses are disjoint.
    const h2 = (d - 10) * (d + 50)
    const h = Math.sqrt(h2)
    const [ring] = checkAreas(out, [3 * area(r) - 4 * cap(r, 30, h2)])
    const tips = [-30, 30].flatMap((x) => [
      [x, -h],
      [x, h],
    ])
    checkTips(ring, tips, Math.min(tolerance, h * 1e-6))
    return
  }

  const rings = out.contours
  assert.equal(rings.length, positions.length, 'one ring per disk')
  // Match disks independently of output order. Only the exact supports below
  // decide whether the gap survived, even when 20 + d rounded to 30.
  const ordered = positions.map(([x, y]) => {
    const ring = rings.find(({ vertices }) =>
      vertices.every(({ point: [u, v] }) => Math.abs(Math.hypot(u - x, v - y) - r) <= tolerance),
    )
    assert.ok(ring, `missing disk at (${x}, ${y})`)
    return ring
  })
  assert.equal(new Set(ordered).size, disks.length, 'distinct disk boundaries')
  // Expand about radius 30 so the one-ULP displacement survives squaring.
  const expected = Math.PI * (900 + (d - 10) * (d + 50))
  if (t) reportGridAreas(t, positions, ordered, out.area, expected)
  const lostGaps = []
  let pairs = 0
  for (const [i, p] of positions.entries()) {
    for (const [j, q] of positions.entries()) {
      if (j <= i) continue
      const nx = BigInt((q[0] - p[0]) / 60)
      const ny = BigInt((q[1] - p[1]) / 60)
      const left = supports(ordered[i], nx, ny)
      const right = supports(ordered[j], -nx, -ny)
      pairs++
      if (d === 10 && square(nx) + square(ny) === 1n) {
        const mid = (p[0] + q[0]) / 2
        checkTouch(left, mid)
        checkTouch(right, -mid)
      } else if (!left.every((a) => right.every((b) => separated(a, b)))) {
        lostGaps.push(`(${p}) to (${q})`)
      }
    }
  }
  if (t) t.diagnostic(`strictly separated pairs ${pairs - lostGaps.length}/${pairs}`)
  assert.equal(pairs, (disks.length * (disks.length - 1)) / 2, 'all disk pairs checked')
  assert.deepEqual(lostGaps, [], `${lostGaps.length} disk pairs lost their positive gap`)
  checkAreas(out, Array(disks.length).fill(expected))
}

for (const tolerance of [1e-7, 1e-9]) {
  for (const d of [10 - 2 ** -49, 10, 10 + 2 ** -49]) {
    test(`offset 3:4 three disks in a row d=${d}, tolerance=${tolerance}`, async () => {
      await checkLattice([0], d, tolerance)
    })
  }

  test(`offset 3:4 3x3 grid strict gaps at 10-1 ULP, tolerance=${tolerance}`, async () => {
    await checkLattice([-60, 0, 60], 10 - 2 ** -49, tolerance)
  })

  for (const shift of [30, 50000, 99000000]) {
    test(`offset 3:4 3x3 grid shift=(${shift},${shift}) at 10-1 ULP, tolerance=${tolerance}`, async (t) => {
      await checkLattice([-60, 0, 60], 10 - 2 ** -49, tolerance, shift, t)
    })
  }
  test(`offset 3:4 translated grid at 10-2^-20, tolerance=${tolerance}`, async (t) => {
    await checkLattice([-60, 0, 60], 10 - 2 ** -20, tolerance, 99000000, t)
  })
}
