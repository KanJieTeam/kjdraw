import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const u = 4 * Math.SQRT1_2
const disk = (x, bulge) => ({
  closed: true,
  vertices: [-u, u].map((t) => ({ point: [x + t, 8 + t, 0], bulge })),
})
const shell = {
  closed: true,
  vertices: [-50, 50].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
}

// The rounded endpoints put the right center at 6 - 2^-52. Lift them
// before averaging, and keep both offset increments on the same exact grid.
const unit = 1n << 128n
const lift = (x) => BigInt(x * Number(unit))
const real = (x) => Number(x) / Number(unit)
function reference(d) {
  const [[x, y], [a, b]] = disk(6, 1).vertices.map(({ point }) => point.map(lift))
  const center = (x + a) / 2n
  const r2 = ((a - x) ** 2n + (b - y) ** 2n) / 4n
  const r = Math.sqrt(Number(r2)) / Number(unit)
  const radius = r + real(d)
  // Rationalize r + d - center. Only the predecessor of 2 leaves a gap.
  const numerator = r2 - (center - d) ** 2n
  const excess = Number(numerator) / Number(unit ** 2n) / (r + real(center - d))
  const h = Math.sqrt(Math.max(0, excess) * (radius + real(center)))
  const theta = 2 * Math.atan2(h, real(center))
  const segment = theta < 1e-3 ? theta ** 3 * (1 / 6 - theta ** 2 / 120) : theta - Math.sin(theta)
  const area = radius ** 2 * (h ? 2 * Math.PI - segment : Math.PI)
  return { excess, h, area }
}

// The x-coordinate of a bulge arc has a positive denominator and a
// quadratic numerator. Exclude both crossing and tangency between vertices.
function side({ vertices }) {
  const sign = BigInt(Math.sign(vertices[0].point[0]))
  for (const [i, { point: p, bulge }] of vertices.entries()) {
    const q = vertices[(i + 1) % vertices.length].point
    const a = lift(p[0]),
      b = lift(q[0]),
      k = lift(bulge)
    assert.ok(sign * a > 0n, 'vertex on or across the separating axis')
    const m = (a + b) * (unit * unit - k * k) + 2n * k * unit * (lift(q[1]) - lift(p[1]))
    if (sign * m < 0n) {
      assert.ok(m * m < 4n * a * b * (unit * unit + k * k) ** 2n, 'lost the positive gap')
    }
  }
  return Number(sign)
}

function check(out, sign, d, tolerance) {
  const { excess, h, area } = reference(d)
  const count = excess < 0 ? 2 : 1
  const holes = sign < 0
  const fronts = out.contours.filter((ring) => ring.hole === holes)
  assert.equal(fronts.length, count, 'offset disk components')
  assert.equal(out.contours.length, count + Number(holes), 'frame and fronts')
  const frame = holes ? Math.PI * (50 - real(d)) ** 2 : 0
  assert.ok(Math.abs(out.area - (frame + sign * count * area)) <= 1e-7, 'filled area')
  for (const ring of fronts) {
    assert.ok(ring.closed && ring.vertices.every((v) => sign * v.bulge > 0), 'native circular arcs')
    assert.ok(Math.abs(ring.area - sign * area) <= 1e-7, 'reported front area')
    assert.ok(Math.abs(measuredArea(ring.vertices) - sign * area) <= 1e-7, 'integrated front area')
  }
  if (count === 2) {
    assert.deepEqual(fronts.map(side).sort(), [-1, 1])
  } else {
    for (const y of [8 - h, 8 + h]) {
      const limit = Math.min(tolerance, h * 1e-6)
      assert.ok(
        fronts[0].vertices.some(({ point: [a, b] }) => Math.hypot(a, b - y) <= limit),
        `missing intersection at (0, ${y})`,
      )
    }
  }
}

for (const tolerance of [1e-7, 1e-9]) {
  for (const sign of [1, -1]) {
    const direction = sign > 0 ? 'dilate' : 'erode'
    for (const first of [2 - 2 ** -52, 2, 2 + 2 ** -51]) {
      test(`offset diagonal chain ${direction} d=${first} then 0.5 tolerance=${tolerance}`, async (t) => {
        let contours = [disk(-6, sign), disk(6, sign)]
        if (sign < 0) contours.unshift(shell)
        let d = 0n
        for (const increment of [first, 0.5]) {
          const distance = sign * increment
          const out = await computePlanarContours({
            operation: 'offset',
            contours,
            distance,
            tolerance,
          }).catch((error) => {
            if (error.details?.status === 'refused') {
              t.diagnostic(
                `step ${d === 0n ? 1 : 2} refused ${error.details.code} at distance=${distance}`,
              )
            }
            throw error
          })
          d += lift(increment)
          check(out, sign, d, tolerance)
          contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        }
      })
    }
  }
}

// Reconstruct the supporting circle of each emitted arc in lifted coordinates.
// Its center is (x, y) / den. The oriented chord selects the actual sweep,
// including both endpoints, even if a contact is inside an unsplit arc.
function circleArcs({ vertices }) {
  return vertices.map(({ point, bulge }, i) => {
    const [p, q] = point.map(lift)
    const [u, v] = vertices[(i + 1) % vertices.length].point.map(lift)
    const k = lift(bulge)
    const turn = k > 0n ? 1n : -1n
    const den = 4n * unit * k * turn
    const f = turn * (unit ** 2n - k ** 2n)
    const x = ((p + u) * den) / 2n - (v - q) * f
    const y = ((q + v) * den) / 2n + (u - p) * f
    const r2 = (x - p * den) ** 2n + (y - q * den) ** 2n
    const side = (a, b, w) => turn * ((v - q) * (a - p * w) - (u - p) * (b - q * w))
    return { x, y, den, r2, side }
  })
}

