import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const delta = 2 ** -24
const sides = [-1, 1]
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

function source(sign, rotate, start) {
  function ring(rows, first) {
    const vertices = rows.map(([x, y, bulge = 0]) => ({
      point: rotate ? [-y, x, 0] : [x, y, 0],
      bulge,
    }))
    return { closed: true, vertices: vertices.slice(first).concat(vertices.slice(0, first)) }
  }
  const disk = (x, r, b, first) =>
    ring(
      sides.map((s) => [x + s * r, 0, b]),
      first,
    )
  const box = [
    [-8, -5],
    [8, -5],
    [8, 5],
    [-8, 5],
  ]
  if (sign > 0) box.reverse()
  // Cycle all four rectangle starts and both independent diameter starts.
  const contours = [
    ring(box, start),
    disk(-3, 1, sign, start % 2),
    disk(3, 1, sign, Math.floor(start / 2)),
  ]
  if (sign > 0) contours.unshift(disk(0, 16, 1, start % 2))
  return start % 2 ? contours.reverse() : contours
}

function near(actual, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(actual - expected) <= limit, `${label} got ${actual}, expected ${expected}`)
}

function checkArea(ring, expected) {
  assert.ok(ring.closed, 'closed boundary')
  assert.equal(ring.hole, expected < 0, 'ring role')
  near(ring.area, expected, 'reported ring area')
  near(measuredArea(ring.vertices), expected, 'integrated ring area')
}

const unit = 1n << 128n
const lift = (v) => BigInt(v * Number(unit))
const abs = (v) => (v < 0n ? -v : v)
const squared = (x, y) => x * x + y * y

// Use doubled centers and squared diameters. Rounding the center or the
// radius separately can erase a positive gap at the predecessor of 2.
function intact(rings, sign, d) {
  assert.equal(rings.length, 3, 'rectangle and two full disks')
  const box = rings.find((c) => c.rows.every(([, , b]) => b === 0))
  assert.equal(box?.rows.length, 4, 'four straight sides')
  const boxArea = 4 * (8 - d) * (5 - d)
  const diskArea = Math.PI * (1 + d) ** 2
  checkArea(box, -sign * boxArea)
  const corners = box.rows.map(([x, y]) => [lift(x), lift(y)])
  const w = lift(8) - lift(d)
  const h = lift(5) - lift(d)
  const diameter = 2n * (unit + lift(d))
  // Four ULPs at 3 (twice that spacing at 6). Exact contact must refeed
  // without moving any of the seven tangent sites.
  const slack = d === 2 ? 0n : lift(4 * 2 ** -51)
  for (const [x, y] of corners) {
    assert.ok(abs(abs(x) - w) <= 2n * slack && abs(abs(y) - h) <= slack, 'inset corner')
  }
  const disks = rings
    .filter((c) => c !== box)
    .map((c) => {
      checkArea(c, sign * diskArea)
      assert.deepEqual(
        c.rows.map((p) => p[2]),
        [sign, sign],
        'two native semicircles',
      )
      const [[a, b], [u, v]] = c.rows.map(([x, y]) => [lift(x), lift(y)])
      const x = a + u
      const y = b + v
      const diameter2 = squared(a - u, b - v)
      assert.ok(abs(abs(x) - lift(6)) <= 2n * slack && abs(y) <= 2n * slack, 'disk center')
      assert.ok(
        diameter2 >= (diameter - 2n * slack) ** 2n && diameter2 <= (diameter + 2n * slack) ** 2n,
        'disk size',
      )
      let touches = 0
      for (const [i, [px, py]] of corners.entries()) {
        const [qx, qy] = corners[(i + 1) % 4]
        const dx = qx - px
        const dy = qy - py
        const cross = BigInt(-sign) * (dx * (y - 2n * py) - dy * (x - 2n * px))
        const power = cross * cross - squared(dx, dy) * diameter2
        assert.ok(cross > 0n && power >= 0n, 'written disk crosses rectangle')
        if (power === 0n) touches++
      }
      assert.equal(touches, d === 2 ? 3 : 0, 'wall contacts per disk')
      return { x, y, diameter2 }
    })
  const [a, b] = disks
  // Compare the center distance with the sum of the two actual radii.
  const t = squared(a.x - b.x, a.y - b.y) - a.diameter2 - b.diameter2
  const power = t * t - 4n * a.diameter2 * b.diameter2
  assert.ok(t > 0n && (d === 2 ? power === 0n : power > 0n), 'disk tangency or strict gap')
  return boxArea - 2 * diskArea
}

// With t=d-2, r=3+t, h=3-t. The wall and bisector half chords are
// sqrt(r²-h²) and sqrt(r²-9). Factor before rounding the shifted supports.
function reference(d) {
  const t = d - 2
  const r = 3 + t
  const h = 3 - t
  const a = Math.sqrt(12 * t)
  const b = Math.sqrt(t * (6 + t))
  const phi = Math.atan2(a, h)
  const corner = Math.PI / 2 - 2 * phi
  const middle = Math.PI / 2 - phi - Math.atan2(b, 3)
  const segment = (angle) => (r * r * (angle - Math.sin(angle))) / 2
  // Subtract one or two disk segments from the triangles of chord endpoints.
  const cornerArea = (h - a) ** 2 / 2 - segment(corner)
  const middleArea = (3 - a) * (h - b) - 2 * segment(middle)
  assert.ok(a > 0 && b > 0 && cornerArea > 0 && middleArea > 0)
  return { h, a, b, corner, middle, cornerArea, middleArea }
}

