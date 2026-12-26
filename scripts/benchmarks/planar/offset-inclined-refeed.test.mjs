import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const source = [
  [2, -6],
  [6, -2],
  [3, 1],
  [1, -1],
  [-1, 1],
  [1, 3],
  [-2, 6],
  [-6, 2],
]
const first = Math.SQRT1_2
const tolerance = 1e-9
const unit = 1n << 192n
const lift = (x) => BigInt(x * Number(unit))
const sub = ([x, y], [u, v]) => [x - u, y - v]
const cross = ([x, y], [u, v]) => x * v - y * u
const dot = ([x, y], [u, v]) => x * u + y * v

function input(start, hole) {
  const vertices = source.map((_, j) => {
    const i = (start + (hole ? -j : j) + source.length) % source.length
    return { point: [...source[i], 0], bulge: 0 }
  })
  const contours = [{ closed: true, vertices }]
  if (hole) {
    const frame = [-16, 16].map((x) => ({ point: [x, 0, 0], bulge: 1 }))
    contours.unshift({ closed: true, vertices: frame })
  }
  return contours
}

function near(got, want, limit = 2e-12) {
  assert.ok(Math.abs(got - want) <= limit, `got ${got}, expected ${want} ± ${limit}`)
}

// In (u,v) = (x+y,y-x) all lengths scale by sqrt(2). Use the written
// supports, since rounding first + step can put it on the wrong side.
function supports(rows) {
  const u = rows.map(({ point: [x, y] }) => lift(x) + lift(y))
  assert.equal(u[9], u[0])
  assert.equal(u[4], u[5])
  assert.equal(u[3], 0n)
  assert.equal(u[6], 0n)
  const v = rows.map(({ point: [x, y] }) => lift(y) - lift(x))
  assert.equal(v[4], -2n * unit)
  assert.equal(v[5], 2n * unit)
  assert.equal(v[4] - v[3], u[3] - u[4])
  assert.equal(v[6] - v[5], u[6] - u[5])
  const width = u[4] - u[0]
  assert.ok(width > 0n)
  const power = (step) => width ** 2n - 8n * lift(step) ** 2n
  return { width, power, leg: Number(-u[4]) / Number(unit) }
}

// Locate the two consecutive binary64 steps bracketing the written width.
// These steps stay well inside a single binade for each of the three prefixes.
function adjacent({ width, power }, index) {
  const estimate = Number(width) / Number(unit) / (2 * Math.SQRT2)
  const ulp = 2 ** (Math.floor(Math.log2(estimate)) - 52)
  const lo = [-2, -1, 0, 1]
    .map((i) => estimate + i * ulp)
    .find((d) => power(d) > 0n && power(d + ulp) < 0n)
  assert.ok(lo, 'strictly bracket the actual neck closure')
  return lo + index * ulp
}

function reference(rows, step, { width, power: signAt, leg }) {
  const advance = Math.SQRT2 * step
  const power = signAt(step)
  assert.notEqual(power, 0n)
  const gap = Number(power) / Number(unit ** 2n) / (Number(width) / Number(unit) + 2 * advance)

  // Each incoming corner joins (-leg,2) to (0,2+leg) in (u,|v|).
  // Its center is (z,2-z). Rationalize R-(leg+z) before finding the
  // outer root of the expanded circle on the advancing opposite wall.
  const cuts = [3, 5].map((i) => {
    const k = -lift(rows[i].bulge)
    const z = (leg * Number(unit ** 2n - 2n * unit * k - k * k)) / Number(4n * unit * k)
    const radius = Math.hypot(leg + z, z)
    const overlap = (z * z) / (radius + leg + z) - gap
    if (power > 0n) {
      assert.ok(overlap < 0, 'both supporting circles clear the wall')
      return 0
    }
    const cut = Math.sqrt(overlap * (2 * (radius + advance) - overlap)) - z
    assert.ok(cut > 0 && cut < leg, 'intersection on the finite corner arc')
    return cut
  })
  return { r: leg + advance, gap, cuts }
}

