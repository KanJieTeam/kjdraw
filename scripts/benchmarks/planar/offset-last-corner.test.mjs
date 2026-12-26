import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const early = 1.21875
const last = 1.249999957
const short = 1.249999962

function input(sign) {
  const vertex = (x, y, bulge = 0) => ({ point: [x, y, 0], bulge })
  const circle = (r, k) => ({ closed: true, vertices: [vertex(-r, 0, k), vertex(r, 0, k)] })
  const vertices = [vertex(-2.25, -3.5), vertex(2.5, -3.5), vertex(2.5, 4.25), vertex(-2.25, 4.25)]
  // Dilate the complement inside a distant disk to exercise the same corner as a hole.
  if (sign > 0) vertices.reverse()
  const rings = [{ closed: true, vertices }, circle(2, sign)]
  if (sign > 0) rings.unshift(circle(27, 1))
  return rings
}

function segment(theta) {
  if (Math.abs(theta) > 0.01) return theta - Math.sin(theta)
  return theta ** 3 * (1 / 6 - theta ** 2 / 120 + theta ** 4 / 5040)
}

// The farthest corner (1.25, 3) reaches radius 3.25 at d=1.25.
// Factor x²+y²-r² and rationalize both tiny line/circle intercepts.
function reference(d) {
  const x = 2.5 - d
  const y = 4.25 - d
  const r = 2 + d
  assert.ok(Math.hypot(2.25 - d, y) < r && Math.hypot(x, 3.5 - d) < r, 'other corners covered')
  const g = 1.25 - d
  const excess = g * (15 + g)
  if (excess <= 0) return null
  const dx = excess / (x + Math.sqrt(r ** 2 - y ** 2))
  const dy = excess / (y + Math.sqrt(r ** 2 - x ** 2))
  const chord = Math.hypot(dx, dy)
  const theta = 2 * Math.asin(chord / (2 * r))
  const area = (dx * dy - r ** 2 * segment(theta)) / 2
  return { x, y, dx, dy, chord, bulge: Math.tan(theta / 4), area }
}

const distance = ([x, y], [u, v]) => Math.hypot(x - u, y - v)

function checkCorner({ vertices, area }, target, sign, tolerance) {
  const { x, y, dx, dy, bulge } = target
  assert.equal(vertices.length, 3, 'two straight legs and one native arc')
  const i = vertices.findIndex((v) => v.bulge !== 0)
  assert.notEqual(i, -1, 'missing circular edge')
  const { point: p, bulge: k } = vertices[i]
  const { point: q, bulge: line1 } = vertices[(i + 1) % 3]
  const { point: tip, bulge: line2 } = vertices[(i + 2) % 3]
  assert.deepEqual([line1, line2], [0, 0])
  assert.ok(Math.abs(k / (sign * bulge) - 1) <= 1e-6, `arc bulge ${k} vs ${sign * bulge}`)
  const limit = Math.min(tolerance, Math.min(dx, dy) * 1e-6)
  const [left, bottom] = sign < 0 ? [p, q] : [q, p]
  assert.ok(distance(tip, [x, y]) <= limit, 'upper right corner')
  assert.ok(distance(left, [x - dx, y]) <= limit, 'top line/circle intersection')
  assert.ok(distance(bottom, [x, y - dy]) <= limit, 'right line/circle intersection')

  // Reintegrate only the returned vertices, relative to the tip. The small
  // hole can disappear entirely in a subtraction of filled and frame areas.
  const chord = distance(p, q)
  assert.ok(Math.min(chord, distance(p, tip), distance(q, tip)) > tolerance, 'short output edge')
  const radius = (chord * (1 + k * k)) / (4 * Math.abs(k))
  const cross = (p[0] - tip[0]) * (q[1] - tip[1]) - (p[1] - tip[1]) * (q[0] - tip[0])
  const measured = (cross + radius ** 2 * segment(4 * Math.atan(k))) / 2
  const expected = -sign * target.area
  for (const [label, value] of [
    ['reported', area],
    ['integrated', measured],
  ]) {
    assert.ok(
      Math.abs(value / expected - 1) <= 1e-6,
      `${label} corner area ${value} vs ${expected}`,
    )
  }
}

