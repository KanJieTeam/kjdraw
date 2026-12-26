import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const dips = [1 / 16, 2 ** -25]
const sub = ([x, y], [u, v]) => [x - u, y - v]
const dot = ([x, y], [u, v]) => x * u + y * v
const cross = ([x, y], [u, v]) => x * v - y * u
const move = ([x, y], [u, v], t) => [x + t * u, y + t * v]
const length = ([x, y]) => Math.hypot(x, y)

function source(low, high, hole, start) {
  const rows = [
    [-4.5, -4, 0],
    [-3, -4 + low, 0],
    [0, -4, -0.5],
    [0, 4, 0],
    [-3, 4 - high, 0],
    [-4.5, 4, 0],
  ]
  const vertices = rows.map(([x, y, bulge], i) => ({
    point: [x, y, 0],
    bulge: hole ? -rows.at(i - 1)[2] : bulge,
  }))
  if (hole) vertices.reverse()
  const channel = { closed: true, vertices: vertices.slice(start).concat(vertices.slice(0, start)) }
  if (!hole) return [channel]
  const frame = {
    closed: true,
    vertices: [-8, 8].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
  }
  return [frame, channel]
}

// Work above y=0 for each dip independently, then reflect the lower end.
// The normal feet of the two flanks bound a radius-d clockwise join.
function half(dip, sign, d, wall, cut) {
  const radius = 5 + d
  const center = [-3, 4 - dip]
  const foot = (normal) => move(center, normal, d / length(normal))
  const right = foot([dip, -3])
  const left = foot([-dip, -1.5])
  const corner = [wall, left[1] - ((wall - left[0]) * dip) / 1.5]
  const turn = Math.atan2(dip, 3) + Math.atan2(dip, 1.5)

  // Intersect the shifted right flank with the left branch of the main
  // circle by projecting its center onto the flank and taking the near root.
  const size = Math.hypot(3, dip)
  const direction = [3 / size, dip / size]
  const offset = sub([3, 0], right)
  const h = cross(direction, offset)
  const along = dot(direction, offset) - Math.sqrt((radius - h) * (radius + h))
  const hit = move(right, direction, along)
  assert.ok(wall < left[0] && right[0] < hit[0] && cut < hit[1], 'surviving flanks')
  assert.ok(length(sub(right, left)) > tolerance, 'resolvable join chord')

  // Integrate the three trapezoids to y=0, subtract the join segment
  // and the part of the expanded disk between the tip and the flank.
  const trapezoid = ([x, y], [u, v]) => ((u - x) * (y + v)) / 2
  const segment = (angle) => (angle < 1e-5 ? angle ** 3 / 6 : angle - Math.sin(angle))
  const end = Math.asin(hit[1] / radius)
  const tip = Math.asin(cut / radius)
  const area =
    trapezoid(corner, left) +
    trapezoid(left, right) +
    trapezoid(right, hit) -
    (d ** 2 * segment(turn)) / 2 -
    (radius ** 2 * (segment(2 * end) - segment(2 * tip))) / 4
  assert.ok(area > 0, 'positive lobe area')
  const reflect = ([x, y]) => [x, sign * y]
  return {
    points: [hit, right, left, corner].map(reflect),
    join: { center: reflect(center), radius: d, sweep: turn },
    sweep: end - tip,
    area,
  }
}

const unit = 1n << 128n
const lift = (x) => BigInt(x * Number(unit))
const fixed = ([x, y]) => [lift(x), lift(y)]

function reference(low, high, d) {
  // Factor (5+d)² - (7.5-d)² before either shifted support rounds.
  const gap = lift(2.5) - 2n * lift(d)
  const cut = gap < 0n ? Math.sqrt((-12.5 * Number(gap)) / Number(unit)) : 0
  const wall = -4.5 + d
  const lower = half(low, -1, d, wall, cut)
  const upper = half(high, 1, d, wall, cut)
  const [bottom, right, left, corner] = lower.points
  const main = (sweep) => ({ center: [3, 0], radius: 5 + d, sweep })
  // Each arc is keyed by the index of its starting vertex in CCW order.
  const rings =
    gap > 0n
      ? [
          {
            points: [bottom, ...upper.points, corner, left, right],
            arcs: { 0: main(lower.sweep + upper.sweep), 2: upper.join, 6: lower.join },
            area: lower.area + upper.area,
          },
        ]
      : [
          {
            points: [bottom, [wall, -cut], corner, left, right],
            arcs: { 0: main(lower.sweep), 3: lower.join },
            area: lower.area,
          },
          {
            points: [[wall, cut], ...upper.points],
            arcs: { 0: main(upper.sweep), 2: upper.join },
            area: upper.area,
          },
        ]
  return { gap, cut, rings }
}

