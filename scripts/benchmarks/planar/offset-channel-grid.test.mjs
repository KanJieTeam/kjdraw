import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const eps = 1e-9
const unit = 1n << 256n
const lift = (x) => BigInt(x * Number(unit))
const point = ([x, y]) => [lift(x), lift(y)]
const sub = ([x, y], [u, v]) => [x - u, y - v]
const dot = ([x, y], [u, v]) => x * u + y * v
const cross = ([x, y], [u, v]) => x * v - y * u
const norm2 = (v) => dot(v, v)

function source(k, hole) {
  // Keep the dip relative to zero. Translating it by four in binary64
  // before calling the SDK would erase the feature under test.
  const rows = [
    [-4.5, -8, 0],
    [0, -8, -0.5],
    [0, 0, 0],
    [-3, -(2 ** -k), 0],
    [-4.5, 0, 0],
  ]
  const vertices = rows.map(([x, y, bulge], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : bulge,
  }))
  if (hole) vertices.reverse()
  const contours = [{ closed: true, vertices }]
  if (hole) {
    contours.unshift({
      closed: true,
      vertices: [-8, 8].map((x) => ({ point: [x, -4, 0], bulge: 1 })),
    })
  }
  return { contours, roof: rows.slice(2).map(point) }
}

// The original circle has center (3,-4) and radius 5. Its leftmost point
// and the opposite wall move toward one another by d each. The tiny roof
// dip is more than two units away from this contact at all three steps.
function reference(d) {
  const gap = lift(2.5) - 2n * lift(d)
  const open = gap > 0n
  const radius = 5 + d
  const height = 4 - d
  // (5+d)^2 - (7.5-d)^2 = -12.5*gap. Factor before rounding either term.
  const cut = gap < 0n ? Math.sqrt((-12.5 * Number(gap)) / Number(unit)) : 0
  const sweep = Math.asin(height / radius) - Math.asin(cut / radius)
  const bulge = Math.tan(((open ? 2 : 1) * sweep) / 4)
  const integral = (y) =>
    (7.5 - d) * y - (y * Math.sqrt(radius ** 2 - y ** 2) + radius ** 2 * Math.asin(y / radius)) / 2
  const area = (open ? 2 : 1) * (integral(height) - integral(cut))
  const wall = -4.5 + d
  const end = 3 - Math.sqrt(radius ** 2 - height ** 2)
  const top = [end, -d]
  const bottom = [end, -8 + d]
  const left = [wall, -d]
  const base = [wall, -8 + d]
  const rings = open
    ? [[bottom, top, null, left, base]]
    : [
        [[wall, -4 + cut], top, null, left],
        [bottom, [wall, -4 - cut], base],
      ]
  return { gap, bulge, area, rings }
}

function read(part) {
  const { closed, vertices, hole, area } = part
  assert.ok(closed && (hole ? area < 0 : area > 0), 'closed and oriented')
  const arcs = vertices.filter((v) => v.bulge !== 0)
  assert.equal(arcs.length, 1, 'one native channel arc')
  const start = vertices.indexOf(arcs[0])
  const b = lift(hole ? arcs[0].bulge : -arcs[0].bulge)
  assert.ok(b > 0n && b < unit, 'concave minor arc')
  // Normalize to CCW, starting at the lower end of the native arc.
  const points = vertices.map((_, j) => {
    const i = start + (hole ? 1 - j : j)
    return point(vertices[(i + vertices.length) % vertices.length].point)
  })
  const [dx, dy] = sub(points[1], points[0])
  const rise = (unit ** 2n - b ** 2n) * dy
  const turn = 2n * unit * b * dx
  assert.ok(rise > turn && rise > -turn, 'both arc tangents advance along the wall')
  return { points, b, part }
}

function checkOpening({ points, b }) {
  const [a, end, , p, q] = points
  const edge = sub(end, a)
  const wall = sub(q, p)
  // Recover the actual center relative to P with denominator 4b. Compare
  // the squared wall distance and radius before taking any square roots.
  const den = 4n * b * unit
  const center = [-edge[1], edge[0]].map(
    (n, i) => 2n * b * unit * (a[i] + end[i] - 2n * p[i]) - (unit ** 2n - b ** 2n) * n,
  )
  const foot = dot(wall, center)
  assert.ok(foot > 0n && foot < den * norm2(wall), 'projection inside the finite wall')
  const h = cross(wall, center)
  const r2 = norm2(edge) * (unit ** 2n + b ** 2n) ** 2n
  assert.ok(h > 0n && h ** 2n > norm2(wall) * r2, 'strict positive written clearance')
}