// Return an integer with the sign of a + b sqrt(h), without rounding the roots.
function radicalSign(a, b, h) {
  if (!b || !h) return a
  if (a * b >= 0n) return b
  return (a > 0n ? 1n : -1n) * (a * a - b * b * h)
}

function checkContact(left, right, site) {
  let touched = false
  for (const a of left) {
    for (const b of right) {
      // Clear both center denominators. Intersect the two supporting circles
      // at (x + u sqrt(h), y + v sqrt(h)) / den, then clip to both arcs.
      const ax = a.x * b.den,
        ay = a.y * b.den
      const dx = b.x * a.den - ax,
        dy = b.y * a.den - ay
      const d2 = dx * dx + dy * dy
      assert.ok(d2 > 0n, 'distinct disk centers')
      const r2 = a.r2 * b.den ** 2n
      const t = d2 + r2 - b.r2 * a.den ** 2n
      const h = 4n * d2 * r2 - t * t
      if (h < 0n) continue
      const den = 2n * d2 * a.den * b.den
      const x = 2n * d2 * ax + t * dx,
        y = 2n * d2 * ay + t * dy
      for (const s of [-1n, 1n]) {
        const u = -s * dy,
          v = s * dx
        if ([a, b].some((arc) => radicalSign(arc.side(x, y, den), arc.side(u, v, 0n), h) < 0n))
          continue
        assert.ok(site, 'non-neighbors intersect')
        assert.ok(
          radicalSign(x - lift(site[0]) * den, u, h) === 0n &&
            radicalSign(y - lift(site[1]) * den, v, h) === 0n,
          `intersection away from the expected contact (${site})`,
        )
        touched = true
      }
    }
  }
  assert.equal(touched, Boolean(site), `missing contact at (${site})`)
}

function checkGrid(out, centers, radius, sign, d, tolerance) {
  const expected = centers.map(([x, y]) => [x, y, radius, sign])
  if (sign < 0) expected.push([0, 0, 150 - d, 1])
  assert.equal(out.contours.length, expected.length, 'one boundary per circle')
  const remaining = new Set(out.contours)
  let total = 0
  const arcs = expected.map(([x, y, r, turn]) => {
    const ring = [...remaining].find(({ vertices }) =>
      vertices.every(({ point: [a, b] }) => Math.abs(Math.hypot(a - x, b - y) - r) <= tolerance),
    )
    assert.ok(ring, `missing circle at (${x}, ${y})`)
    remaining.delete(ring)
    assert.equal(ring.hole, turn < 0, 'circle role')
    assert.ok(ring.closed && ring.vertices.every((v) => turn * v.bulge > 0), 'native circular arcs')
    const area = turn * Math.PI * r ** 2
    assert.ok(Math.abs(ring.area - area) <= 1e-7, 'reported circle area')
    assert.ok(Math.abs(measuredArea(ring.vertices) - area) <= 1e-7, 'integrated circle area')
    total += area
    const pieces = circleArcs(ring)
    for (const arc of pieces) {
      assert.ok(
        Math.hypot(real(arc.x / arc.den) - x, real(arc.y / arc.den) - y) <= tolerance,
        'arc center',
      )
    }
    return pieces
  })
  assert.ok(Math.abs(out.area - total) <= 1e-7, 'filled grid area')
  for (const [i, [x, y]] of centers.entries()) {
    for (const [j, [a, b]] of centers.entries()) {
      if (j <= i) continue
      const adjacent = (a - x) ** 2 + (b - y) ** 2 === (2 * radius) ** 2
      checkContact(arcs[i], arcs[j], adjacent ? [(a + x) / 2, (b + y) / 2] : null)
    }
  }
}

const circle = (x, y, dx, dy, bulge) => ({
  closed: true,
  vertices: [-1, 1].map((s) => ({ point: [x + s * dx, y + s * dy, 0], bulge })),
})
for (const [dx, dy, d] of [
  [4, 0, 2],
  [12, 16, 10],
]) {
  const r = Math.hypot(dx, dy) + d
  const grid = (axis) => axis.flatMap((x) => axis.map((y) => [x, y]))
  const square = grid([-r, r])
  const layouts = { L: square.slice(0, 3), square, '3x3': grid([-2 * r, 0, 2 * r]) }
  for (const [name, centers] of Object.entries(layouts)) {
    for (const sign of [1, -1]) {
      for (const tolerance of [1e-7, 1e-9]) {
        const distance = sign * d
        test(`offset exact contact ${name} d=${distance} tolerance=${tolerance}`, async () => {
          const contours = centers.map(([x, y]) => circle(x, y, dx, dy, sign))
          if (sign < 0) contours.unshift(circle(0, 0, 150, 0, 1))
          const out = await computePlanarContours({
            operation: 'offset',
            contours,
            distance,
            tolerance,
          })
          checkGrid(out, centers, r, sign, d, tolerance)
        })
      }
    }
  }
}
