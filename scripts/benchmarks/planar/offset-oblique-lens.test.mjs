import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const frameRadius = 16
const nearOne = 1 - 2 ** -53

function lens(x, y, bulge, center = 0) {
  return {
    closed: true,
    vertices: [-1, 1].map((s) => ({ point: [center + s * x, s * y, 0], bulge })),
  }
}

function adjacent(value, step) {
  const f = new Float64Array([value])
  new BigUint64Array(f.buffer)[0] += BigInt(step)
  return f[0]
}

// The two equal minor arcs bound the intersection of two disks. Each
// disk shrinks by d. Compare (r*k)^2 to d^2 before taking a square root.
// Lift each actual endpoint separately, including the translated second
// lens. All input values here are exact multiples of 2^-53.
function reference({ vertices: [p, q] }, d) {
  const unit = 1n << 53n
  const lift = (x) => BigInt(x * Number(unit))
  const dx = lift(q.point[0]) - lift(p.point[0])
  const dy = lift(q.point[1]) - lift(p.point[1])
  const k = Math.abs(p.bulge)
  const square = dx * dx + dy * dy
  const power = square * lift(k) ** 2n - (2n * unit * lift(d)) ** 2n
  if (power <= 0n) return { power, area: 0 }

  const r = Math.sqrt(Number(square)) / (2 * Number(unit))
  const sag = Number(power) / Number(4n * unit ** 4n) / (r * k + d)
  const a = (r * (1 - k) * (1 + k)) / (2 * k)
  const half = Math.sqrt(sag * (sag + 2 * a))
  // Two sectors less their triangles. Expand (1+z^2)atan(z)-z for
  // thin lenses to avoid cancellation even at the area threshold.
  const z = a === 0 ? Infinity : half / a
  const area =
    z < 1e-3
      ? 4 * half ** 2 * z * (1 / 3 - z ** 2 / 15 + z ** 4 / 35)
      : 2 * ((a + sag) ** 2 * Math.atan2(half, a) - a * half)
  const center = (p.point[0] + q.point[0]) / 2
  const delta = [dx, dy].map((v) => (Number(v) / (2 * Number(unit))) * (half / r))
  return { power, center, delta, half, bulge: sag / half, area }
}

function close(actual, expected, error, label) {
  assert.ok(
    Math.abs(actual - expected) <= error,
    `${label} got ${actual}, expected ${expected} ± ${error}`,
  )
}

function checkLens(ring, expected, hole, xScale) {
  const { vertices } = ring
  assert.ok(ring.closed && ring.hole === hole, 'closed lens of the expected role')
  assert.equal(vertices.length, 2, 'two native supporting arcs')
  const sign = hole ? -1 : 1
  const { center, delta, half, bulge, area } = expected
  const [p, q] = vertices.map((v) => v.point).sort((a, b) => a[1] - b[1])
  const chord = Math.hypot(q[0] - p[0], q[1] - p[1])
  assert.ok(chord > tolerance && sign * ring.area > tolerance ** 2, 'writable lens')
  // Only x is translated in the pair. Keep the unshifted y and the
  // bulges at relative precision even when x is many radii from zero.
  const round = 64 * Number.EPSILON * half
  const xError = round + Number.EPSILON * xScale
  for (const [s, point] of [
    [-1, p],
    [1, q],
  ]) {
    close(point[0], center + s * delta[0], xError, 'diameter x')
    close(point[1], s * delta[1], round, 'diameter y')
  }
  for (const v of vertices) {
    close(sign * v.bulge, bulge, 64 * Number.EPSILON * bulge, 'signed lens bulge')
  }
  // Independent Green integral on the written arcs. At small bulges
  // use the segment area series instead of subtracting theta-sin(theta).
  const measured =
    bulge < 1e-3
      ? vertices.reduce(
          (sum, { bulge: b }) => sum + chord ** 2 * b * (1 / 3 + b ** 2 / 15 - b ** 4 / 105),
          0,
        )
      : measuredArea(vertices)
  close(ring.area, measured, 128 * Number.EPSILON * area, 'native area')
  const error = ((4 * xError) / half) * area
  close(ring.area, sign * area, error, 'analytic lens area')
  return error
}

const refusals = {
  short: ['validation_failed', 'World writeback collapsed a boundary edge'],
  area: ['precision_exhausted', 'Offset cannot preserve a surviving lens at this tolerance'],
}

