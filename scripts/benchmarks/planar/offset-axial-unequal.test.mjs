import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const ring = (points) => ({
  closed: true,
  vertices: points.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
})
const disk = (x, r, sign) =>
  ring([
    [x - r, 0, sign],
    [x + r, 0, sign],
  ])

function source(sign) {
  const box = [
    [-8, -5],
    [8, -5],
    [8, 5],
    [-8, 5],
  ]
  const circles = [disk(-3, 1, sign), disk(2.5, 0.5, sign)]
  return sign < 0 ? [ring(box), ...circles] : [disk(0, 16, 1), ring(box.reverse()), ...circles]
}

function near(actual, expected, label, eps = 2e-13) {
  assert.ok(Math.abs(actual - expected) <= eps, `${label} got ${actual}, expected ${expected}`)
}

function checkArea(c, area) {
  assert.ok(c.closed, 'closed boundary')
  assert.equal(c.hole, area < 0, 'ring role')
  near(c.area, area, 'reported area', 2e-12)
  near(measuredArea(c.vertices), area, 'integrated area', 2e-12)
}

// Compare doubled centers and squared diameters without rounding a sub-ULP
// gap to zero. The first step and the exact contact must refeed exactly.
const lift = (x) => BigInt(x * 2 ** 128)
const norm2 = (x, y) => x * x + y * y

function intact([box, large, small], d, sign) {
  const w = 8 - d
  const h = 5 - d
  const slack = d === 1 || d === 2 ? 0 : 2 ** -49
  checkArea(box, -sign * 4 * w * h)
  assert.equal(box.vertices.length, 4)
  const bounds = [w, h].map((size, axis) => {
    const ends = [...new Set(box.vertices.map((v) => v.point[axis]))].sort((a, b) => a - b)
    assert.equal(ends.length, 2, 'axis-aligned walls')
    near(ends[0], -size, 'low wall', slack)
    near(ends[1], size, 'high wall', slack)
    return ends.map(lift)
  })
  assert.ok(
    box.vertices.every((v) => v.bulge === 0),
    'straight rectangle',
  )
  const [[left, right], [bottom, top]] = bounds
  function circle(c, x, r) {
    checkArea(c, sign * Math.PI * r ** 2)
    assert.deepEqual(
      c.vertices.map((v) => v.bulge),
      [sign, sign],
      'native semicircles',
    )
    const [[a, b], [u, v]] = c.vertices.map(({ point: [px, py] }) => [lift(px), lift(py)])
    const cx = a + u
    const cy = b + v
    const size = norm2(a - u, b - v)
    const error = lift(2 * slack)
    assert.ok(norm2(cx - lift(2 * x), cy) <= error ** 2n, 'circle center')
    assert.ok(
      size >= (lift(2 * r) - error) ** 2n && size <= (lift(2 * r) + error) ** 2n,
      'diameter',
    )
    const distances = [cx - 2n * left, 2n * right - cx, cy - 2n * bottom, 2n * top - cy]
    for (const [i, distance] of distances.entries()) {
      const tangent = d === 2 && x === -3 && i !== 1
      assert.ok(
        distance > 0n && (tangent ? distance ** 2n === size : distance ** 2n > size),
        `circle x=${x} wall ${i} contact or strict gap`,
      )
    }
    return { cx, cy, size }
  }
  const a = circle(large, -3, 1 + d)
  const b = circle(small, 2.5, 0.5 + d)
  const z = norm2(a.cx - b.cx, a.cy - b.cy) - a.size - b.size
  const power = z ** 2n - 4n * a.size * b.size
  assert.ok(z > 0n && (d === 2 ? power === 0n : power > 0n), 'circle contact or strict gap')
  return 4 * w * h - Math.PI * ((1 + d) ** 2 + (0.5 + d) ** 2)
}