// Both tangent components keep their signs along each exposed minor arc.
// Therefore the vertex extrema below bound the complete written regions.
function checkMonotone([x, y, bulge], [u, v]) {
  const k = abs(lift(bulge))
  const dx = abs(lift(u) - lift(x))
  const dy = abs(lift(v) - lift(y))
  const p = unit ** 2n - k ** 2n
  const q = 2n * unit * k
  assert.ok(p * dx > q * dy && p * dy > q * dx, 'arc turns past a tip')
}

function separated(rings, sign, d) {
  assert.equal(rings.length, 6, 'four corners and two middle regions')
  const { h, a, b, corner, middle, cornerArea, middleArea } = reference(d)
  const cells = new Map()
  for (const ring of rings) {
    const { rows } = ring
    assert.equal(rows.length, 3, 'three finite supports per region')
    const xs = rows.map(([x]) => x)
    const ys = rows.map(([, y]) => y)
    const left = Math.min(...xs)
    const right = Math.max(...xs)
    const bottom = Math.min(...ys)
    const top = Math.max(...ys)
    const col = left > 3 ? 1 : right < -3 ? -1 : 0
    const row = bottom > 0 ? 1 : -1
    cells.set(`${col},${row}`, { left, right, bottom, top })
    checkArea(ring, -sign * (col ? cornerArea : middleArea))

    // The first site is the square corner or the circle-circle intersection.
    const sites = col
      ? [
          [col * (3 + h), row * h],
          [col * (3 + a), row * h],
          [col * (3 + h), row * a],
        ]
      : [
          [0, row * b],
          [a - 3, row * h],
          [3 - a, row * h],
        ]
    const indices = rows.map(([x, y]) =>
      sites.findIndex(([u, v]) => Math.hypot(x - u, y - v) <= 2e-13),
    )
    assert.deepEqual([...indices].sort(), [0, 1, 2], 'all three analytic endpoints')
    for (const [i, p] of rows.entries()) {
      const j = (i + 1) % 3
      const atFirst = indices[i] === 0 || indices[j] === 0
      if (col ? !atFirst : atFirst) {
        near(p[2], sign * Math.tan((col ? corner : middle) / 4), 'native arc bulge', 2e-14)
        checkMonotone(p, rows[j])
      } else assert.equal(Math.abs(p[2]), 0, 'straight wall')
    }
  }
  assert.equal(cells.size, 6, 'one region at each site')
  function gap(actual, expected) {
    assert.ok(actual > 0, 'strictly separated regions')
    near(actual, expected, 'tip separation', 4e-13)
  }
  for (const row of sides) {
    const [left, mid, right] = [-1, 0, 1].map((col) => cells.get(`${col},${row}`))
    gap(mid.left - left.right, 2 * a)
    gap(right.left - mid.right, 2 * a)
  }
  for (const col of [-1, 0, 1]) {
    gap(cells.get(`${col},1`).bottom - cells.get(`${col},-1`).top, 2 * (col ? a : b))
  }
  return 4 * cornerArea + 2 * middleArea
}

function check(out, sign, rotate, d) {
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  const rings = out.contours.map((c) => ({
    ...c,
    rows: c.vertices.map(({ point: [x, y], bulge }) => (rotate ? [y, -x, bulge] : [x, y, bulge])),
  }))
  let frame = 0
  if (sign > 0) {
    const index = rings.findIndex((c) => c.area > 100)
    assert.ok(index >= 0, 'missing outer circle')
    const [shell] = rings.splice(index, 1)
    frame = Math.PI * (16 + d) ** 2
    checkArea(shell, frame)
    assert.equal(shell.rows.length, 2, 'outer circle')
    const [[x0, y0], [x1, y1]] = shell.rows
    near(Math.hypot(x0 + x1, y0 + y1), 0, 'outer circle centered at origin')
    for (const [x, y, b] of shell.rows) {
      near(Math.hypot(x, y), 16 + d, 'outer radius')
      near(b, 1, 'outer semicircle', 2e-14)
    }
  }
  const area = d <= 2 ? intact(rings, sign, d) : separated(rings, sign, d)
  near(out.area, frame - sign * area, 'filled area', 1e-11)
}

for (const sign of sides) {
  for (const rotate of [false, true]) {
    for (let start = 0; start < 4; start++) {
      const label = `axial row ${sign < 0 ? 'inset' : 'complement'} rotate=${rotate} start=${start}`
      for (const d of [2 - delta, 2 - 2 ** -52, 2, 2 + 2 ** -51, 2 + delta]) {
        test(`${label} direct ${d}`, async () => {
          const out = await offset(source(sign, rotate, start), sign * d)
          check(out, sign, rotate, d)
        })
      }
      for (const step of [delta, 0.25]) {
        test(`${label} contact then ${step}`, async () => {
          const contact = await offset(source(sign, rotate, start), sign * 2)
          check(contact, sign, rotate, 2)
          const feed = contact.contours.map(({ closed, vertices }) => ({ closed, vertices }))
          const out = await offset(feed, sign * step)
          check(out, sign, rotate, 2 + step)
        })
      }
    }
  }
}