function check({ contours, area, receipt }, d, sign, tolerance) {
  const target = reference(d)
  const hole = sign > 0
  const corners = contours.filter((ring) => ring.hole === hole)
  const frames = contours.filter((ring) => ring.hole !== hole)
  assert.equal(receipt.tolerance, tolerance)
  assert.equal(receipt.backendTolerance, tolerance)
  assert.equal(receipt.resultCount, contours.length)
  assert.ok(
    contours.every((ring) => ring.closed),
    'closed boundaries',
  )
  assert.equal(frames.length, Number(hole), 'enclosing disk count')
  assert.equal(corners.length, Number(target !== null), `corner count at d=${d}`)
  if (target) checkCorner(corners[0], target, sign, tolerance)
  const frameArea = hole ? Math.PI * (27 + d) ** 2 : 0
  const rounding = 16 * Number.EPSILON * frameArea
  if (hole) assert.ok(Math.abs(frames[0].area - frameArea) <= rounding, 'enclosing disk area')
  const cornerArea = -sign * (target?.area ?? 0)
  assert.ok(
    Math.abs(area - frameArea - cornerArea) <= rounding + 1e-6 * Math.abs(cornerArea),
    'filled area',
  )
}

for (const sign of [-1, 1]) {
  for (const tolerance of [1e-7, 1e-9]) {
    const direction = sign < 0 ? 'erode' : 'dilate'
    const offset = (contours, delta) =>
      computePlanarContours({ operation: 'offset', contours, distance: sign * delta, tolerance })
    for (const d of [early, last, 1.25, 1.251, short]) {
      for (const start of d === early ? [0] : [0, early]) {
        const path = start ? 'refeed' : 'direct'
        const reject = d === short && tolerance === 1e-7
        const label = reject ? 'short-edge refusal' : 'geometry'
        test(`offset last corner ${direction} ${path} d=${d} eps=${tolerance} ${label}`, async () => {
          let contours = input(sign)
          if (start) {
            const first = await offset(contours, start)
            check(first, start, sign, tolerance)
            contours = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
          }
          if (reject) {
            const { dx, dy, chord, area, bulge } = reference(d)
            assert.ok(area > tolerance ** 2 && bulge > 1e-8, 'surviving native corner')
            assert.ok(
              dy > 0 && dy < tolerance && Math.min(dx, chord) > tolerance,
              'only the vertical leg is short',
            )
            await assert.rejects(offset(contours, d - start), {
              name: 'KJValidationError',
              message: 'Contour operation refused: World writeback collapsed a boundary edge',
              details: { status: 'refused', code: 'validation_failed' },
            })
          } else {
            check(await offset(contours, d - start), d, sign, tolerance)
          }
        })
      }
    }
  }
}

// In the orthonormal basis (4,-3)/5, (3,4)/5 the rectangle spans
// [-4.5,6.75] x [-9,11]. All source vertices are exact binary fractions.
function rotatedInput(sign, a, b) {
  const ring = (points, bulge) => ({
    closed: true,
    vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge })),
  })
  const rectangle = [
    [-9, -4.5],
    [0, -11.25],
    [12, 4.75],
    [3, 11.5],
  ]
  if (sign > 0) rectangle.reverse()
  assert.equal(a * a + b * b, 1.25 ** 2, 'same disk for every diameter')
  const rings = [
    ring(rectangle, 0),
    ring(
      [
        [-a, -b],
        [a, b],
      ],
      sign,
    ),
  ]
  if (sign > 0)
    rings.unshift(
      ring(
        [
          [-71, 0],
          [71, 0],
        ],
        1,
      ),
    )
  return rings
}

function rotatedReference(d, tolerance) {
  // Lift the exact binary64 request, including d and tolerance. A positive
  // power at the last corner must exceed the whole radial tolerance band.
  const unit = 2 ** 96
  const lift = (v) => BigInt(v * unit)
  const shift = lift(d)
  const X = lift(6.75) - shift
  const Y = lift(11) - shift
  const R = lift(1.25) + shift
  const power = (u, v) => u * u + v * v - R * R
  const left = shift - lift(4.5)
  const bottom = shift - lift(9)
  assert.ok(power(left, bottom) < 0n && power(left, Y) < 0n && power(X, bottom) < 0n)
  const excess = power(X, Y)
  if (d >= 5) {
    assert.ok(d === 5 ? excess === 0n : excess < 0n, 'certified corner extinction')
    return null
  }
  const eps = lift(tolerance)
  assert.ok(excess > eps * (2n * R + eps), 'radial clearance exceeds tolerance')
  const x = 6.75 - d,
    y = 11 - d,
    r = 1.25 + d
  const residual = Number(excess) / unit ** 2
  const clearance = residual / (Math.hypot(x, y) + r)
  const dx = residual / (x + Math.sqrt(r * r - y * y))
  const dy = residual / (y + Math.sqrt(r * r - x * x))
  const theta = 2 * Math.asin(Math.hypot(dx, dy) / (2 * r))
  const area = (dx * dy - r * r * segment(theta)) / 2
  assert.ok(Math.min(dx, dy) > tolerance && area > tolerance ** 2, 'surviving corner')
  return { x: 5 - d, y: 5 - d, dx, dy, clearance, area, bulge: Math.tan(theta / 4) }
}

