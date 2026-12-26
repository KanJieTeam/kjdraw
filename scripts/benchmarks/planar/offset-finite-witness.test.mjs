import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', tolerance: 1e-9, contours, distance })
const ring = (points, bulge = 0) => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge })),
})
const square = (x, y, turn) =>
  ring([
    [x, y],
    [-turn * y, turn * x],
    [-x, -y],
    [turn * y, -turn * x],
  ])
const disk = (x, y, dx, dy, bulge) =>
  ring(
    [
      [x - dx, y - dy],
      [x + dx, y + dy],
    ],
    bulge,
  )

// Keep the input order and signed diameter directions. Both affect the
// binary64 endpoints and bulges that define the second offset's input.
const sources = {
  g20: () => [
    disk(4, 3, -1, 0, -1),
    disk(-3, 4, -1, 0, -1),
    disk(-3, -4, -1, 0, -1),
    disk(3, -4, -1, 0, -1),
    disk(5, 0, -1, 0, -1),
    square(10, -10, 1),
  ],
  g09: () => [
    disk(0, 0, 0, 24, 1),
    square(-10, -10, -1),
    disk(0, 5, 0, 1, 1),
    disk(-5, 0, 0, 1, 1),
    disk(0, -5, 0, 1, 1),
    disk(3, -4, 0, 1, 1),
    disk(5, 0, 0, 1, 1),
  ],
  g36: () => [
    square(-10, -10, 1),
    disk(5, 0, 1, 0, -1),
    disk(4, 3, 1, 0, -1),
    disk(0, 5, 1, 0, -1),
    disk(-5, 0, 1, 0, -1),
    disk(-3, -4, 1, 0, -1),
    disk(0, -5, 1, 0, -1),
  ],
  g07: () => [
    disk(0, 0, 0, -24, 1),
    square(10, 10, -1),
    disk(-3, -4, 0, -1, 1),
    disk(0, 5, 0, -1, 1),
    disk(5, 0, 0, -1, 1),
    disk(4, -3, 0, -1, 1),
    disk(0, -5, 0, -1, 1),
  ],
}

// All returned coordinates and bulges in these cases lift exactly. Build
// the witness on the same grid without ever converting it to a Number.
const unit = 1n << 192n
const pow2neg = (n) => unit >> BigInt(n)
const lift = (x) => BigInt(x * Number(unit))
const point = ({ point: [x, y] }) => [lift(x), lift(y)]
const sub = ([x, y], [u, v]) => [x - u, y - v]
const dot = ([x, y], [u, v]) => x * u + y * v
const cross = ([x, y], [u, v]) => x * v - y * u
const norm2 = (p) => dot(p, p)

// The witness is the local origin. Endpoints are checked separately.
// Return true when only the unused continuation of the arc enters the limit.
function checkArc(a, b, k, limit) {
  assert.ok(-unit < k && k < unit)
  const edge = sub(b, a)
  const den = 4n * k * unit
  const f = unit * unit - k * k
  const center = [
    (den * (a[0] + b[0])) / 2n - f * edge[1],
    (den * (a[1] + b[1])) / 2n + f * edge[0],
  ]
  const radius2 = norm2(edge) * (unit * unit + k * k) ** 2n
  const power = norm2(center) - radius2
  assert.ok(power > 0n, 'outside disk, so replacing the arc by its chord preserves winding')

  // The signed denominator already accounts for the sweep direction.
  // Compare |C| > R + limit by checking the sign before squaring.
  const onArc = cross(center, a) >= 0n && cross(center, b) <= 0n
  const step2 = (den * limit) ** 2n
  const excess = power - step2
  const clear = excess > 0n && excess * excess > 4n * radius2 * step2
  assert.ok(!onArc || clear, 'strict clearance at finite radial foot')
  return !clear
}