// Exact signed distance numerators on the written boundary. For a minor
// arc in rational quadratic form the numerator is A(1-t)²+Mt(1-t)+Ct².
// If M < 0 its interior minimum stays positive precisely when M² < 4AC.
function checkOpening(rows, gap) {
  const p = rows.map(({ point }) => point.slice(0, 2).map(lift))
  const wall = sub(p[0], p[9])
  const side = p.map((point) => cross(wall, sub(point, p[9])))
  for (const h of side.slice(1, 9)) assert.ok(h > 0n, 'strictly inside the opposite wall')
  for (const i of [4, 5]) {
    const length = Math.sqrt(Number(dot(wall, wall)))
    near(Number(side[i]) / length / Number(unit), gap / Math.SQRT2, 2e-15)
  }
  for (const i of [3, 5]) {
    const b = lift(rows[i].bulge)
    const m =
      (unit ** 2n - b * b) * (side[i] + side[i + 1]) -
      2n * b * unit * dot(wall, sub(p[i + 1], p[i]))
    const ac = (unit ** 2n + b * b) ** 2n * side[i] * side[i + 1]
    assert.ok(m >= 0n || m * m < 4n * ac, 'finite arc strictly clears the wall')
  }
}

// Integrate one lobe in (u,|v|) as a rectangle, a circular cut and
// half the open neck. The inverse transform halves areas.
function lobe(r, gap, cut) {
  const a = 4 - r
  const h = 8 - r
  const sweep = Math.atan2(Math.min(a, r), cut)
  const strip = a * (r - cut) - (r * r * sweep - cut * a) / 2
  const area = (2 * a * (h - 2 - r) + strip + 2 * Math.max(gap, 0)) / 2
  const xy = (u, v, b = 0) => [(u - v) / 2, (u + v) / 2, b]
  const rows = [
    xy(-a, -h),
    xy(a, -h),
    xy(a, -2 - r),
    xy(0, -2 - r, -Math.tan(sweep / 4)),
    xy(-Math.min(a, r), -2 - cut),
  ]
  return { rows, area }
}

function check(out, hole, prefix, step, { r, gap, cuts }) {
  const sign = hole ? -1 : 1
  const parts = out.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, gap > 0 ? 1 : 2, 'channel components')
  assert.equal(out.contours.length, parts.length + Number(hole))
  const [lower, upper] = cuts.map((cut) => lobe(r, gap, cut))
  const top = upper.rows.toReversed().map(([x, y], i) => [y, x, i === 0 ? upper.rows[3][2] : 0])
  const area = lower.area + upper.area
  const frame = hole ? Math.PI * (16 + prefix + step) ** 2 : 0
  if (hole) {
    const shell = out.contours.find((c) => !c.hole)
    assert.ok(shell.closed && shell.vertices.length === 2)
    near(shell.area, frame, 2e-11)
    near(measuredArea(shell.vertices), frame, 2e-11)
  }
  near(out.area, frame + sign * area, 2e-11)

  function match(expected, size) {
    const start = (v) => Math.hypot(...sub(v.point, expected[0])) <= tolerance
    const index = parts.findIndex((c) => c.vertices.some(start))
    assert.ok(index >= 0, 'missing lobe')
    const [ring] = parts.splice(index, 1)
    const v = ring.vertices
    assert.ok(ring.closed)
    assert.equal(v.length, expected.length)
    near(ring.area, sign * size)
    near(measuredArea(v), sign * size)
    const base = v.findIndex(start)
    return expected.map(([x, y, k], j) => {
      const i = (base + sign * j + v.length) % v.length
      const point = v[i].point
      const bulge = hole ? -v.at(i - 1).bulge : v[i].bulge
      const budget = step ? tolerance : prefix === first ? 0 : 2e-15
      near(Math.hypot(...sub(point, [x, y])), 0, budget)
      if (!k) assert.equal(Math.abs(bulge), 0)
      else {
        assert.ok(bulge < 0 && bulge > -1, 'native concave join')
        near(bulge, k, step ? 1e-10 : 2e-15)
        const chord = Math.hypot(...sub(point, v[(i + sign + v.length) % v.length].point))
        near((chord * (1 + bulge ** 2)) / (-4 * bulge), r / Math.SQRT2)
      }
      return { point, bulge }
    })
  }
  if (gap > 0) {
    const rows = match([...lower.rows, ...top], area)
    checkOpening(rows, gap)
    return rows
  }
  const lo = match(lower.rows, lower.area)
  const hi = match(top, upper.area)
  const [dx, dy] = sub(hi[0].point, lo[4].point)
  assert.ok(dy - dx > 4, 'strictly separated tips beyond both shoulders')
  near(dy - dx, 4 + cuts[0] + cuts[1], tolerance)
}

