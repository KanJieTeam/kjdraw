import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const unit = 1n << 160n
const lift = (x) => BigInt(x * Number(unit))
const abs = (x) => (x < 0n ? -x : x)

function source({ w, h, left, right }, hole, turn) {
  const rows = [
    [-w, -h, 0],
    [w, -h, -right],
    [w, h, 0],
    [-w, h, -left],
  ]
  if (turn) rows.push(rows.shift())
  const vertices = rows.map(([x, y, b], i) => ({
    point: turn ? [-y, x, 0] : [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : b,
  }))
  const channel = { closed: true, vertices }
  if (!hole) return [channel]
  vertices.reverse()
  return [
    { closed: true, vertices: [-24, 24].map((x) => ({ point: [x, 0, 0], bulge: 1 })) },
    channel,
  ]
}

function near(x, y, label, bound = 4e-14) {
  assert.ok(Math.abs(x - y) <= bound, `${label} got ${x}, expected ${y}`)
}

function reference({ w, h, left, right }, d) {
  // Evaluate the signed neck width on the original binary64 inputs.
  const power = 2n * (lift(w) - lift(d)) * unit - lift(h) * (lift(left) + lift(right))
  const gap = Number(power) / Number(unit * unit)
  const radius = (k) => (h * (1 + k * k)) / (2 * k) + d
  const l = radius(left)
  const r = radius(right)
  const distance = l + r + gap
  const height = h - d
  // Factored Heron formula for the half-chord of the two expanded disks.
  const z =
    gap < 0
      ? Math.sqrt(-gap * (distance + l + r) * (2 * l + gap) * (2 * r + gap)) / (2 * distance)
      : 0
  const tip = -w + h * left + d + (gap * (2 * r + gap)) / (2 * distance)
  const root = (radius, y) => Math.sqrt((radius - y) * (radius + y))
  const lo = -w + h * left + d - height ** 2 / (l + root(l, height))
  const hi = w - h * right - d + height ** 2 / (r + root(r, height))
  assert.ok(height > z && lo < hi, 'both ends have positive area')
  const integral = (radius, y) => (y * root(radius, y) + radius ** 2 * Math.asin(y / radius)) / 2
  const area =
    (height - z) * distance -
    (integral(l, height) - integral(l, z)) -
    (integral(r, height) - integral(r, z))
  return { gap, z, tip, lo, hi, height, area, l, r }
}

function check(result, ref, hole, turn, d) {
  const { gap, z, tip, lo, hi, height, area, l, r } = ref
  const sign = hole ? -1 : 1
  const parts = result.contours.filter((c) => c.hole === hole)
  assert.equal(result.receipt.backendTolerance, tolerance)
  assert.equal(result.contours.length, parts.length + Number(hole))
  assert.equal(parts.length, gap > 0 ? 1 : 2, `components at signed gap ${gap}`)
  const frame = hole ? Math.PI * (24 + d) ** 2 : 0
  near(result.area, frame + sign * 2 * area, 'filled area', 2e-11)
  const tips = []
  for (const c of parts) {
    const expected = sign * (gap > 0 ? 2 * area : area)
    assert.ok(c.closed && c.area * sign > 0)
    near(c.area, expected, 'ring area', 2e-12)
    near(measuredArea(c.vertices), expected, 'integrated area', 2e-12)
    const rows = c.vertices.map(({ point: [x, y], bulge }) =>
      turn ? [y, -x, bulge] : [x, y, bulge],
    )
    assert.equal(rows.length, gap > 0 ? 4 : 3)
    const arcs = rows.filter((v) => v[2] !== 0)
    assert.equal(arcs.length, 2)
    for (const [i, [x, y, b]] of rows.entries()) {
      const [u, v] = rows[(i + 1) % rows.length]
      if (!b) {
        near(Math.min(x, u), lo, 'left wall hit')
        near(Math.max(x, u), hi, 'right wall hit')
        near(Math.abs(y), height, 'wall')
        assert.equal(y, v)
        continue
      }
      assert.ok(-sign * b > 0, 'native inward arc')
      const radius = (v - y) * sign > 0 ? r : l
      const sweep = Math.asin(height / radius) - Math.asin(z / radius)
      near(b, -sign * Math.tan(sweep / (gap > 0 ? 2 : 4)), 'signed bulge')
      if (gap > 0) {
        assert.equal(x, u)
        assert.equal(y, -v)
      } else {
        // Both tangents must point into the lobe, even at a shared tip.
        const dx = abs(lift(u) - lift(x))
        const dy = abs(lift(v) - lift(y))
        const k = abs(lift(b))
        const f = unit * unit - k * k
        assert.ok(dx * f >= 2n * unit * k * dy && dy * f >= 2n * unit * k * dx, 'arc turns back')
      }
    }
    if (gap > 0) {
      const [[x, y, b], [u, , k]] = arcs
      const width = abs(lift(x) - lift(u)) * unit - abs(lift(y)) * (abs(lift(b)) + abs(lift(k)))
      assert.ok(width > 0n, 'strict opening on written supports')
      near(Number(width) / Number(unit * unit), gap, 'written opening')
    } else {
      const p = rows.find(([, y]) => Math.abs(y) < height / 2)
      assert.ok(p, 'missing intersection')
      near(p[0], tip, 'intersection x')
      tips.push(p)
    }
  }
  if (gap <= 0) {
    const [a, b] = tips.sort((p, q) => p[1] - q[1])
    if (gap === 0) assert.ok(a[0] === b[0] && a[1] === b[1], 'one exact shared point')
    else assert.ok(a[1] < b[1], 'strictly separate tips')
    near(a[1], -z, 'lower tip')
    near(b[1], z, 'upper tip')
  }
}

const k = 1 - 2 ** -20
for (const sample of [
  { w: 5, h: 4, left: k, right: k },
  { w: 5, h: 4, left: 0.5, right: 0.5 },
  { w: 6, h: 5, left: 0.75, right: 1 },
]) {
  const { w, h, left, right } = sample
  const contact = w - (h * (left + right)) / 2
  const ulp = 2 ** (Math.floor(Math.log2(contact)) - 52)
  for (const hole of [false, true])
    for (const turn of [false, true]) {
      for (const step of [-ulp, 0, ulp]) {
        const d = contact + step
        test(`opposed axial arcs ${left}/${right} hole=${hole} turn=${turn} d=${d}`, async () => {
          const ref = reference(sample, d)
          const result = await computePlanarContours({
            operation: 'offset',
            contours: source(sample, hole, turn),
            distance: hole ? d : -d,
            tolerance,
          })
          check(result, ref, hole, turn, d)
        })
      }
    }
}
