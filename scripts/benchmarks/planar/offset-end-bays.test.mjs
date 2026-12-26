import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea, projection } from './identities.mjs'

const tolerance = 1e-9
const unit = 1n << 160n
const lift = (x) => BigInt(x * Number(unit))
const sub = ([x, y], [u, v]) => [x - u, y - v]

function input(a, b, hole) {
  const rows = [
    [-2, -6],
    [2, -6],
  ]
  for (const y of [-3, 3]) rows.push([2, y - 1], [0, y - 1], [0, y + 1], [2, y + 1])
  rows.push([2, 6], [-2, 6])
  const vertices = rows.map(([x, y]) => ({ point: [a * x - b * y, b * x + a * y, 0], bulge: 0 }))
  if (hole) vertices.reverse()
  const contours = [{ closed: true, vertices }]
  if (hole) {
    contours.unshift({
      closed: true,
      vertices: [-64, 64].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
    })
  }
  return contours
}

// The remaining end edge is 2(h-d). Compare d² with the integer h²
// before taking any square root, even for the two floats bracketing sqrt(13).
function excess(square, d) {
  const power = lift(d) ** 2n - BigInt(square) * unit ** 2n
  return Number(power) / Number(unit ** 2n) / (d + Math.sqrt(square))
}

function reference(h, d, delta) {
  // Each outer corner disk meets both walls at distance t from the
  // perpendicular foot. The residual wedge has two straight legs r-t.
  const r = 2 * h - d
  const t = Math.sqrt(4 * h * delta)
  const theta = Math.atan2(r, t)
  const sweep = 2 * theta - Math.PI / 2
  const end = -Math.tan(sweep / 4)
  const join = -Math.tan(theta / 4)
  // Integrate r - sqrt(d²-y²) from t to r for an end, and from t to d
  // for each shoulder of the middle square.
  const wedge = r * (r - t) - (d * d * sweep) / 2
  const middle = 4 * r * r + 2 * r * (d - t) - d * d * theta + t * r
  assert.ok(r - t > tolerance && wedge > tolerance ** 2)
  const tip = 4 * h + t
  const top = 4 * h + r
  const m = 2 * h - t
  return [
    {
      area: wedge,
      rows: [
        [-t, -top, end],
        [-r, -tip],
        [-r, -top],
      ],
    },
    {
      area: middle,
      rows: [
        [-r, -m, join],
        [0, -r],
        [r, -r],
        [r, r],
        [0, r, join],
        [-r, m],
      ],
    },
    {
      area: wedge,
      rows: [
        [-r, tip, end],
        [-t, top],
        [-r, top],
      ],
    },
  ]
}

// For either adjacent wall the signed side of the rational arc has one
// zero endpoint coefficient. Its middle coefficient must be nonnegative
// to avoid crossing the wall just inside a nominally tangent endpoint.
function checkWedge([p, q, corner]) {
  const [x, y] = sub(q.ticks, p.ticks)
  const [u, v] = sub(corner.ticks, p.ticks)
  const det = x * v - y * u
  const k = lift(p.bulge)
  assert.ok(det > 0n && k < 0n && k > -unit)
  for (const [dx, dy] of [sub(corner.ticks, q.ticks), sub(p.ticks, corner.ticks)]) {
    const mid = (unit ** 2n - k * k) * det - 2n * k * unit * (dx * x + dy * y)
    assert.ok(mid >= 0n, 'finite arc crosses an end wall')
  }
}

function near(actual, expected, budget = 1e-10) {
  assert.ok(Math.abs(actual - expected) <= budget, `${actual} vs ${expected}`)
}

function check(out, refs, a, b, h, d, hole) {
  assert.equal(out.contours.length, 3 + Number(hole))
  const faces = out.contours
    .filter((c) => c.hole === hole)
    .map((c) => {
      assert.ok(c.closed)
      const vertices = c.vertices.map(({ point: [x, y], bulge }, i) => ({
        point: [(a * x + b * y) / h, (a * y - b * x) / h, 0],
        ticks: [lift(x), lift(y)],
        bulge: hole ? -c.vertices.at(i - 1).bulge : bulge,
      }))
      if (hole) vertices.reverse()
      return {
        c,
        vertices,
        low: -projection(vertices, 0, 0, -1),
        high: projection(vertices, 0, 0, 1),
      }
    })
    .sort((p, q) => p.low - q.low)
  assert.equal(faces.length, 3)
  assert.ok(faces[0].high < faces[1].low && faces[1].high < faces[2].low)
  let total = hole ? Math.PI * (64 + d) ** 2 : 0
  if (hole) {
    const frame = out.contours.find((c) => !c.hole)
    assert.ok(frame.closed && frame.vertices.length === 2)
    near(frame.area, total)
    near(measuredArea(frame.vertices), total)
  }
  for (const [i, { rows, area }] of refs.entries()) {
    const { c, vertices } = faces[i]
    assert.equal(vertices.length, rows.length)
    const head = vertices.findIndex(({ point }) => Math.hypot(...sub(point, rows[0])) < 1e-10)
    assert.ok(head >= 0, 'missing arc endpoint')
    const cycle = vertices.slice(head).concat(vertices.slice(0, head))
    for (const [j, [x, y, k]] of rows.entries()) {
      near(cycle[j].point[0], x)
      near(cycle[j].point[1], y)
      if (k) near(cycle[j].bulge, k, 1e-11)
      else assert.equal(Math.abs(cycle[j].bulge), 0)
    }
    if (i !== 1) checkWedge(cycle)
    const signed = hole ? -area : area
    near(c.area, signed, 2e-13 * area)
    near(measuredArea(c.vertices), signed, 2e-13 * area)
    total += signed
  }
  near(out.area, total)
}