function checkRotated({ contours, receipt, area }, d, sign, tolerance) {
  const target = rotatedReference(d, tolerance)
  const hole = sign > 0
  const corners = contours.filter((ring) => ring.hole === hole)
  const frames = contours.filter((ring) => ring.hole !== hole)
  assert.equal(receipt.tolerance, tolerance)
  assert.equal(receipt.backendTolerance, tolerance)
  assert.equal(receipt.resultCount, contours.length)
  assert.ok(contours.every((ring) => ring.closed))
  assert.equal(frames.length, Number(hole), 'enclosing disk count')
  assert.equal(
    corners.length,
    Number(target !== null),
    `corner count at d=${d}, clearance=${target?.clearance ?? 0}`,
  )
  if (target) {
    const [corner] = corners
    const radial = Math.max(...corner.vertices.map(({ point: [x, y] }) => Math.hypot(x, y)))
    assert.ok(Math.abs((radial - (1.25 + d)) / target.clearance - 1) <= 1e-6, 'returned clearance')
    // Translate by the exact extinction point before projecting onto the
    // two rectangle axes. The surviving tip is now (5-d, 5-d).
    const vertices = corner.vertices.map(({ point: [x, y], bulge }) => {
      const u = x - 5,
        v = y - 3.75
      return { point: [(4 * u - 3 * v) / 5, (3 * u + 4 * v) / 5], bulge }
    })
    checkCorner({ vertices, area: corner.area }, target, sign, tolerance)
  }
  const frameArea = hole ? Math.PI * (71 + d) ** 2 : 0
  const rounding = 16 * Number.EPSILON * frameArea
  if (hole) assert.ok(Math.abs(frames[0].area - frameArea) <= rounding, 'enclosing disk area')
  const cornerArea = -sign * (target?.area ?? 0)
  assert.ok(
    Math.abs(area - frameArea - cornerArea) <= rounding + 1e-6 * Math.abs(cornerArea),
    'filled area',
  )
}

for (const [diameter, a, b] of [
  ['horizontal', 1.25, 0],
  ['vertical', 0, 1.25],
  ['3:4:5', 0.75, 1],
]) {
  for (const sign of [-1, 1]) {
    const direction = sign < 0 ? 'erode' : 'dilate'
    for (const tolerance of [1e-7, 1e-9]) {
      for (const d of [4.99999995, 5, 5.001]) {
        test(`offset rotated last corner ${diameter} ${direction} d=${d} eps=${tolerance}`, async () => {
          const result = await computePlanarContours({
            operation: 'offset',
            contours: rotatedInput(sign, a, b),
            distance: sign * d,
            tolerance,
          })
          checkRotated(result, d, sign, tolerance)
        })
      }
    }
  }
}

// Sample 72. The horizontal diameter ends inside the surviving arc.
// Keeping that seam would leave a chord of about 7.82e-8.
const depth72 = 0.32812494786329854
const radius72 = 5 / 64

function input72(sign, a, b) {
  const ring = (points, bulge) => ({
    closed: true,
    vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge })),
  })
  const rectangle = [
    [-3807, 1836],
    [-1352, -4056],
    [5560, -1176],
    [3105, 4716],
  ].map(([x, y]) => [x / 6656, y / 6656])
  if (sign > 0) rectangle.reverse()
  assert.equal(a * a + b * b, radius72 ** 2, 'same circular support')
  const rings = [
    ring(rectangle, 0),
    ring(
      [
        [-a, -b],
        [a, b],
      ],
      sign,
    ),
  ]
  if (sign > 0)
    rings.unshift(
      ring(
        [
          [-4.75, 0],
          [4.75, 0],
        ],
        1,
      ),
    )
  return rings
}

