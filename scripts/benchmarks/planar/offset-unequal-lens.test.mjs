import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const ulp = 2 ** -53
const gap = 2 ** -30
const unit = 1n << 192n
const lift = (x) => BigInt(x * Number(unit))

function lens(x, y, a, b, cx = 0, cy = 0) {
  return {
    closed: true,
    vertices: [
      { point: [cx - x, cy - y, 0], bulge: a },
      { point: [cx + x, cy + y, 0], bulge: b },
    ],
  }
}

// The two minor arcs bound an intersection of disks. In chord coordinates
// their outer tips are at -L*a and L*b, with L the original half chord.
// Insetting both disks moves each tip by d. Test L*(a+b) > 2*d exactly
// on the actual binary64 vertices, including the first offset's rounding.
function reference({ vertices: [p, q] }, d, sign) {
  const [a, b] = [sign * p.bulge, sign * q.bulge]
  assert.ok(a > 0 && a <= 1 && b > 0 && b <= 1)
  const [dx, dy] = [0, 1].map((i) => lift(q.point[i]) - lift(p.point[i]))
  const power = (dx * dx + dy * dy) * (lift(a) + lift(b)) ** 2n - (4n * unit * lift(d)) ** 2n
  if (power <= 0n) return null

  const length = Math.hypot(Number(dx), Number(dy))
  const L = length / (2 * Number(unit))
  const sum = a + b
  // Rationalize g = L - 2d/(a+b). Subtracting the two disk equations
  // gives the new chord's normal shift and the two sagittas a*g, b*g.
  const g = Number(power) / Number(4n * unit ** 4n) / (sum * (L * sum + 2 * d))
  const shift = (sign * d * (b - a)) / sum
  const half = Math.sqrt(g * (g + (2 * d * (1 - a + a * (1 - b))) / sum))
  const tangent = [Number(dx) / length, Number(dy) / length]
  const normal = [-tangent[1], tangent[0]]
  const center = normal.map((n, i) => (p.point[i] + q.point[i]) / 2 + shift * n)
  const heights = [a * g, b * g]
  const area = heights.reduce((total, h) => {
    const radius = (half ** 2 + h ** 2) / (2 * h)
    const offset = radius - h
    return total + radius ** 2 * Math.atan2(half, offset) - half * offset
  }, 0)
  assert.ok(2 * half > tolerance && area > tolerance ** 2, 'writable lens')
  return { center, tangent, half, heights, area }
}

function close(got, expected, error, label) {
  assert.ok(Math.abs(got - expected) <= error, `${label}: ${got} vs ${expected} ± ${error}`)
}

function checkLens(ring, ref, sign) {
  assert.ok(ring.closed)
  assert.equal(ring.vertices.length, 2, 'two native arcs')
  const { center, tangent, half, heights, area } = ref
  const along = ({ point }) =>
    (point[0] - center[0]) * tangent[0] + (point[1] - center[1]) * tangent[1]
  const [p, q] = [...ring.vertices].sort((a, b) => along(a) - along(b))
  const chord = Math.hypot(q.point[0] - p.point[0], q.point[1] - p.point[1])
  assert.ok(chord > tolerance && sign * ring.area > tolerance ** 2)
  const round = 128 * Number.EPSILON
  for (const [i, v] of [p, q].entries()) {
    for (const j of [0, 1]) {
      const expected = center[j] + (2 * i - 1) * half * tangent[j]
      close(
        v.point[j],
        expected,
        round * half + 2 * Number.EPSILON * Math.abs(center[j]),
        'endpoint',
      )
    }
    close(sign * v.bulge, heights[i] / half, round, 'outgoing bulge')
  }
  // Translation can round a tiny chord. Check both the ideal disk
  // intersection and the Green integral of the actual written arcs.
  const error = 4 * round + (8 * Number.EPSILON * Math.hypot(...center)) / half
  close(sign * ring.area, area, error * area, 'analytic area')
  close(ring.area, measuredArea(ring.vertices), round * area, 'written area')
}

async function run(input, steps, hole, survives = true) {
  const sign = hole ? -1 : 1
  let contours = hole ? [lens(16, 0, 1, 1), input] : [input]
  let face = input
  let depth = 0
  for (const [i, d] of steps.entries()) {
    const ref = reference(face, d, sign)
    assert.equal(Boolean(ref), i < steps.length - 1 || survives, 'actual support survival')
    const out = await computePlanarContours({
      operation: 'offset',
      contours,
      distance: -sign * d,
      tolerance,
    })
    depth += d
    assert.equal(
      out.contours.length,
      Number(hole) + Number(Boolean(ref)),
      `ring count at step ${i + 1}`,
    )
    const faces = out.contours.filter((c) => c.hole === hole)
    assert.equal(faces.length, Number(Boolean(ref)))
    face = faces[0]
    if (ref) checkLens(face, ref, sign)
    const frame = hole ? Math.PI * (16 + depth) ** 2 : 0
    const total = frame + (face?.area ?? 0)
    close(out.area, total, 32 * Number.EPSILON * Math.abs(total), 'net area')
    contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
  }
}

for (const hole of [false, true]) {
  const sign = hole ? -1 : 1
  const role = hole ? 'hole' : 'inset'
  const k = (n) => sign * (1 - n * ulp)
  for (const [label, input] of [
    ['minimal', lens(1, 0, k(1), k(2))],
    ['translated', lens(1, 0, k(1), k(2), 0.1)],
    ['vertical', lens(0, 1, k(0), k(1))],
    ['oblique', lens(0.6, 0.8, k(1), k(128), 0.125, -0.375)],
  ]) {
    test(`unequal lens ${role} ${label} refeed`, () => run(input, [0.1, 0.9 - gap], hole))
  }
  test(`unequal lens ${role} distinct sagittas`, () =>
    run(lens(1, 0, sign, sign * (1 - 2 ** -24)), [0.1, 0.9 - 2 ** -25 - gap], hole))
  for (const [a, b] of [
    [0, 1],
    [1, 0],
    [1, 2],
  ]) {
    test(`unequal lens ${role} direct ${a}/${b}`, () =>
      run(lens(1, 0, k(a), k(b)), [1 - gap], hole))
  }
  test(`unequal lens ${role} exact extinction`, () =>
    run(lens(1, 0, k(0), k(2)), [1 - ulp], hole, false))
  test(`unequal lens ${role} past extinction after refeed`, () =>
    run(lens(1, 0, k(1), k(2)), [0.1, 0.9 + gap], hole, false))
}