function read(part) {
  const { closed, hole, vertices, area } = part
  assert.ok(closed && (hole ? area < 0 : area > 0), 'closed and oriented')
  const main = vertices.filter((v) => Math.abs(v.bulge) > 0.1)
  assert.equal(main.length, 1, 'one native main arc per ring')
  const start = vertices.indexOf(main[0])
  const edges = vertices.map((_, j) => {
    const i = (start + (hole ? 1 - j : j) + vertices.length) % vertices.length
    return { point: vertices[i].point, bulge: hole ? -vertices.at(i - 1).bulge : vertices[i].bulge }
  })
  const points = edges.map((e) => fixed(e.point))
  const [dx, dy] = sub(points[1], points[0])
  const k = lift(-edges[0].bulge)
  const rise = (unit ** 2n - k ** 2n) * dy
  const turn = 2n * k * unit * dx
  assert.ok(k > 0n && k < unit && rise > turn && rise > -turn, 'monotone concave main arc')
  return { part, edges, points, k }
}

// For the connected ring the wall runs from vertex 4 to vertex 5.
// Compare its distance to the actual native circle with the radius.
// Keep the common denominator of the center until after the sign test.
function checkOpening({ points, k }) {
  const [a, b, , , p, q] = points
  const wall = sub(q, p)
  const chord = sub(b, a)
  const den = 4n * k * unit
  const center = [-chord[1], chord[0]].map(
    (n, i) => 2n * k * unit * (a[i] + b[i] - 2n * p[i]) - (unit ** 2n - k ** 2n) * n,
  )
  const foot = dot(wall, center)
  assert.ok(foot > 0n && foot < den * dot(wall, wall), 'foot inside finite wall')
  const ray = [wall[1], -wall[0]]
  const radial = (pt) => sub(pt, p).map((x, i) => den * x - center[i])
  assert.ok(cross(radial(a), ray) < 0n && cross(ray, radial(b)) < 0n, 'foot inside main arc')
  const h = cross(wall, center)
  const r2 = dot(chord, chord) * (unit ** 2n + k ** 2n) ** 2n
  assert.ok(h > 0n && h ** 2n > dot(wall, wall) * r2, 'strict positive written clearance')
}

function near(value, expected, label, limit = 2e-12) {
  assert.ok(Math.abs(value - expected) <= limit, `${label} ${value} vs ${expected}`)
}

function checkTips([lower, upper], gap, cut) {
  const bottom = lower.points[1]
  const top = upper.points[0]
  // The main arcs are monotone. Bound each remaining arc's departure
  // from its chord by its sagitta to certify the two tip extrema.
  for (const [ring, sign, tip] of [
    [lower, -1, bottom],
    [upper, 1, top],
  ]) {
    const y = Number(tip[1]) / Number(unit)
    for (const [i, { point, bulge }] of ring.edges.entries()) {
      if (i === 0) continue
      const next = ring.edges[(i + 1) % ring.edges.length].point
      const sag = (Math.abs(bulge) * length(sub(next, point))) / 2
      assert.ok(sign * (point[1] - y) >= sag && sign * (next[1] - y) >= sag, 'tip extremum')
    }
  }
  if (gap === 0n) {
    assert.deepEqual(top, bottom, 'exact shared contact')
    return
  }
  const span = sub(top, bottom)
  assert.ok(span[1] > 0n, 'strictly separated tips')
  near(Number(span[1]) / Number(unit), 2 * cut, 'projected tip separation')
  near(length(span.map((n) => Number(n) / Number(unit))), 2 * cut, 'tip distance')
}

function checkArc(a, b, bulge, { center, radius, sweep }) {
  assert.ok(bulge < 0 && bulge > -1, 'native clockwise arc')
  near(bulge, -Math.tan(sweep / 4), 'signed bulge', 8 * Number.EPSILON)
  const [dx, dy] = sub(b, a)
  const chord = Math.hypot(dx, dy)
  near(chord, 2 * radius * Math.sin(sweep / 2), 'arc chord')
  // Endpoint rounding is amplified by 1/(4|bulge|) only when recovering
  // the center and radius. Keep the tight endpoint and sweep checks.
  const limit = Math.max(2e-12, (8 * Number.EPSILON) / Math.abs(bulge))
  const f = (1 - bulge ** 2) / (4 * bulge)
  near(a[0] + dx / 2 - f * dy, center[0], 'arc center x', limit)
  near(a[1] + dy / 2 + f * dx, center[1], 'arc center y', limit)
  near((chord * (1 + bulge ** 2)) / (-4 * bulge), radius, 'arc radius', limit)
}

