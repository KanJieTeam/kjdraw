import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const major = [
  [-5, -6, 0],
  [0, -3, -1.25],
  [0, 3, 0],
  [-5, 6, 0],
]
const paired = [
  [-3.125, -7, 0],
  [0, -0.875, -0.75],
  [-3, 0, -0.75],
  [0, 0.875, 0],
  [-3.125, 7, 0],
]

const reverse = (rows) => rows.map(([x, y], i) => [x, y, -rows.at(i - 1)[2]]).reverse()
const ring = (rows) => ({
  closed: true,
  vertices: rows.map(([x, y, bulge]) => ({ point: [x, y, 0], bulge })),
})
function source(rows, hole) {
  if (!hole) return [ring(rows)]
  return [
    ring([
      [-16, 0, 1],
      [16, 0, 1],
    ]),
    ring(reverse(rows)),
  ]
}

// Read CCW from the lower end of the arc chain, leaving the feed unchanged.
function read({ vertices, hole }) {
  const raw = vertices.map(({ point: [x, y], bulge }) => [x, y, bulge])
  const rows = hole ? reverse(raw) : raw
  const i = rows.findIndex((p, j) => p[2] < 0 && rows.at(j - 1)[2] === 0)
  assert.ok(i >= 0, 'native clockwise arc')
  return rows.slice(i).concat(rows.slice(0, i))
}

const unit = 1n << 160n
const lift = (v) => BigInt(v * Number(unit))

// A has left extremum -15/4. The two C arcs share center (-527/384,0)
// and left extremum -3. In B the actual upper center can move above y=0.
// Its left normal is then on the finite upper arc. The lower arc mirrors it.
function reference(rows, step) {
  const [a, b, top, bottom] = rows.slice(-4)
  assert.ok(top[0] === bottom[0] && top[1] === -bottom[1], 'symmetric vertical wall')
  assert.ok(rows[0][0] === b[0] && rows[0][1] === -b[1] && rows[0][2] === a[2])
  assert.ok(rows.length === 4 || (rows.length === 5 && a[1] === 0), 'axial seam')
  const [x, y, k] = [a[0], a[1], -a[2]].map(lift)
  const dx = lift(b[0]) - x
  const dy = lift(b[1]) - y
  const q = 4n * k * unit
  const den = q * unit
  const f = unit ** 2n - k ** 2n
  const cx = q * x + (q * dx) / 2n + f * dy
  const cy = q * y + (q * dy) / 2n - f * dx
  const r2 = (cx - q * x) ** 2n + (cy - q * y) ** 2n
  const h = cx - q * lift(top[0])
  const z = h - 2n * q * lift(step)
  assert.ok(z > 0n && cy >= 0n && cy < q * lift(b[1]), 'finite axial support')
  // Sign(H-R-2d) is exact. A split must cover the axis as well, excluding
  // a third pocket between two distinct minima of the mirrored branches.
  const power = z * z - r2
  if (power <= 0n && cy > 0n) assert.ok(z <= cx - q * x, 'seam covered')
  const real = (n) => Number(n) / Number(den)
  const r = Math.sqrt(Number(r2)) / Number(den)
  const radius = r + step
  const gap = Number(power) / Number(den ** 2n) / (real(z) + r)
  const tip = power > 0n ? null : real(cy) + Math.sqrt(-gap * (real(h) + r))
  const wall = top[0] + step
  // Round the seam only after recovering the wall's rounding residual
  // and the sagitta between the left normal and the axis.
  const residual = top[0] - wall + step
  const sag = real(cy) ** 2 / (radius + Math.sqrt(radius ** 2 - real(cy) ** 2))
  const seam = wall + (residual + gap + sag)

  // Upper flank y=m*x+c meets the expanded circle at the smaller x root.
  const m = (top[1] - b[1]) / (top[0] - b[0])
  const c = b[1] - m * b[0] - step * Math.hypot(1, m)
  const v = m * real(cx) + c - real(cy)
  const hit = real(cx) - (m * v + Math.sqrt((1 + m * m) * radius ** 2 - v * v)) / (1 + m * m)
  const height = m * hit + c
  const corner = m * wall + c
  const start = tip === null ? seam : wall
  const angle = (u, t) => Math.atan2(t - real(cy), real(cx) - u)
  const turn = angle(hit, height) - angle(start, tip ?? 0)
  const polygon = (hit - wall) * (corner - (tip ?? 0)) + (start - wall) * height
  const area = (polygon - radius ** 2 * (turn - Math.sin(turn))) / 2
  assert.ok(hit > wall && height > (tip ?? 0) && turn > 0 && area > 0)
  return { wall, seam, gap, tip, turn, area, hit, height, corner }
}