for (const [a, b] of [
  [1, 0],
  [1, 1],
  [2, 3],
]) {
  const square = a * a + b * b
  const h = Math.sqrt(square)
  const ulp = 2 ** (Math.floor(Math.log2(h)) - 52)
  const first = excess(square, h) < 0 ? h + ulp : h
  const previous = first - (h === 1 ? ulp / 2 : ulp)
  for (const hole of [false, true]) {
    const label = `end bays ${a},${b} ${hole ? 'complement' : 'inset'}`
    const offset = (d) =>
      computePlanarContours({
        operation: 'offset',
        contours: input(a, b, hole),
        distance: hole ? d : -d,
        tolerance,
      })
    for (const d of [first, first + ulp, h + 2 ** -28]) {
      test(`${label} retain both wedges d=${d}`, async () => {
        const delta = excess(square, d)
        assert.ok(delta >= 0, 'end edge exhausted')
        const refs = reference(h, d, delta)
        check(await offset(d), refs, a, b, h, d, hole)
      })
    }
    for (const d of [previous, h - 2 ** -32]) {
      test(`${label} reject positive short end edge d=${d}`, async () => {
        const length = -2 * excess(square, d)
        assert.ok(length > 0 && length < tolerance)
        await assert.rejects(() => offset(d), {
          name: 'KJValidationError',
          message: 'Contour operation refused: World writeback collapsed a boundary edge',
          details: { status: 'refused', code: 'validation_failed' },
        })
      })
    }
  }
}

// Just above the edge-length limit the two end strips and both necks
// have the same positive thickness. All three bays still form one ring.
for (const [a, b] of [
  [1, 0],
  [1, 1],
  [2, 3],
]) {
  const square = a * a + b * b
  const h = Math.sqrt(square)
  const d = h - 0.51 * tolerance
  const gap = -2 * excess(square, d)
  const r = 2 * h - d
  const top = 6 * h - d
  const k = -Math.tan(Math.PI / 8)
  const rows = [
    [-r, -top],
    [r, -top],
  ]
  for (const y of [-3, 3]) {
    const lo = (y - 1) * h
    const hi = (y + 1) * h
    rows.push([r, lo - d], [0, lo - d, k], [-d, lo], [-d, hi, k], [0, hi + d], [r, hi + d])
  }
  rows.push([r, top], [-r, top])
  // Middle square, two end strips, two necks and four rounded shoulders.
  const area = 4 * r * r + 4 * (r + h) * gap + 4 * r * d - Math.PI * d * d
  for (const hole of [false, true]) {
    test(`end bays ${a},${b} ${hole ? 'complement' : 'inset'} retain short end edges`, async () => {
      assert.ok(gap > tolerance && gap < 1.03 * tolerance)
      const out = await computePlanarContours({
        operation: 'offset',
        contours: input(a, b, hole),
        distance: hole ? d : -d,
        tolerance,
      })
      assert.equal(out.contours.length, 1 + Number(hole))
      const c = out.contours.find((ring) => ring.hole === hole)
      assert.ok(c?.closed)
      assert.equal(c.vertices.length, rows.length)
      const v = c.vertices.map(({ point, bulge }, i) => ({
        point,
        x: (a * point[0] + b * point[1]) / h,
        y: (a * point[1] - b * point[0]) / h,
        k: hole ? -c.vertices.at(i - 1).bulge : bulge,
      }))
      if (hole) v.reverse()
      const head = v.findIndex((p) => Math.hypot(p.x + r, p.y + top) < 1e-12)
      assert.ok(head >= 0)
      const cycle = v.slice(head).concat(v.slice(0, head))
      const round = 64 * Number.EPSILON * h
      for (const [i, [x, y, bulge]] of rows.entries()) {
        near(cycle[i].x, x, round)
        near(cycle[i].y, y, round)
        if (bulge) near(cycle[i].k, bulge, round)
        else assert.equal(Math.abs(cycle[i].k), 0)
      }
      for (const i of [1, rows.length - 3]) {
        const p = cycle[i]
        const q = cycle[i + 1]
        const length = Math.hypot(...sub(q.point, p.point))
        assert.ok(length > tolerance && q.y > p.y, 'writable forward end edge')
        near(length, gap, round)
      }
      const signed = hole ? -area : area
      near(c.area, signed, 2e-13 * area)
      near(measuredArea(c.vertices), signed, 2e-13 * area)
      const frame = hole ? Math.PI * (64 + d) ** 2 : 0
      if (hole) near(out.contours.find((ring) => !ring.hole).area, frame)
      near(out.area, frame + signed)
    })
  }
}