function check(result, hole, d, state, { gap, cut, rings }) {
  assert.equal(gap > 0n ? 'open' : gap === 0n ? 'touch' : 'split', state)
  const parts = result.contours.filter((c) => c.hole === hole).map(read)
  const frames = result.contours.filter((c) => c.hole !== hole)
  assert.equal(result.receipt.resultCount, result.contours.length)
  assert.equal(frames.length, Number(hole))
  assert.equal(parts.length, rings.length, `channel count at ${state}`)
  parts.sort((a, b) => a.edges[0].point[1] - b.edges[0].point[1])
  for (const [i, ring] of rings.entries()) assert.equal(parts[i].edges.length, ring.points.length)
  if (gap > 0n) checkOpening(parts[0])
  else checkTips(parts, gap, cut)

  let total = hole ? Math.PI * (8 + d) ** 2 : 0
  if (hole) near(frames[0].area, total, 'frame area', 1e-10)
  for (const [i, { part, edges }] of parts.entries()) {
    const { points, arcs, area } = rings[i]
    for (const [j, { point, bulge }] of edges.entries()) {
      near(length(sub(point, points[j])), 0, `ring ${i} endpoint ${j}`)
      const next = edges[(j + 1) % edges.length].point
      assert.ok(length(sub(next, point)) > tolerance, 'writable edge')
      if (arcs[j]) checkArc(point, next, bulge, arcs[j])
      else assert.equal(Math.abs(bulge), 0, 'straight flank or wall')
    }
    const signed = hole ? -area : area
    near(part.area, signed, `ring ${i} reported area`)
    near(measuredArea(part.vertices), signed, `ring ${i} integrated area`)
    total += signed
  }
  near(result.area, total, 'filled area', 1e-10)
}

// Place two independent channels inside alternating circular boundaries.
// Adjacent shells start four units apart, so none of them interact at
// these depths. The two channels must split independently of ring order.
for (const hole of [false, true]) {
  for (const ulp of [-1, 0, 1]) {
    test(`nested two-bend channels hole=${hole} ulp=${ulp}`, async () => {
      const depth = hole ? 5 : 6
      const d = 1.25 + ulp * 2 ** -52
      const distance = hole ? d : -d
      const radii = Array.from({ length: depth }, (_, i) => 18 + 4 * (depth - 1 - i))
      const contours = radii.map((r, i) => ({
        closed: true,
        vertices: [-r, r].map((x) => ({ point: [x, 0, 0], bulge: i % 2 ? -1 : 1 })),
      }))
      const centers = [-8, 8]
      for (const [i, dx] of centers.entries()) {
        const channel = source(dips[i], dips[0], hole, i + 1).at(-1)
        for (const v of channel.vertices) v.point[0] += dx
        contours.unshift(channel)
      }
      const out = await computePlanarContours({
        operation: 'offset',
        contours,
        distance,
        tolerance,
      })
      const disks = out.contours.filter((c) => c.vertices.length === 2)
      const parts = out.contours.filter((c) => c.vertices.length !== 2)
      assert.equal(disks.length, depth)
      assert.equal(parts.length, ulp < 0 ? 2 : 4)
      let total = 0
      for (const [i, r] of radii.entries()) {
        const sign = i % 2 ? -1 : 1
        const radius = r + sign * distance
        const matches = disks.filter((c) =>
          c.vertices.every(({ point: [x, y] }) => Math.abs(Math.hypot(x, y) - radius) < 2e-12),
        )
        assert.equal(matches.length, 1)
        assert.equal(matches[0].hole, sign < 0)
        const area = sign * Math.PI * radius ** 2
        near(matches[0].area, area, 'nested shell area', 2e-11)
        total += area
      }
      for (const [i, dx] of centers.entries()) {
        const { gap, cut, rings } = reference(dips[i], dips[0], d)
        const local = parts
          .filter((c) => c.vertices.every((v) => v.point[0] * dx > 0))
          .map(read)
          .sort((a, b) => a.edges[0].point[1] - b.edges[0].point[1])
        assert.equal(local.length, rings.length)
        if (gap > 0n) checkOpening(local[0])
        else checkTips(local, gap, cut)
        for (const [j, { part, edges }] of local.entries()) {
          assert.equal(part.hole, hole)
          assert.equal(edges.length, rings[j].points.length)
          const area = (hole ? -1 : 1) * rings[j].area
          near(part.area, area, 'nested channel area')
          near(measuredArea(part.vertices), area, 'nested arc integral')
          total += area
        }
      }
      near(out.area, total, 'alternating filled area', 5e-11)
    })
  }
}

for (const low of dips) {
  for (const high of dips) {
    for (const hole of [false, true]) {
      for (let start = 0; start < 6; start++) {
        for (const [state, d] of [
          ['open', 1.25 - 2 ** -52],
          ['touch', 1.25],
          ['split', 1.25 + 2 ** -52],
        ]) {
          const label = `two bends low=${low} high=${high} hole=${hole} start=${start}`
          test(`${label} ${state} d=${d}`, async () => {
            const expected = reference(low, high, d)
            const result = await computePlanarContours({
              operation: 'offset',
              contours: source(low, high, hole, start),
              distance: hole ? d : -d,
              tolerance,
            })
            check(result, hole, d, state, expected)
          })
        }
      }
    }
  }
}