function checkTips(upper, lower, gap) {
  const top = upper.points[0]
  const bottom = lower.points[1]
  assert.ok(
    upper.points.slice(1).every((p) => p[1] > top[1]),
    'upper tip is lowest',
  )
  assert.ok(
    lower.points[0][1] < bottom[1] && lower.points[2][1] < bottom[1],
    'lower tip is highest',
  )
  if (gap === 0n) {
    assert.deepEqual(top, bottom, 'exact shared contact')
    return
  }
  const span = sub(top, bottom)
  assert.ok(span[1] > 0n, 'strict separation of the written lobes')
  const expected2 = -50n * unit * gap
  const slack = expected2 / 1000000n
  assert.ok(span[1] ** 2n >= expected2 - slack, 'projected tip separation')
  assert.ok(norm2(span) <= expected2 + slack, 'tip distance')
}

function checkRoof([right, vertex, left], [, before, joint, after], d) {
  const u = sub(vertex, right)
  const v = sub(left, vertex)
  assert.ok(cross(u, v) < 0n, 'nonzero input dip')
  // Only the single sub-resolution join may use the request tolerance.
  // Its two shifted supports can round onto one line at this scale.
  const q = sub(joint, vertex)
  const distance = lift(d)
  const limit = lift(eps)
  for (const edge of [u, v]) {
    const h = cross(edge, q)
    const length2 = norm2(edge)
    assert.ok(dot(edge, q) ** 2n <= limit ** 2n * length2, 'local roof vertex')
    assert.ok(h > 0n && h ** 2n >= (distance - limit) ** 2n * length2, 'roof support minimum')
    assert.ok(h ** 2n <= (distance + limit) ** 2n * length2, 'roof support maximum')
  }
  assert.ok(cross(sub(joint, before), sub(after, joint)) <= 0n, 'roof turn cannot reverse')
}

function check(out, roof, hole, d, state) {
  const { gap, rings, bulge, area } = reference(d)
  assert.equal(gap > 0n ? 'open' : gap === 0n ? 'touch' : 'split', state)
  const parts = out.contours.filter((c) => c.hole === hole).map(read)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(out.contours.length - parts.length, Number(hole), 'enclosing frame count')
  assert.equal(parts.length, rings.length, `channel count at ${state}`)
  parts.sort((a, b) => b.points.length - a.points.length)
  for (const [i, ring] of rings.entries()) assert.equal(parts[i].points.length, ring.length)
  if (gap > 0n) checkOpening(parts[0])
  else checkTips(parts[0], parts[1], gap)
  checkRoof(roof, parts[0].points, d)

  for (const [i, { points, b, part }] of parts.entries()) {
    for (const [j, target] of rings[i].entries()) {
      if (target === null) continue
      assert.ok(norm2(sub(points[j], point(target))) <= lift(2e-12) ** 2n, `support ${i}/${j}`)
    }
    assert.ok(Math.abs(Number(b) / Number(unit) - bulge) <= 2e-12, 'native arc sweep')
    // A displacement of the join affects a triangle with base shorter
    // than one unit. The lower lobe has no such vertex.
    assert.ok(Math.abs(Math.abs(part.area) - area) <= (i === 0 ? eps : 2e-12), 'analytic area')
    assert.ok(Math.abs(measuredArea(part.vertices) - part.area) <= 2e-12, 'integrated area')
  }
  const frame = hole ? Math.PI * (8 + d) ** 2 : 0
  const total = frame + (hole ? -1 : 1) * rings.length * area
  assert.ok(Math.abs(out.area - total) <= eps, 'filled area')
}

for (const k of [119, 120, 121, 150, 178]) {
  for (const hole of [false, true]) {
    for (const [state, d] of [
      ['open', 1.25 - 2 ** -52],
      ['touch', 1.25],
      ['split', 1.25 + 2 ** -52],
    ]) {
      test(`channel grid k=${k} hole=${hole} ${state} d=${d}`, async () => {
        const { contours, roof } = source(k, hole)
        const result = await computePlanarContours({
          operation: 'offset',
          contours,
          distance: hole ? d : -d,
          tolerance: eps,
        })
        check(result, roof, hole, d, state)
      })
    }
  }
}