async function check(inputs, mode, d, spacing, label) {
  const hole = mode === 'hole'
  const refs = inputs.map((ring) => reference(ring, d))
  const alive = refs.filter((r) => r.power > 0n)
  if (label === 'nominal') {
    // The squared norm of binary64 (0.6,0.8) exceeds one. Also, 5*k
    // rounds down for k immediately below one. Check the unshifted lens.
    const { point, bulge } = inputs[0].vertices[0]
    if (point[0] === -0.6 || Math.abs(bulge) === nearOne) {
      assert.ok(refs[0].power > 0n, 'strict residual at rounded extinction')
    } else {
      assert.equal(refs[0].power, 0n, 'exact extinction')
    }
  } else if (label === 'next float') {
    assert.ok(
      refs.every((r) => r.power < 0n),
      'past extinction',
    )
  } else {
    assert.equal(alive.length, inputs.length, 'strictly before extinction')
  }
  const contours = hole ? [lens(frameRadius, 0, 1), ...inputs] : inputs
  const run = () =>
    computePlanarContours({
      operation: 'offset',
      distance: hole ? d : -d,
      tolerance,
      contours,
    })
  const short = alive.some((r) => 2 * r.half <= tolerance)
  const tooSmall = alive.some((r) => r.area <= tolerance ** 2)
  if (label === 'small' || label === 'just writable') {
    assert.ok(!short && !tooSmall, 'all lenses must be writable')
  }
  if (label === 'below area limit') assert.ok(!short && tooSmall, 'only the area is too small')
  if (short || tooSmall) {
    const [code, message] = short ? refusals.short : refusals.area
    await assert.rejects(run, {
      name: 'KJValidationError',
      message: `Contour operation refused: ${message}`,
      details: { status: 'refused', code },
    })
    return
  }

  const out = await run()
  assert.equal(out.contours.length, alive.length + Number(hole), 'regularized ring count')
  const rings = out.contours.filter((c) => c.hole === hole)
  assert.equal(rings.length, alive.length, 'all and only surviving lenses')
  rings.sort((a, b) => a.vertices[0].point[0] - b.vertices[0].point[0])
  let net = 0
  let error = 0
  if (hole) {
    const shell = out.contours.find((c) => !c.hole)
    assert.ok(shell.closed && shell.vertices.every((v) => v.bulge > 0), 'native outer circle')
    net = Math.PI * (frameRadius + d) ** 2
    error = 32 * Number.EPSILON * net
    close(shell.area, net, error, 'outer area')
    close(measuredArea(shell.vertices), net, error, 'integrated outer area')
  }
  for (const [i, ref] of alive.entries()) {
    error += checkLens(rings[i], ref, hole, spacing)
    net += hole ? -ref.area : ref.area
  }
  close(out.area, net, error, 'total signed area')
}

for (const [x, y, r] of [
  [3, 4, 5],
  [0.6, 0.8, 1],
]) {
  for (const k of [1, nearOne, 0.75]) {
    const nominal = r * k
    const thin = k === 0.75
    const writable = thin ? 2 ** (r === 5 ? -41 : -40) : 5 * 2 ** -33
    const distances = [
      ['small', nominal - 2 ** -30],
      ['just writable', nominal - writable],
      ['below area limit', nominal - (thin ? writable / 2 : 9 * 2 ** -34)],
      ['previous float', adjacent(nominal, -1)],
      ['nominal', nominal],
      ['next float', adjacent(nominal, 1)],
    ]
    for (const mode of ['single', 'pair', 'hole']) {
      const spacing = mode === 'pair' ? 4 * r : 0
      const inputs = [lens(x, y, mode === 'hole' ? -k : k)]
      if (spacing) inputs.push(lens(x, y, k, spacing))
      for (const [label, d] of distances) {
        test(`oblique lens ${x},${y} k=${k} ${mode} ${label}`, () =>
          check(inputs, mode, d, spacing, label))
      }
    }
  }
}

// Circular segment with half chord t and sagitta s. For small z, expand
// (1+z²)atan(z)-z before multiplying by the squared distance to the chord.
function capArea(t, s) {
  const a = ((t - s) * (t + s)) / (2 * s)
  const z = t / a
  return z < 1e-3
    ? 2 * t ** 2 * z * (1 / 3 - z ** 2 / 15 + z ** 4 / 35)
    : (a + s) ** 2 * Math.atan2(t, a) - a * t
}