const steps = [
  first - 2 ** -30,
  first - 2 ** -40,
  1.414213562373095 - first,
  first - 2 ** -53,
  first,
  first + 2 ** -53,
  first + 2 ** -40,
  first + 2 ** -30,
]
for (const hole of [false, true]) {
  for (let start = 0; start < source.length; start++) {
    const offset = (contours, d) =>
      computePlanarContours({ operation: 'offset', contours, distance: hole ? d : -d, tolerance })
    async function refeed(prefix, chooseStep) {
      const mid = await offset(input(start, hole), prefix)
      const r = prefix === first ? 1 : prefix * Math.SQRT2
      const rows = check(mid, hole, prefix, 0, { r, gap: 4 - 2 * r, cuts: [0, 0] })
      const incoming = supports(rows)
      const step = chooseStep(incoming)
      const expected = reference(rows, step, incoming)
      const contours = mid.contours.map(({ closed, vertices }) => ({
        closed,
        vertices: [...vertices.slice(start), ...vertices.slice(0, start)],
      }))
      check(await offset(contours, step), hole, prefix, step, expected)
    }
    for (const step of steps) {
      test(`inclined refeed hole=${hole} start=${start} step=${step}`, () =>
        refeed(first, () => step))
    }
    for (const p of [0.125, 0.5, 1]) {
      for (const index of [-1, 0, 1, 2]) {
        test(`inclined refeed hole=${hole} start=${start} p=${p} lastOpen+${index}ulp`, () =>
          refeed(p, (incoming) => adjacent(incoming, index)))
      }
    }
  }
}

// Read each face CCW from its lower left corner. Keep the integer projections
// until the signs of the two necks and both terminal strips are known.
function terminalRows(ring) {
  const v = ring.vertices
  const score = ({ point: [x, y] }) => 5 * y - x
  const start = v.map(score).indexOf(Math.min(...v.map(score)))
  return v.map((_, j) => {
    const i = (start + (ring.hole ? -j : j) + v.length) % v.length
    const [x, y] = v[i].point.map(lift)
    const b = ring.hole ? -v.at(i - 1).bulge : v[i].bulge
    return [2n * x + 3n * y, 2n * y - 3n * x, b]
  })
}

