import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea, projection } from './identities.mjs'

const h = Math.sqrt(13)
const stations = [-3, 3]
const unit = 1n << 208n
const lift = (x) => BigInt(x * Number(unit))
const sub = ([x, y], [u, v]) => [x - u, y - v]
const cross = ([x, y], [u, v]) => x * v - y * u
const point = (x, y, bulge = 0) => ({ point: [x, y, 0], bulge })

function input(xs, [a, b, tx, ty, start], role) {
  const rows = [
    [-2, -7],
    [2, -7],
  ]
  for (const [i, y] of stations.entries()) {
    rows.push([2, y - 1], [xs[i], y - 1], [xs[i], y + 1], [2, y + 1])
  }
  rows.push([2, 7], [-2, 7])
  const vertices = rows.map((_, j) => {
    const [x, y] = rows[(start + (role === 'ccw' ? j : -j) + rows.length) % rows.length]
    return point(tx + a * x - b * y, ty + b * x + a * y)
  })
  const contours = [{ closed: true, vertices }]
  if (role === 'hole') {
    contours.unshift({ closed: true, vertices: [point(tx - 64, ty, 1), point(tx + 64, ty, 1)] })
  }
  return contours
}

// The integer frame scales both axes by sqrt(13). The notch shifts are
// exact even after translation. Compare squared widths before rounding h.
function reference(xs, d, signs) {
  const right = 2 * h - d
  const top = 7 * h - d
  const faces = []
  let face = [point(-right, -top), point(right, -top)]
  for (const [i, y] of stations.entries()) {
    const x = xs[i] * h
    const power = 13n * lift(2 + xs[i]) ** 2n - 4n * lift(d) ** 2n
    const open = power > 0n
    assert.ok(signs[i] === '+' ? open : power < 0n, `neck at ${y}`)
    const width = (2 + xs[i]) * h
    const gap = Number(power) / Number(unit ** 2n) / (width + 2 * d)
    // Intersect the radius-d corner arc with the opposite inset wall.
    const cut = open ? 0 : Math.sqrt(-width * gap)
    const k = -Math.tan(Math.atan2(open ? d : width - d, cut) / 4)
    const lo = (y - 1) * h
    const hi = (y + 1) * h
    face.push(point(right, lo - d), point(x, lo - d, k))
    if (open) face.push(point(x - d, lo), point(x - d, hi, k))
    else {
      face.push(point(-right, lo - cut))
      faces.push(face)
      face = [point(-right, hi + cut, k)]
    }
    face.push(point(x, hi + d), point(right, hi + d))
  }
  face.push(point(right, top), point(-right, top))
  return [...faces, face]
}

// In CCW order the last edge is the actual written wall. For a minor
// arc the signed side has a positive denominator and numerator
// D*A*(1-t)^2 + M*t*(1-t) + D*B*t^2 where D = unit^2 + k^2.
// Strict positivity for 0 < t < 1 excludes even an interior tangency.
function checkWall(v) {
  const origin = v.at(-1).ticks
  const wall = sub(v[0].ticks, origin)
  const side = (p) => cross(wall, sub(p, origin))
  for (const [i, { ticks: p, bulge }] of v.entries()) {
    const a = side(p)
    if (i > 0 && i < v.length - 1) assert.ok(a > 0n, 'strict neck clearance')
    if (!bulge) continue
    const q = v[(i + 1) % v.length].ticks
    const b = side(q)
    const [dx, dy] = sub(q, p)
    const k = lift(bulge)
    const m = (unit ** 2n - k * k) * (a + b) - 2n * k * unit * (wall[0] * dx + wall[1] * dy)
    assert.ok(m >= 0n || m * m < 4n * (unit ** 2n + k * k) ** 2n * a * b, 'arc hits wall')
  }
}

function near(actual, expected, error = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= error, `${actual} vs ${expected}`)
}

function check(out, refs, [a, b, tx, ty], d, hole) {
  const parts = out.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, refs.length)
  assert.equal(out.contours.length, refs.length + Number(hole))
  let total = hole ? Math.PI * (64 + d) ** 2 : 0
  if (hole) near(out.contours.find((c) => !c.hole).area, total, 2e-11)
  for (const c of parts) {
    assert.ok(c.closed)
    const vertices = c.vertices.map(({ point: [x, y], bulge }, i) => {
      const u = x - tx
      const v = y - ty
      const k = hole ? -c.vertices.at(i - 1).bulge : bulge
      return { ...point((a * u + b * v) / h, (a * v - b * u) / h, k), ticks: [lift(x), lift(y)] }
    })
    if (hole) vertices.reverse()
    // Include arc interiors in both bounds of every disconnected component.
    const low = -projection(vertices, 0, 0, -1)
    const index = refs.findIndex((r) => Math.abs(r[0].point[1] - low) < 2e-12)
    assert.ok(index >= 0, 'lower cut')
    const [ref] = refs.splice(index, 1)
    near(projection(vertices, 0, 0, 1), ref.at(-1).point[1])
    assert.equal(vertices.length, ref.length)
    const first = vertices.findIndex(
      ({ point: [x, y] }) => Math.hypot(x - ref[0].point[0], y - low) < 2e-12,
    )
    assert.ok(first >= 0, 'wall endpoint')
    const v = vertices.slice(first).concat(vertices.slice(0, first))
    for (const [i, { point: target, bulge }] of ref.entries()) {
      near(v[i].point[0], target[0])
      near(v[i].point[1], target[1])
      if (bulge) near(v[i].bulge, bulge)
      else assert.equal(Math.abs(v[i].bulge), 0)
    }
    checkWall(v)
    const area = (hole ? -1 : 1) * measuredArea(ref)
    near(c.area, area)
    near(measuredArea(c.vertices), area)
    total += area
  }
  near(out.area, total, 2e-11)
}

const shift = 2 ** -47
const next = h + 2 ** -51
for (const frame of [
  [2, 3, 0, 0, 0],
  [-3, 2, 32, -16, 3],
]) {
  for (const role of ['ccw', 'cw', 'hole']) {
    for (const [signs, d, xs] of [
      ['++', h, [0, 0]],
      ['--', next, [0, 0]],
      ['+-', h, [0, -shift]],
      ['-+', next, [0, shift]],
    ]) {
      test(`inclined double ${frame.slice(0, 2)} ${role} ${signs}`, async () => {
        const hole = role === 'hole'
        const refs = reference(xs, d, signs)
        const out = await computePlanarContours({
          operation: 'offset',
          contours: input(xs, frame, role),
          distance: hole ? d : -d,
          tolerance: 1e-9,
        })
        check(out, refs, frame, d, hole)
      })
    }
  }
}