// Intersect the two shrunken support disks of the actual input. Reversing
// a hole exchanges the two outgoing bulges while keeping the chord fixed.
function unequalReference({ vertices: [p, q] }, d, hole) {
  const [k, b] = hole ? [-q.bulge, -p.bulge] : [p.bulge, q.bulge]
  const unit = 1n << 128n
  const lift = (x) => BigInt(x * Number(unit))
  const [dx, dy] = [0, 1].map((i) => lift(q.point[i]) - lift(p.point[i]))
  const square = dx * dx + dy * dy
  const power = square * (lift(k) + lift(b)) ** 2n - (4n * unit * lift(d)) ** 2n
  assert.ok(power > 0n, 'strict survival on both actual supports')
  const length = Math.sqrt(Number(square))
  const h = length / (2 * Number(unit))
  // The overlap R1+R2-L is tiny on step two. Rationalize it using the
  // exact power above, then split it at the radical axis of the disks.
  const overlap = Number(power) / Number(4n * unit ** 4n) / (h * (k + b) + 2 * d)
  const radius = (v) => (h * (1 + v * v)) / (2 * v) - d
  const r = radius(k)
  const other = radius(b)
  const span = r + other - overlap
  const s = (overlap * (other - overlap / 2)) / span
  const u = (overlap * (r - overlap / 2)) / span
  const t = Math.sqrt(s * (2 * r - s))
  const area = capArea(t, s) + capArea(t, u)
  assert.ok(2 * t > tolerance && area > tolerance ** 2, 'survivor above both writeback limits')
  const x = Number(dx) / length
  const y = Number(dy) / length
  const shift = h * k - d - s
  const cx = (p.point[0] + q.point[0]) / 2 + shift * y
  const cy = (p.point[1] + q.point[1]) / 2 - shift * x
  return {
    area,
    half: t,
    points: [
      [cx - t * x, cy - t * y],
      [cx + t * x, cy + t * y],
    ],
    bulges: hole ? [-u / t, -s / t] : [s / t, u / t],
  }
}

function checkUnequal(ring, ref, hole) {
  assert.ok(ring.closed && ring.hole === hole, 'surviving lens has the correct role')
  assert.equal(ring.vertices.length, 2, 'both native arcs survive')
  const sign = hole ? -1 : 1
  const [p, q] = ring.vertices.map((v) => v.point)
  const half = Math.hypot(q[0] - p[0], q[1] - p[1]) / 2
  assert.ok(2 * half > tolerance && sign * ring.area > tolerance ** 2)
  const start = (q[1] - p[1]) * (ref.points[1][1] - ref.points[0][1]) > 0 ? 0 : 1
  let measured = 0
  for (const i of [0, 1]) {
    const { point, bulge } = ring.vertices[(start + i) % 2]
    for (const j of [0, 1]) close(point[j], ref.points[i][j], 2e-14, 'shifted chord endpoint')
    close(bulge, ref.bulges[i], 1e-13 * Math.abs(ref.bulges[i]), 'outgoing bulge')
    measured += capArea(half, half * Math.abs(bulge))
  }
  close(sign * ring.area, measured, 1e-13 * ref.area, 'written two-arc area')
  close(sign * ring.area, ref.area, (1e-13 + 8e-14 / ref.half) * ref.area, 'support disk area')
}

for (const [depth, name] of ['island', 'hole', 'nested island', 'nested hole'].entries()) {
  test(`oblique unequal lens refeed ${name}`, async () => {
    const hole = depth % 2 === 1
    const sign = hole ? -1 : 1
    const target = lens(3, 4, sign)
    target.vertices[hole ? 0 : 1].bulge = sign * 0.0001
    let contours = Array.from({ length: depth }, (_, i) =>
      lens(frameRadius * (depth - i), 0, (-1) ** i),
    )
    contours.push(target)
    let total = 0
    for (const [step, d] of [0.125, 2.3752499990686773, 2 ** -31].entries()) {
      const input = contours.at(-1)
      if (step === 2) {
        const magnitudes = input.vertices.map((v) => Math.abs(v.bulge))
        assert.ok(
          Math.min(...magnitudes) < 1e-8 && Math.max(...magnitudes) > 1e-8,
          'one shallow arc on refeed',
        )
      }
      const ref = unequalReference(input, d, hole)
      const out = await computePlanarContours({
        operation: 'offset',
        distance: -sign * d,
        tolerance,
        contours,
      })
      total += d
      assert.equal(out.contours.length, depth + 1, 'all nested rings survive')
      const rings = [...out.contours].sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
      checkUnequal(rings.at(-1), ref, hole)
      let net = sign * ref.area
      for (let i = 0; i < depth; i++) {
        const frameHole = i % 2 === 1
        const direction = frameHole ? -1 : 1
        const radius = frameRadius * (depth - i) - direction * sign * total
        const area = direction * Math.PI * radius ** 2
        const ring = rings[i]
        assert.ok(ring.closed && ring.hole === frameHole, 'alternating frame roles')
        close(ring.area, area, 1e-13 * Math.abs(area), 'frame area')
        close(measuredArea(ring.vertices), area, 1e-13 * Math.abs(area), 'native frame area')
        net += area
      }
      close(out.area, net, (depth ? 1e-13 : 2e-9) * Math.abs(net), 'refeed net area')
      contours = rings.map(({ closed, vertices }) => ({ closed, vertices }))
    }
  })
}
