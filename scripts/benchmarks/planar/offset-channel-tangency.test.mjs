import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const sub = ([x, y], [a, b]) => [x - a, y - b]
const dot = ([x, y], [a, b]) => x * a + y * b
const cross = ([x, y], [a, b]) => x * b - y * a
const norm2 = (v) => dot(v, v)

// The samples immediately below and above each cut are adjacent binary64s.
function split(d, before, after) {
  const value = new Float64Array([d])
  const bits = new BigUint64Array(value.buffer)
  bits[0]--
  const below = value[0]
  bits[0] += 2n
  return [
    [below, before],
    [d, after, after - before],
    [value[0], after],
  ]
}

const cases = [
  {
    // Both H=42.5 walls touch at (+/-20.25,27). The two side corners die
    // at 87.5-45*sqrt(3), then the peak 5*(42.5-d)/4 reaches 25+d at 12.5.
    points: [
      [-25, 0],
      [25, 0],
      [41.5, 22],
      [0, 53.125],
      [-41.5, 22],
    ],
    events: [...split(8.75, 1, 3), [9.55, 3], [9.5625, 1], [12.5 - 2 ** -20, 1], [12.5, 0]],
  },
  {
    // The corner (3-d/3,11.5-d) reaches radius 10+d at d=0.918750872...
    // Its island disappears before the left wall splits the survivors again.
    points: [
      [-10, 0],
      [10, 0],
      [13, 4],
      [3, 11.5],
      [-4.5625, 11.5],
      [-13.5625, 4.75],
    ],
    events: [
      ...split(0.5, 1, 2),
      ...split(0.75, 2, 3),
      [0.91875, 3],
      [0.921875, 2],
      ...split(0.96875, 2, 3),
      [1.15625, 2],
      [1.5, 2],
      [1.51, 1],
      [1.875, 0],
    ],
  },
  {
    // Six walls at H=26.25 touch the same circle at six distinct points.
    points: [
      [-25, 0],
      [25, 0],
      [30, 3.75],
      [18.75, 18.75],
      [13.125, 22.96875],
      [0, 28.4375],
      [-13.125, 22.96875],
      [-18.75, 18.75],
      [-30, 3.75],
    ],
    events: [...split(0.625, 1, 7), [0.734375, 5], [0.765625, 3], [1.75, 2]],
  },
]

// All source coordinates are multiples of 1/32. The chord polygon is
// strictly convex. Only its two flanks meet the disk, at their endpoints.
function proveSimple(points) {
  const p = points.map((v) => v.map((x) => BigInt(32 * x)))
  const r = p[1][0]
  assert.deepEqual(p.slice(0, 2), [
    [-r, 0n],
    [r, 0n],
  ])
  for (const [i, a] of p.entries()) {
    const j = (i + 1) % p.length
    const b = p[j]
    const v = sub(b, a)
    assert.ok(norm2(a) < (128n * 32n) ** 2n)
    for (const c of p) {
      if (c !== a && c !== b) assert.ok(cross(v, sub(c, a)) > 0n)
    }
    if (i === 1) assert.ok(dot(a, v) >= 0n)
    else if (j === 0) assert.ok(dot(b, v) <= 0n)
    else if (i !== 0) assert.ok(cross(a, b) ** 2n > r * r * norm2(v))
  }
}

function source([a, b, ...walls], hole) {
  const ring = (rows) => ({
    closed: true,
    vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
  })
  if (!hole) return [ring([[...a, -1], b, ...walls])]
  return [
    ring([
      [-128, 0, 1],
      [128, 0, 1],
    ]),
    ring([[...b, 1], a, ...walls.reverse()]),
  ]
}

// The surviving set lies inside each translated half-plane and outside
// the disk of radius R+d. All wall lengths and support distances H here
// are dyadic. Factoring the discriminant preserves the one-ULP splits.
function expected(points, d) {
  const r = points[1][0]
  const walls = points.slice(1).map((a, i) => {
    const b = points[(i + 2) % points.length]
    const [x, y] = sub(b, a)
    const length = Math.sqrt(x * x + y * y)
    const h = cross(a, b) / length
    const disc = (r + h) * (2 * d - (h - r))
    const cut = (sign) => {
      assert.ok(disc >= 0)
      const t = sign * Math.sqrt(disc)
      return [((h - d) * y + t * x) / length, (t * y - (h - d) * x) / length]
    }
    return { normal: [y, -x], height: cross(a, b) - d * length, disc, cut }
  })
  const runs = []
  for (let i = 1; i < walls.length; i++) {
    const a = walls[i - 1],
      b = walls[i]
    const det = cross(a.normal, b.normal)
    const coord = (j) => (a.height * b.normal[j] - b.height * a.normal[j]) / det
    const corner = [coord(1), -coord(0)]
    if (norm2(corner) <= (r + d) ** 2) continue
    // Consecutive exterior corners share a face until their wall touches.
    if (a.disc >= 0) runs.push([a.cut(1)])
    runs.at(-1).push(corner)
    if (b.disc >= 0) runs.at(-1).push(b.cut(-1))
  }
  return runs
}