function terminalFaces(rows, h, step) {
  assert.equal(rows.length, 16)
  const u = rows.map((p) => p[0])
  const v = rows.map((p) => p[1])
  const length = (x) => Number(x) / Number(unit) / h
  function gap(axis, i, j) {
    assert.equal(axis[i], axis[i + 1])
    assert.equal(axis[j], axis[(j + 1) % rows.length])
    const w = axis[i] - axis[j]
    const power = w * w - 52n * lift(step) ** 2n
    return Number(power) / Number(unit ** 2n) / 13 / (length(w) + 2 * step)
  }
  const lower = gap(u, 4, 15)
  const upper = gap(u, 10, 15)
  const bottom = gap(v, 2, 0)
  const top = gap(v, 14, 12)
  assert.ok(lower < 0 && upper > 0, 'only the lower neck splits')
  assert.ok(bottom < 0 && top < 0, 'both terminal straight edges disappear')

  // The same circle-line root trims either leg of a written quarter join.
  // Retain the center correction from its actual bulge near tangency.
  function trim(i, clearance) {
    const leg = Math.abs(length(u[i + 1] - u[i]))
    assert.equal(leg, Math.abs(length(v[i + 1] - v[i])))
    near(leg, h / 2)
    const k = -lift(rows[i][2])
    assert.ok(k > 0n && k < unit)
    const z = (leg * Number(unit ** 2n - 2n * unit * k - k * k)) / Number(4n * unit * k)
    const radius = Math.hypot(leg + z, z)
    const overlap = (z * z) / (radius + leg + z) - clearance
    if (clearance > 0) {
      assert.ok(overlap < 0, 'upper join clears the opposite wall')
      return 0
    }
    return Math.sqrt(overlap * (2 * (radius + step) - overlap)) - z
  }
  const a = trim(3, bottom)
  const b = trim(3, lower)
  const c = trim(5, lower)
  const e = trim(11, top)
  trim(9, upper)
  trim(11, upper)
  const x = length(u[9])
  const arc = (s, t = 0) => -Math.tan((Math.PI / 2 - Math.asin(s / h) - Math.asin(t / h)) / 4)
  return [
    [
      [-h, -5 * h],
      [-a, -5 * h, arc(a, b)],
      [-h, -4 * h - b],
    ],
    [
      [-h, -2 * h + c, arc(c)],
      [0, -h],
      [h, -h],
      [h, h],
      [x, h, arc(0)],
      [x - h, 2 * h],
      [x - h, 4 * h, arc(e)],
      [x - e, 5 * h],
      [-h, 5 * h],
    ],
  ]
}

for (const hole of [false, true]) {
  test(`inclined double refeed removes both terminal edges hole=${hole}`, async () => {
    const h = Math.sqrt(13)
    const shift = 2 ** -47
    const vertices = [
      [-2, -6],
      [2, -6],
      [2, -4],
      [0, -4],
      [0, -2],
      [2, -2],
      [2, 2],
      [shift, 2],
      [shift, 4],
      [2, 4],
      [2, 6],
      [-2, 6],
    ].map(([x, y]) => ({ point: [2 * x - 3 * y, 3 * x + 2 * y, 0], bulge: 0 }))
    const contours = [{ closed: true, vertices }]
    if (hole) {
      vertices.reverse()
      contours.unshift({
        closed: true,
        vertices: [-64, 64].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
      })
    }
    const offset = (rings, d) =>
      computePlanarContours({
        operation: 'offset',
        contours: rings,
        distance: hole ? d : -d,
        tolerance,
      })
    const mid = await offset(contours, h / 2)
    assert.equal(mid.contours.length, 1 + Number(hole))
    const step = h / 2 + 2 ** -52
    const expected = terminalFaces(terminalRows(mid.contours.find((r) => r.hole === hole)), h, step)
    const out = await offset(
      mid.contours.map(({ closed, vertices }) => ({ closed, vertices })),
      step,
    )
    const parts = out.contours
      .filter((r) => r.hole === hole)
      .sort((a, b) => a.vertices.length - b.vertices.length)
    assert.equal(parts.length, 2)
    assert.equal(out.contours.length, 2 + Number(hole))
    const frame = hole ? Math.PI * (64 + h / 2 + step) ** 2 : 0
    if (hole) near(out.contours.find((r) => !r.hole).area, frame, 2e-11)
    let total = frame
    for (const [i, ring] of parts.entries()) {
      const rows = terminalRows(ring)
      assert.ok(ring.closed)
      assert.equal(rows.length, expected[i].length, 'no residual end edges')
      const origin = rows.at(-1)
      const wall = sub(rows[0], origin)
      const side = rows.map((p) => cross(wall, sub(p, origin)))
      assert.ok(
        side.slice(1, -1).every((s) => s > 0n),
        'strict wall clearance',
      )
      for (const [j, [x, y, k = 0]] of expected[i].entries()) {
        const [u, v, bulge] = rows[j]
        near(Number(u) / Number(unit) / h, x, tolerance)
        near(Number(v) / Number(unit) / h, y, tolerance)
        if (!k) assert.equal(Math.abs(bulge), 0)
        else {
          near(bulge, k, 1e-10)
          const b = lift(bulge)
          const chord = sub(rows[j + 1], rows[j])
          const m =
            (unit ** 2n - b * b) * (side[j] + side[j + 1]) - 2n * b * unit * dot(wall, chord)
          const ac = (unit ** 2n + b * b) ** 2n * side[j] * side[j + 1]
          assert.ok(m >= 0n || m * m < 4n * ac, 'arc stays inside the wall')
        }
      }
      const area =
        (hole ? -1 : 1) *
        measuredArea(expected[i].map(([x, y, bulge = 0]) => ({ point: [x, y], bulge })))
      near(ring.area, area)
      near(measuredArea(ring.vertices), area)
      total += area
    }
    near(out.area, total, 2e-11)
  })
}