// Match the analytic junctions in CCW order. A circle may be split at
// additional native arc seams, including on the long exposed right arc.
function region(c, area, sites) {
  checkArea(c, area)
  const rows = c.vertices.map(({ point: [x, y], bulge }, i) => [
    x,
    y,
    c.hole ? -c.vertices.at(i - 1).bulge : bulge,
  ])
  if (c.hole) rows.reverse()
  const at = sites.map(([x, y, angle], j) => {
    const i = rows.findIndex(([u, v]) => Math.hypot(u - x, v - y) < 2e-14)
    assert.ok(i >= 0, `missing junction (${x}, ${y})`)
    // At the two arc-to-arc junctions x can be smaller than one ULP at 1.
    if (angle && sites.at(j - 1)[2]) near(rows[i][0], x, 'unequal circle chord x', x * 1e-12)
    return i
  })
  let visited = 0
  for (const [i, start] of at.entries()) {
    const [, , angle = 0, center] = sites[i]
    const count = (at[(i + 1) % at.length] - start + rows.length) % rows.length
    visited += count
    if (!angle) {
      assert.equal(count, 1, 'single wall span')
      assert.equal(Math.abs(rows[start][2]), 0)
      continue
    }
    let sweep = 0
    for (let j = start; j < start + count; j++) {
      const [x, y, k] = rows[j % rows.length]
      const [u, v] = rows[(j + 1) % rows.length]
      assert.ok(k < 0, 'native clockwise disk boundary')
      const f = (1 - k * k) / (4 * k)
      near((x + u) / 2 - f * (v - y), center, 'support center x')
      near((y + v) / 2 + f * (u - x), 0, 'support center y')
      sweep -= 4 * Math.atan(k)
    }
    near(sweep, angle, 'exposed sweep')
  }
  assert.equal(visited, rows.length, 'one complete boundary walk')
}

function split([body, ...corners], t, sign) {
  const w = 6 - t
  const h = 3 - t
  const r = 3 + t
  const s = 2.5 + t
  // The three near walls are all h from (-3,0). Subtracting the two
  // circle equations gives 11x=t. Factor before rounding either radius.
  const a = Math.sqrt(12 * t)
  const x = t / 11
  const b = Math.sqrt((60 / 11 + (120 / 121) * t) * t)
  const wall = Math.atan2(a, h)
  const large = Math.atan2(b, 3 + x)
  const small = Math.atan2(b, 2.5 - x)
  const quarter = Math.PI / 2 - 2 * wall
  const shoulder = Math.PI / 2 - wall - large
  const segment = (radius, angle) => (radius ** 2 * (angle - Math.sin(angle))) / 2
  // Add back the three disjoint wall caps and the doubly removed lens.
  const total =
    4 * w * h -
    Math.PI * (r * r + s * s) +
    3 * segment(r, 2 * wall) +
    segment(r, 2 * large) +
    segment(s, 2 * small)
  const corner = (h - a) ** 2 / 2 - segment(r, quarter)
  const byHeight = (c) => c.vertices[0].point[1]
  corners.sort((p, q) => byHeight(p) - byHeight(q))
  region(corners[0], -sign * corner, [
    [-w, -h],
    [-3 - a, -h, quarter, -3],
    [-w, -a],
  ])
  region(corners[1], -sign * corner, [
    [-w, h],
    [-w, a, quarter, -3],
    [-3 - a, h],
  ])
  region(body, -sign * (total - 2 * corner), [
    [w, -h],
    [w, h],
    [-3 + a, h, shoulder, -3],
    [x, b, 2 * (Math.PI - small), 2.5],
    [x, -b, shoulder, -3],
    [-3 + a, -h],
  ])
  return total
}

function check(out, d, sign) {
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  const rings = [...out.contours].sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
  const frame = sign > 0 ? Math.PI * (16 + d) ** 2 : 0
  assert.equal(rings.length, sign > 0 ? 4 : 3, 'unexpected island or missing region')
  if (sign > 0) {
    const shell = rings.shift()
    checkArea(shell, frame)
    assert.equal(shell.vertices.length, 2, 'outer circle')
    const [{ point: a }, { point: b }] = shell.vertices
    near(Math.hypot(a[0] + b[0], a[1] + b[1]), 0, 'outer center')
    near(Math.hypot(a[0], a[1]), 16 + d, 'outer radius')
    for (const v of shell.vertices) near(v.bulge, 1, 'outer semicircle', 2e-14)
  }
  const area = d <= 2 ? intact(rings, d, sign) : split(rings, d - 2, sign)
  near(out.area, frame - sign * area, 'filled area', 1e-11)
}

for (const sign of [-1, 1]) {
  for (const chain of [false, true]) {
    const label = `${sign < 0 ? 'inset' : 'complement'} ${chain ? 'refeed' : 'direct'}`
    for (const d of [2 - 2 ** -24, 2 - 2 ** -52, 2, 2 + 2 ** -51, 2 + 2 ** -24]) {
      test(`axial unequal ${label} d=${d}`, async () => {
        const offset = (contours, step) =>
          computePlanarContours({ operation: 'offset', contours, distance: sign * step, tolerance })
        let contours = source(sign)
        if (chain) {
          const first = await offset(contours, 1)
          check(first, 1, sign)
          contours = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
        }
        check(await offset(contours, chain ? d - 1 : d), d, sign)
      })
    }
  }
}