function reference72() {
  // Along (5,-12)/13 and (12,5)/13 the two lines reach (5,12)/32
  // at d=21/64. Factor their squared excess over the expanded circle.
  const g = 21 / 64 - depth72
  const x = 5 / 32 + g
  const y = 12 / 32 + g
  const r = radius72 + depth72
  const excess = g * (15 / 8 + g)
  const clearance = excess / (Math.hypot(x, y) + r)
  const dx = excess / (x + Math.sqrt(r * r - y * y))
  const dy = excess / (y + Math.sqrt(r * r - x * x))
  const sweep = 2 * Math.asin(Math.hypot(dx, dy) / (2 * r))
  const area = (dx * dy - r * r * segment(sweep)) / 2
  const world = (u, v) => [(5 * u + 12 * v) / 13, (5 * v - 12 * u) / 13]
  return {
    r,
    clearance,
    dx,
    dy,
    sweep,
    area,
    tip: world(x, y),
    left: world(x - dx, y),
    bottom: world(x, y - dy),
  }
}

function check72({ vertices, area }, sign, tolerance, target) {
  const { r, clearance, dx, dy, tip, left, bottom } = target
  const i = vertices.findIndex((v, j) => v.bulge === 0 && vertices.at(j - 1).bulge === 0)
  assert.notEqual(i, -1, 'missing junction of the two true legs')
  const p = vertices[i].point
  const ends = [vertices.at(i - 1).point, vertices[(i + 1) % vertices.length].point]
  const [topEnd, rightEnd] = sign > 0 ? ends : ends.reverse()
  const limit = Math.min(dx, dy) * 1e-6
  assert.ok(distance(p, tip) <= limit, 'corner position')
  assert.ok(Math.abs(Math.hypot(p[0], p[1]) - r - clearance) <= limit, 'radial clearance')
  assert.ok(
    distance(topEnd, left) <= limit && Math.abs(distance(p, topEnd) - dx) <= limit,
    'top leg',
  )
  assert.ok(
    distance(rightEnd, bottom) <= limit && Math.abs(distance(p, rightEnd) - dy) <= limit,
    'right leg',
  )

  // Integrate each emitted arc separately so splitting at the diameter
  // is optional whenever every emitted chord clears the writeback limit.
  let lines = 0
  let sweep = 0
  let twiceArea = 0
  for (const [j, { point: a, bulge: k }] of vertices.entries()) {
    const b = vertices[(j + 1) % vertices.length].point
    const chord = distance(a, b)
    assert.ok(chord > tolerance, `edge ${j} chord ${chord} <= ${tolerance}`)
    twiceArea += (a[0] - p[0]) * (b[1] - p[1]) - (a[1] - p[1]) * (b[0] - p[0])
    if (k === 0) {
      lines++
      continue
    }
    const angle = 4 * Math.atan(k)
    const radius = (chord * (1 + k * k)) / (4 * Math.abs(k))
    assert.ok(sign * k > 0 && Math.abs(radius / r - 1) <= 1e-6, 'native circle support')
    assert.ok(Math.abs(Math.hypot(a[0], a[1]) - r) <= limit, 'arc endpoint')
    sweep += angle
    twiceArea += radius ** 2 * segment(angle)
  }
  assert.equal(lines, 2, 'two straight legs')
  assert.ok(Math.abs(sweep / (sign * target.sweep) - 1) <= 1e-6, 'complete circular sweep')
  const expected = -sign * target.area
  assert.ok(Math.abs(area / expected - 1) <= 1e-6, 'reported corner area')
  assert.ok(Math.abs(twiceArea / (2 * expected) - 1) <= 1e-6, 'integrated corner area')
}

for (const [diameter, a, b] of [
  ['horizontal', radius72, 0],
  ['vertical', 0, radius72],
  ['3:4:5', 3 / 64, 4 / 64],
]) {
  for (const sign of [-1, 1]) {
    const direction = sign < 0 ? 'erode' : 'dilate'
    for (const tolerance of [1e-7, 1e-9]) {
      test(`offset last corner sample 72 ${diameter} ${direction} eps=${tolerance}`, async () => {
        const target = reference72()
        assert.ok(Math.min(target.clearance, target.dx, target.dy) > tolerance)
        assert.ok(target.area > tolerance ** 2)
        const { contours, receipt } = await computePlanarContours({
          operation: 'offset',
          contours: input72(sign, a, b),
          distance: sign * depth72,
          tolerance,
        })
        assert.equal(receipt.backendTolerance, tolerance)
        assert.equal(receipt.resultCount, contours.length)
        assert.equal(contours.length, sign > 0 ? 2 : 1)
        assert.ok(contours.every((ring) => ring.closed))
        const corners = contours.filter((ring) => ring.hole === sign > 0)
        assert.equal(corners.length, 1, 'one surviving corner')
        check72(corners[0], sign, tolerance, target)
      })
    }
  }
}