// Both right-hand end edges have length 2*(sqrt(13)-d). Rationalize the
// difference before rounding, then independently measure each written edge.
function checkTerminalEdge(ring, end, [a, b, tx, ty], d) {
  const h = Math.sqrt(13)
  const square = 13n * unit ** 2n
  assert.ok(4n * square > (2n * lift(d) + lift(tolerance)) ** 2n)
  const length = (2 * Number(square - lift(d) ** 2n)) / Number(unit ** 2n) / (h + d)
  const r = length / (2 * h)
  // In the unscaled frame the endpoints are (1+r, 5*end ± r).
  const endpoint = (s) => [
    tx + a - 5 * end * b + (a - s * b) * r,
    ty + b + 5 * end * a + (b + s * a) * r,
  ]
  const sign = ring.hole ? -1 : 1
  const v = ring.vertices
  const i = v.findIndex(({ point }) => Math.hypot(...sub(point, endpoint(-sign))) < 2e-14)
  assert.ok(i >= 0, `missing terminal edge at end ${end}`)
  const p = v[i]
  const q = v[(i + 1) % v.length]
  assert.equal(Math.abs(p.bulge), 0)
  near(Math.hypot(...sub(q.point, endpoint(sign))), 0, 2e-14)
  const delta = sub(q.point.map(lift), p.point.map(lift))
  assert.ok(dot(delta, delta) > lift(tolerance) ** 2n, `short terminal edge at end ${end}`)
  near(Math.hypot(...sub(q.point, p.point)), length, 2e-14)
}

for (const frame of [
  [2, 3, 0, 0, 0],
  [-3, 2, 32, -16, 3],
]) {
  const [a, b, tx, ty, start] = frame
  for (const hole of [false, true]) {
    for (const i of [-1, 0, 1]) {
      const d = 3.6055512749639886 + i * 2 ** -51
      test(`inclined terminal edges axis=${a},${b} hole=${hole} d=${d}`, async () => {
        const shift = 2 ** -18
        const rows = [
          [-2, -6],
          [2, -6],
          [2, -4],
          [-shift, -4],
          [-shift, -2],
          [2, -2],
          [2, 2],
          [shift, 2],
          [shift, 4],
          [2, 4],
          [2, 6],
          [-2, 6],
        ]
        const vertices = rows.map((_, j) => {
          const [x, y] = rows[(start + (hole ? -j : j) + rows.length) % rows.length]
          return { point: [tx + a * x - b * y, ty + b * x + a * y, 0], bulge: 0 }
        })
        const contours = [{ closed: true, vertices }]
        if (hole) {
          contours.unshift({
            closed: true,
            vertices: [-64, 64].map((x) => ({ point: [tx + x, ty, 0], bulge: 1 })),
          })
        }
        const out = await computePlanarContours({
          operation: 'offset',
          contours,
          distance: hole ? d : -d,
          tolerance,
        })
        const parts = out.contours
          .filter((c) => c.hole === hole)
          .sort((p, q) => p.vertices.length - q.vertices.length)
        assert.equal(out.contours.length, 2 + Number(hole))
        assert.deepEqual(
          parts.map((c) => c.vertices.length),
          [5, 11],
        )
        checkTerminalEdge(parts[0], -1, frame, d)
        checkTerminalEdge(parts[1], 1, frame, d)
      })
    }
  }
}