function certify(contours, witness, step, margin, scale) {
  assert.ok(margin > 0n, 'positive clearance margin on the exact grid')
  const limit = lift(Math.abs(step)) + margin
  const hole = step > 0
  const parts = contours.filter((c) => c.hole === hole)
  assert.equal(contours.length, parts.length + Number(hole))
  if (hole) {
    const frame = contours.find((c) => !c.hole)
    assert.ok(
      frame.closed && frame.vertices.length === 2 && frame.vertices.every((v) => v.bulge === 1),
    )
    const [a, b] = frame.vertices.map(point)
    assert.deepEqual(a, [-b[0], -b[1]])
    const bound = lift(scale)
    assert.ok(norm2(witness) < bound ** 2n && norm2(a) > (bound + limit) ** 2n)
  }

  let extensions = 0
  const windings = []
  for (const { vertices, closed } of parts) {
    assert.ok(closed && vertices.length >= 3)
    const points = vertices.map((v) => sub(point(v), witness))
    let winding = 0
    for (const [i, a] of points.entries()) {
      const b = points[(i + 1) % points.length]
      const k = lift(vertices[i].bulge)
      const side = cross(a, b)
      assert.ok(norm2(a) > limit ** 2n, 'strict endpoint clearance')
      if (k !== 0n) {
        if (checkArc(a, b, k, limit)) extensions++
      } else {
        const edge = sub(b, a)
        if (dot(a, edge) < 0n && dot(b, edge) > 0n) {
          assert.ok(side * side > limit ** 2n * norm2(edge), 'strict wall clearance')
        }
      }
      if (a[1] <= 0n && b[1] > 0n && side > 0n) winding++
      if (b[1] <= 0n && a[1] > 0n && side < 0n) winding--
    }
    if (winding !== 0) windings.push(winding)
  }
  assert.deepEqual(windings, [hole ? -1 : 1], 'inside exactly one shrinking region')
  assert.ok(extensions > 0, 'an infinite circle would incorrectly veto the witness')
}

// Unit-scale offsets, witness and clearance margin followed by an optional
// binary shift. Only the geometry and distances scale, never the tolerance.
const cases = [
  ['g20', -3.875, -0.125, [-6n * unit + pow2neg(55), 0n], pow2neg(56)],
  ['g09', 3.125, 0.875, [99858420003705087n * pow2neg(113), -pow2neg(114)], pow2neg(119)],
  ['g36', -3.125, -0.875, [-3n * pow2neg(113), -263661735718256761n * pow2neg(113)], pow2neg(115)],
  ['g07', 3.125, 0.875 - 2 ** -53, [0n, 0n], pow2neg(54)],
  ['g07', 3.875, 0.125, [-pow2neg(57), 0n], pow2neg(114)],
  ...[15, 16].map((shift) => [
    'g09',
    3.125,
    0.875,
    [21n * pow2neg(61), -189n * pow2neg(122)],
    pow2neg(119),
    shift,
  ]),
]

for (const [group, first, step, witness, margin, shift = 0] of cases) {
  const scale = 2 ** -shift
  const label = shift ? ` scale=2^-${shift}` : ''
  test(`finite witness ${group}${label} first=${first} step=${step}`, async () => {
    const input = sources[group]()
    for (const { vertices } of input) {
      for (const v of vertices) v.point = v.point.map((x) => x * scale)
    }
    const { contours } = await offset(input, first * scale)
    const distance = step * scale
    const scaled = (x) => x >> BigInt(shift)
    certify(contours, witness.map(scaled), distance, scaled(margin), scale)
    const feed = contours.map(({ closed, vertices }) => ({ closed, vertices }))
    await assert.rejects(
      offset(feed, distance),
      (error) => {
        assert.ok(error instanceof KJValidationError)
        assert.equal(error.details?.status, 'refused')
        assert.ok(['validation_failed', 'precision_exhausted'].includes(error.details.code))
        assert.match(
          error.message,
          /^Contour operation refused: (?:Offset result lost a surviving island|World writeback collapsed a boundary edge)$/,
        )
        return true
      },
      'a live region below the writeback tolerance requires explicit refusal',
    )
  })
}