// Normalize to CCW, with one clockwise closing arc A -> B of bulge -k.
// For a wall ray P+tW from either arc endpoint, the second circle root
// is t=2(C-P).W/|W|². Both rays must head outwards or be tangent.
// Even a positive root a few ulps from P is a real reversal. Compute
// 4k(C-A)=2k(B-A)-(1-k²)J(B-A) exactly on the returned binary64s.
function checkDirections(points, bulge) {
  const s = 1n << 160n
  const lift = (x) => BigInt(x * Number(s))
  const p = points.map(([x, y]) => [lift(x), lift(y)])
  const a = p.at(-1),
    b = p[0]
  const chord = sub(b, a)
  const [x, y] = chord
  const k = lift(Math.abs(bulge))
  const q = 4n * k * s
  const h = s * s - k * k
  const center = [2n * k * s * x + h * y, 2n * k * s * y - h * x]
  const from = (v) => center.map((z, i) => z + q * (a[i] - v[i]))
  function checkRay(label, start, neighbor) {
    const w = sub(neighbor, start)
    const numerator = 2n * dot(from(start), w)
    if (numerator <= 0n) return
    // The clockwise arc lies to the left of its chord. Restrict the
    // second root to the finite segment and that side of the circle.
    if (numerator <= q * norm2(w) && cross(chord, w) > 0n) {
      const distance = Number(numerator) / Number(q * s) / Math.sqrt(Number(norm2(w)))
      assert.fail(`arc ${label} intersects its own wall again at distance ${distance}`)
    }
    assert.fail(`arc ${label} wall points into the disk`)
  }
  checkRay('start', a, p.at(-2))
  checkRay('end', b, p[1])
  for (let i = 1; i < p.length - 1; i++) {
    const c = from(p[i])
    assert.ok(norm2(c) > norm2(center), 'corner must survive outside the circle')
    if (i === p.length - 2) break
    const w = sub(p[i + 1], p[i])
    if (dot(c, w) > 0n && dot(c, w) < q * norm2(w)) {
      assert.ok(
        cross(c, w) ** 2n > norm2(center) * norm2(w),
        'uncut wall must have positive clearance',
      )
    }
  }
}

function check({ contours }, hole, d, targets, contacts) {
  const parts = contours.filter((c) => c.hole === hole)
  assert.equal(contours.length, parts.length + Number(hole))
  assert.equal(parts.length, targets.length)
  if (hole) {
    const frame = contours.find((c) => !c.hole)
    assert.ok(frame.closed && Math.abs(frame.area - Math.PI * (128 + d) ** 2) < tolerance)
  }
  const runs = parts
    .map(({ closed, area, vertices }) => {
      assert.ok(closed && (hole ? area < 0 : area > 0))
      const arcs = vertices.filter((v) => v.bulge !== 0)
      assert.equal(arcs.length, 1)
      const { bulge } = arcs[0]
      assert.ok(hole ? bulge > 0 : bulge < 0)
      const i = vertices.indexOf(arcs[0]) + 1
      const points = [...vertices.slice(i), ...vertices.slice(0, i)].map((v) => v.point)
      if (hole) points.reverse()
      return { points, bulge }
    })
    .sort((a, b) => b.points[0][0] - a.points[0][0])
  const shared = new Set()
  for (const [i, { points, bulge }] of runs.entries()) {
    const want = targets[i]
    assert.equal(points.length, want.length)
    for (const [j, [x, y]] of points.entries()) {
      assert.ok(Math.hypot(x - want[j][0], y - want[j][1]) <= tolerance, 'wall cut or corner')
    }
    const u = want[0],
      v = want.at(-1)
    const angle = Math.atan2(cross(u, v), dot(u, v))
    assert.ok(Math.abs(Math.abs(bulge) - Math.tan(angle / 4)) < 1e-12, 'closing arc span')
    if (i > 0) {
      const prev = runs[i - 1].points.at(-1)
      if (prev[0] === points[0][0] && prev[1] === points[0][1]) shared.add(prev.join(','))
      else assert.ok(prev[0] > points[0][0], 'ordered, separated arc tips')
    }
  }
  assert.equal(shared.size, contacts, 'distinct shared wall tangencies')
  for (const { points, bulge } of runs) checkDirections(points, bulge)
}

for (const { points } of cases) {
  test(`channel tangency n=${points.length} simple source`, () => proveSimple(points))
}

for (const { points, events } of cases) {
  const label = `channel tangency n=${points.length}`
  for (const hole of [false, true]) {
    for (const [d, count, contacts = 0] of events) {
      test(`${label} ${hole ? 'shrink hole' : 'inset'} d=${d} faces=${count}`, async () => {
        const targets = expected(points, d)
        assert.equal(targets.length, count, 'analytic event order')
        const result = await computePlanarContours({
          operation: 'offset',
          contours: source(points, hole),
          distance: hole ? d : -d,
          tolerance,
        })
        check(result, hole, d, targets, contacts)
      })
    }
  }
}