// The signed distance to the descending wall along a rational circular
// arc has numerator A(1-t)^2 + M*t*(1-t) + B*t^2. At a wall endpoint
// M >= 0 excludes a second crossing, even below a coordinate ULP.
function checkWall(a, b, u, v, open) {
  const dx = lift(v[0]) - lift(u[0])
  const dy = lift(v[1]) - lift(u[1])
  const side = ([x, y]) => dx * (lift(y) - lift(u[1])) - dy * (lift(x) - lift(u[0]))
  const p = side(a)
  const q = side(b)
  const k = lift(a[2])
  const dot = dx * (lift(b[0]) - lift(a[0])) + dy * (lift(b[1]) - lift(a[1]))
  const m = (p + q) * (unit ** 2n - k ** 2n) - 2n * k * unit * dot
  assert.ok(open ? p > 0n && q > 0n : p * q === 0n && p + q > 0n, 'wall endpoints')
  assert.ok(m >= 0n || m * m < 4n * p * q * (unit ** 2n + k ** 2n) ** 2n, 'arc crosses wall')
}

function near(value, target, error = 3e-14) {
  assert.ok(Math.abs(value - target) <= error, `${value} vs ${target}`)
}

function check(out, hole, depth, { gap, tip, wall, turn, area, hit, height, corner }) {
  const open = tip === null
  const faces = out.contours.filter((p) => p.hole === hole)
  const frame = out.contours.filter((p) => p.hole !== hole)
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(frame.length, Number(hole))
  assert.equal(faces.length, open ? 1 : 2, `signed clearance ${gap}`)
  const disk = hole ? Math.PI * (16 + depth) ** 2 : 0
  if (hole) near(frame[0].area, disk, 2e-12)
  const signed = (hole ? -2 : 2) * area
  near(out.area, disk + signed, 2e-12)
  const walks = faces.map(read).sort((a, b) => a[0][1] - b[0][1])
  if (!open) {
    const lo = walks[0][1]
    const hi = walks[1][0]
    if (tip === 0) assert.ok(lo[0] === hi[0] && lo[1] === hi[1], 'one shared contact')
    else assert.ok(lo[1] < 0 && hi[1] > 0, `separate tips at ±${tip}`)
    near(lo[1], -tip)
    near(hi[1], tip)
  }
  for (const face of faces) {
    assert.ok(face.closed)
    near(face.area, signed / faces.length, 3e-13)
    near(measuredArea(face.vertices), signed / faces.length, 3e-13)
  }
  for (const [i, rows] of walks.entries()) {
    const count = open ? rows.length - 3 : 1
    assert.ok(open ? count === 1 || count === 2 : rows.length === 3)
    const [u, v] = open ? rows.slice(-2) : i ? [rows[2], rows[0]] : rows.slice(1)
    near(u[0], wall)
    near(v[0], wall)
    assert.ok(u[1] > v[1])
    if (open || i === 0) {
      near(rows[0][0], hit)
      near(rows[0][1], -height)
      near(v[1], -corner)
    }
    if (open || i === 1) {
      near(rows[count][0], hit)
      near(rows[count][1], height)
      near(u[1], corner)
    }
    let sweep = 0
    for (const [j, p] of rows.entries()) {
      const next = rows[(j + 1) % rows.length]
      assert.ok(Math.hypot(next[0] - p[0], next[1] - p[1]) > tolerance)
      if (j >= count) assert.equal(Math.abs(p[2]), 0)
      else {
        assert.ok(p[2] < 0)
        checkWall(p, next, u, v, open)
        sweep -= 4 * Math.atan(p[2])
      }
    }
    near(sweep, open ? 2 * turn : turn)
  }
  return walks[0]
}

for (const hole of [false, true]) {
  const offset = (contours, d) =>
    computePlanarContours({ operation: 'offset', contours, distance: hole ? d : -d, tolerance })
  for (const [name, input, d] of [
    ['A', major, 0.625],
    ['B', paired, 1 / 32],
    ['C', paired, 1 / 16],
  ]) {
    // At powers of two the previous float is only half as far as the next.
    const ulp = name === 'A' ? 2 ** -53 : d * Number.EPSILON
    for (const step of [d - (name === 'A' ? ulp : ulp / 2), d, d + ulp]) {
      test(`axial seam ${name} ${hole ? 'complement' : 'inset'} step=${step}`, async (t) => {
        let contours = source(input, hole)
        let rows = input.slice(1).concat([input[0]])
        if (name === 'B') {
          const first = await offset(contours, d)
          rows = check(first, hole, d, reference(rows, d))
          contours = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        }
        const ref = reference(rows, step)
        t.diagnostic(`gap=${ref.gap} tip=${ref.tip}`)
        let out
        try {
          out = await offset(contours, step)
        } catch (error) {
          // Only an open seam rounding onto the wall can lose its x slot.
          if (ref.tip !== null || ref.seam !== ref.wall) throw error
          assert.ok(error instanceof KJValidationError && error.details?.status === 'refused')
          assert.ok(
            error.details.code === 'precision_exhausted' ||
              (error.details.code === 'validation_failed' &&
                /World writeback.*(contact|clearance|gap)/i.test(error.message)),
          )
          t.diagnostic(`explicit refusal ${error.details.code} ${error.message}`)
          return
        }
        check(out, hole, step + (name === 'B' ? d : 0), ref)
      })
    }
  }
}
