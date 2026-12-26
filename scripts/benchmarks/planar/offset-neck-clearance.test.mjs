import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const stations = [-6, 0, 6]
const halfWidth = 15 / 8
const bulge = { seam: 1 / 4, point: 1 / 8 }

function rotate([x, y], turns) {
  return [
    [x, y],
    [-y, x],
    [-x, -y],
    [y, -x],
  ][turns % 4]
}

function profile(kind, x) {
  return kind === 'mixed' ? (x === 0 ? 'seam' : 'arc') : kind
}

function source(kind, g, opposed, turns, start) {
  const top = 2 + g
  const roof = [[10, top, 0]]
  for (const x of [6, 0, -6]) {
    const shape = profile(kind, x)
    if (shape === 'arc') {
      roof.push([x + 1, top, -1], [x - 1, top, 0])
    } else {
      // Equal tangent at the seam, or a reflex vertex with an exposed endpoint disk.
      const b = -bulge[shape]
      roof.push([x + halfWidth, top, b], [x, 1 + g, b], [x - halfWidth, top, 0])
    }
  }
  roof.push([-10, top, 0])
  const floor = opposed
    ? roof.map(([x, y, b]) => [-x, -y, b])
    : [
        [-10, -1 - g, 0],
        [10, -1 - g, 0],
      ]
  const rows = floor.concat(roof)
  const vertices = rows.map((_, i) => {
    const [x, y, bulge] = rows[(i + start) % rows.length]
    return { point: [...rotate([x, y], turns), 0], bulge }
  })
  return { closed: true, vertices }
}

// Integral of sqrt(r^2 - x^2) from 0 to x.
function sector(r, x) {
  return (x * Math.sqrt(r * r - x * x) + r * r * Math.asin(x / r)) / 2
}

// One half of a six-unit cell. Heights are relative to the inset roof.
// Each chord of a two-piece source spans (15/8,1), of length 17/8.
// Its center is displaced from the midpoint along the right normal.
// At the reflex tip a unit offset circle
// connects the enlarged side circles at their common normal feet.
function halfCell(shape, g, opposed) {
  const b = bulge[shape]
  const normal = b ? (1 - b * b) / (4 * b) : 0
  const cx = b ? halfWidth / 2 - normal : 0
  const cy = b ? 0.5 + halfWidth * normal : 1
  const radius = 1 + Math.hypot(cx, cy)
  const apex = shape === 'point' ? 1 : radius
  const join = -cx / (radius - 1)
  const end = cx + Math.sqrt(radius ** 2 - cy ** 2)
  const removed =
    sector(apex, join) + sector(radius, end - cx) - sector(radius, join - cx) - cy * (end - join)
  // The gap to the clipping line is g for the mirrored roof and 2g
  // for the flat floor. Factor the discriminant before adding the radius.
  const gap = opposed ? g : 2 * g
  const cut = gap < 0 ? Math.sqrt(-gap * (2 * apex + gap)) : 0
  const clipped = sector(apex, cut) - (apex + gap) * cut
  const area = (opposed ? 2 : 1) * (3 * (1 + gap) - removed + clipped)
  return { area, cut, end, join, cx, cy, radius, apex }
}

function near(value, expected, label, limit = 2e-11) {
  assert.ok(Math.abs(value - expected) <= limit, `${label} got ${value}, expected ${expected}`)
}

// Normalize the floor by a half turn. Each clockwise roof arc runs
// right to left without a vertical tangent. Check its minimum against
// y=0 with the actual binary64 endpoints and bulge, including seams.
function aboveAxis([x, y], [u, v], b) {
  assert.ok(y > 0 && v > 0, 'strict clearance at both endpoints')
  const unit = 1n << 160n
  const [X, Y, U, V, k] = [x, y, u, v, -b].map((t) => BigInt(t * Number(unit)))
  const scale = 4n * k * unit
  const f = unit * unit - k * k
  const cx = 2n * k * unit * (X + U) + f * (V - Y)
  if (cx < U * scale || cx > X * scale) return
  const cy = 2n * k * unit * (Y + V) - f * (U - X)
  const r2 = (X * scale - cx) ** 2n + (Y * scale - cy) ** 2n
  assert.ok(cy > 0n && cy * cy > r2, 'strict clearance inside the finite arc')
}

function checkArc(a, z, b, cells, g, spans) {
  const [x, y] = a
  const [u, v] = z
  const dx = u - x
  const dy = v - y
  assert.ok(b < 0 && -dx * (1 - b * b) > Math.abs(2 * b * dy), 'clockwise x-monotone arc')
  if (g > 0) aboveAxis(a, z, b)
  const i = Math.round((x + u) / 12) + 1
  const center = stations[i]
  const { join, apex, cx, cy, radius, end } = cells[i]
  const extent = Math.max(Math.abs(x - center), Math.abs(u - center))
  assert.ok(extent <= end + 2e-11, 'arc stays within the roof intersection')
  const tip = extent <= join + 2e-11
  const side = Math.sign(x + u - 2 * center)
  const f = (1 - b * b) / (4 * b)
  near((x + u) / 2 - f * dy, center + (tip ? 0 : side * cx), 'arc center x')
  near((y + v) / 2 + f * dx, 1 + g + (tip ? 0 : cy), 'arc center y')
  near((Math.hypot(dx, dy) * (1 + b * b)) / (-4 * b), tip ? apex : radius, 'radius')
  spans[i] += x - u
}

function check(out, kind, g, opposed, turns) {
  const cells = stations.map((x) => halfCell(profile(kind, x), g, opposed))
  const [a, b, c] = cells.map((s) => s.area)
  const expected = g > 0 ? [2 * (a + b + c)] : [a, a + b, b + c, c]
  assert.equal(out.contours.length, expected.length, 'regularized component count')
  const roof = [0, 0, 0]
  const floor = [0, 0, 0]
  const parts = out.contours
    .map((ring) => {
      assert.ok(ring.closed && !ring.hole && ring.area > 0, 'positive closed outer ring')
      const points = ring.vertices.map((p) => rotate(p.point, 4 - turns))
      for (const [j, p] of points.entries()) {
        const q = points[(j + 1) % points.length]
        const dx = q[0] - p[0]
        const dy = q[1] - p[1]
        assert.ok(Math.hypot(dx, dy) > tolerance, 'writable edge')
        const k = ring.vertices[j].bulge
        if (k) {
          if (dx < 0) checkArc(p, q, k, cells, g, roof)
          else {
            assert.ok(opposed, 'straight floor')
            checkArc(rotate(p, 2), rotate(q, 2), k, cells, g, floor)
          }
        } else if (Math.abs(dx) < Math.abs(dy)) {
          near(Math.abs(p[0]), 9, 'side wall')
          near(p[0], q[0], 'vertical wall')
        } else {
          const h = dx < 0 ? 1 + g : opposed ? -1 - g : -g
          near(p[1], h, 'horizontal support')
          near(q[1], h, 'horizontal support')
          if (g > 0) assert.ok(dx < 0 ? Math.min(p[1], q[1]) > 0 : Math.max(p[1], q[1]) < 0)
        }
      }
      points.sort((p, q) => p[0] - q[0])
      return { ring, left: points[0], right: points.at(-1) }
    })
    .sort((p, q) => p.left[0] - q.left[0])

  near(parts[0].left[0], -9, 'left extent')
  near(parts.at(-1).right[0], 9, 'right extent')
  for (const [i, { cut, end }] of cells.entries()) {
    if (g <= 0) {
      const [x, y] = parts[i].right
      const [u, v] = parts[i + 1].left
      near(x, stations[i] - cut, 'left lip')
      near(u, stations[i] + cut, 'right lip')
      near(y, opposed ? 0 : -g, 'left lip height')
      near(v, opposed ? 0 : -g, 'right lip height')
      if (g === 0) assert.ok(x === u && y === v, 'one exact shared contact')
      else {
        assert.ok(x < u, 'strict separation')
        near(u - x, 2 * cut, 'cut width')
      }
    }
    near(roof[i], 2 * (end - cut), 'native roof arc span', 5e-11)
    if (opposed) near(floor[i], 2 * (end - cut), 'native floor arc span', 5e-11)
  }
  for (const [i, { ring }] of parts.entries()) {
    near(ring.area, expected[i], 'component area', 2e-12)
    near(measuredArea(ring.vertices), expected[i], 'integrated area', 2e-12)
  }
  near(out.area, 2 * (a + b + c), 'total area', 4e-12)
}

// All inputs are dyadic. The shortest required edge is on the unit
// tip circle with horizontal span >= 264/1105 - 0.00035 > 0.23.
// A narrow passage alone cannot justify a short-edge refusal.
const gaps = [25, 31, 32, 40, 48, 51].map((e) => 2 ** -e)
gaps.push(0, -(2 ** -25), -(2 ** -31), -(2 ** -51))
for (const kind of ['arc', 'seam', 'point', 'mixed']) {
  for (const opposed of [false, true]) {
    for (const g of gaps) {
      const state = g > 0 ? 'open' : g < 0 ? 'split' : 'touch'
      const vary = kind === 'arc' && (g === 0 || Math.abs(g) === 2 ** -31)
      for (const turns of vary ? [0, 1, 2, 3] : [0]) {
        for (const start of vary ? [0, 4] : [0]) {
          const label = `neck ${kind} ${opposed ? 'opposed' : 'flat'} ${state} g=${g}`
          test(`${label} turns=${turns} start=${start}`, async () => {
            const out = await computePlanarContours({
              operation: 'offset',
              distance: -1,
              tolerance,
              contours: [source(kind, g, opposed, turns, start)],
            })
            check(out, kind, g, opposed, turns)
          })
        }
      }
    }
  }
}

// A single control point at (0,1) or two neighboring recesses.
// Reflect the directed roof, including the outgoing bulge at every vertex.
function roofVertices(roof, base) {
  const floor =
    base === undefined
      ? roof.map(([x, y], i) => [x, -y, roof.at(i - 1)[2]]).reverse()
      : [
          [roof.at(-1)[0], base, 0],
          [roof[0][0], base, 0],
        ]
  return floor.concat(roof).map(([x, y, bulge]) => ({ point: [x, y, 0], bulge }))
}

function insetRoof(roof, d, base) {
  return computePlanarContours({
    operation: 'offset',
    distance: -d,
    tolerance,
    contours: [{ closed: true, vertices: roofVertices(roof, base) }],
  })
}

async function allowRefusal(t, request) {
  try {
    return await request
  } catch (error) {
    assert.equal(error.name, 'KJValidationError')
    assert.equal(error.details?.status, 'refused')
    assert.ok(['validation_failed', 'precision_exhausted'].includes(error.details.code))
    assert.match(error.message, /^Contour operation refused: .+/)
    t.diagnostic(`explicit refusal ${error.details.code} — ${error.message}`)
    return null
  }
}

function controlRoof(k) {
  return [
    [4, 2, 0],
    [halfWidth, 2, -k],
    [0, 1, -k],
    [-halfWidth, 2, 0],
    [-4, 2, 0],
  ]
}

function controlReference(k, d) {
  // Right flank center (x,1+y). Factor the small numerator at the exact
  // tangent k=1/4. Here r-y is smaller than one ULP of the source radius.
  const x = ((k - 1 / 4) * (k + 4)) / (4 * k)
  const y = 0.5 + (halfWidth * (1 - k * k)) / (4 * k)
  const r = Math.hypot(x, y)
  const rise = (x * x) / (r + y)
  const join = (-d * x) / r
  const radius = r + d
  const end = x + Math.sqrt((1 + rise) * (radius + y + d - 1))
  const split = d > 1
  // Once the clipping level is above the normal foot, both sides meet
  // on the enlarged flanks. The radius-d endpoint circle no longer cuts.
  if (split) assert.ok(d - 1 > (d * rise) / r)
  const cut = split ? x + Math.sqrt((d - 1 + rise) * (radius + y + 1)) : join
  if (split) assert.ok(cut > join && cut < end, 'intersection on the finite flank')
  const quarter =
    (4 - d - end) * (2 - d) +
    (1 + y) * (end - cut) -
    (sector(radius, end - x) - sector(radius, cut - x)) +
    (split ? 0 : join - sector(d, join))
  return { cut, halfChord: Math.hypot(join, (d * rise) / r), area: 4 * quarter }
}

function checkArea(out, area) {
  for (const ring of out.contours) {
    assert.ok(ring.closed && !ring.hole && ring.area > 0, 'positive outer ring')
    near(ring.area, area / out.contours.length, 'reported region area', 2e-12)
    // Integrate very shallow segments separately to avoid cancellation in theta-sin(theta).
    let segments = 0
    const chords = ring.vertices.map((vertex, i, vertices) => {
      const { point, bulge: b } = vertex
      if (!b || Math.abs(b) >= 1e-4) return vertex
      const [x, y] = vertices[(i + 1) % vertices.length].point
      const length2 = (x - point[0]) ** 2 + (y - point[1]) ** 2
      segments += length2 * b * (1 / 3 + (b * b) / 15)
      return { point, bulge: 0 }
    })
    near(measuredArea(chords) + segments, area / out.contours.length, 'native region area', 2e-12)
  }
  near(out.area, area, 'net area', 4e-12)
}

test('neck control cut passes both normal feet, leaving two separated flanks', async () => {
  const k = 0.25 - 2 ** -29
  const d = 1 + 2 ** -31
  const { cut, area } = controlReference(k, d)
  const out = await insetRoof(controlRoof(k), d)
  assert.equal(out.contours.length, 2, 'separated outer rings')
  const tips = out.contours
    .map(({ vertices }) => {
      // Every side arc is x-monotone, so the nearest vertex realizes the
      // horizontal distance. A turn back through the gap invalidates it.
      assert.ok(vertices.filter((v) => v.bulge).length >= 2, 'both flanks are native arcs')
      const sign = Math.sign(vertices[0].point[0])
      for (const [i, { point, bulge: b }] of vertices.entries()) {
        const [x, y] = point
        const [u, v] = vertices[(i + 1) % vertices.length].point
        assert.ok(sign * x > 0, 'ring stays on its side of the gap')
        assert.ok(Math.hypot(x - u, y - v) > tolerance, 'writable edge')
        if (b) {
          assert.ok(
            b < 0 && Math.abs(x - u) * (1 - b * b) > Math.abs(2 * b * (y - v)),
            'monotone flank',
          )
        }
      }
      return vertices
        .map((v) => v.point)
        .reduce((p, q) => (Math.abs(p[0]) < Math.abs(q[0]) ? p : q))
    })
    .sort((p, q) => p[0] - q[0])
  const [[x, y], [u, v]] = tips
  near(u - x, 2 * cut, 'distance between the two flank intersections', 2e-12)
  near(x, -cut, 'left cut', 2e-12)
  near(u, cut, 'right cut', 2e-12)
  near(y, 0, 'left symmetry height', 2e-12)
  near(v, 0, 'right symmetry height', 2e-12)
  checkArea(out, area)
})

function checkOpen(out, area, side) {
  assert.equal(out.contours.length, 1, 'the full axis is strictly inside the passage')
  const { vertices } = out.contours[0]
  for (const [i, { point: p, bulge: b }] of vertices.entries()) {
    const q = vertices[(i + 1) % vertices.length].point
    const dx = q[0] - p[0]
    const dy = q[1] - p[1]
    assert.ok(Math.hypot(dx, dy) > tolerance, 'writable edge')
    if (b) {
      assert.ok(b < 0 && Math.abs(dx) * (1 - b * b) > Math.abs(2 * b * dy), 'monotone arc')
      if (dx < 0) aboveAxis(p, q, b)
      else aboveAxis(rotate(p, 2), rotate(q, 2), b)
    } else if (dx === 0) {
      near(Math.abs(p[0]), side, 'vertical wall')
    } else {
      assert.ok(
        dx < 0 ? Math.min(p[1], q[1]) > 0 : Math.max(p[1], q[1]) < 0,
        'straight edge clearance',
      )
    }
  }
  checkArea(out, area)
  return vertices
}

test('neck control sub-tolerance half arcs keep a positive opening or explicitly refuse', async (t) => {
  const k = 0.25 - 2 ** -31
  const d = 1 - 2 ** -53
  const { halfChord, area } = controlReference(k, d)
  assert.ok(halfChord < tolerance, 'bisected endpoint arc is below the chord limit')
  const out = await allowRefusal(t, insetRoof(controlRoof(k), d))
  if (!out) return
  const vertices = checkOpen(out, area, 4 - d)
  for (const sign of [-1, 1]) {
    assert.ok(
      vertices.some(({ point: [x, y], bulge: b }, i) => {
        const [u] = vertices[(i + 1) % vertices.length].point
        return b < 0 && sign * y > 0 && x * u <= 0
      }),
      'a native arc crosses each side of the opening',
    )
  }
})

// Reflecting x and negating the outgoing bulge turns the roof into a CW hole.
// Check the signed result before mapping it back to the common CCW frame.
async function offsetOverlap(roof, base, turns, start, hole, area) {
  const rows = roofVertices(roof, base)
  const sign = hole ? -1 : 1
  const vertices = rows.map((_, i) => {
    const {
      point: [x, y],
      bulge,
    } = rows[(i + start) % rows.length]
    return { point: [...rotate([sign * x, y], turns), 0], bulge: sign * bulge }
  })
  const contours = [{ closed: true, vertices }]
  if (hole) {
    contours.unshift({
      closed: true,
      vertices: [-16, 16].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
    })
  }
  const out = await computePlanarContours({
    operation: 'offset',
    distance: -sign,
    tolerance,
    contours,
  })
  assert.equal(out.contours.length, hole ? 2 : 1, 'one intact channel and its optional frame')
  const channel = out.contours.find((ring) => ring.hole === hole)
  assert.ok(channel?.closed && sign * channel.area > 0, 'oriented closed channel')
  let channelArea = out.area
  if (hole) {
    const frame = out.contours.find((ring) => !ring.hole)
    const disk = Math.PI * 17 ** 2
    assert.ok(frame?.closed && frame.vertices.every((v) => v.bulge > 0), 'native circular frame')
    near(frame.area, disk, 'expanded frame', 2e-12)
    near(measuredArea(frame.vertices), disk, 'integrated frame', 2e-12)
    near(out.area, disk - area, 'net area outside the channel', 4e-12)
    channelArea = frame.area - out.area
  }
  const normalized = channel.vertices.map(({ point, bulge }) => {
    const [x, y] = rotate(point, 4 - turns)
    return { point: [sign * x, y, 0], bulge: sign * bulge }
  })
  const ring = { ...channel, hole: false, area: sign * channel.area, vertices: normalized }
  return { contours: [ring], area: channelArea }
}

// Each adjacent native arc must agree with its own finite source support
// at both endpoints and at the bulge midpoint. Rationalize the depth below
// the inset roof so the shallow circle never loses the tiny drop at the join.
function checkJoin(vertices, index, sign, high, x, k, r) {
  const n = vertices.length
  const [u, v] = vertices[index].point
  assert.ok(u > x - Math.sqrt(3) && u < Math.sqrt(1 + 2 * k), 'strictly inside the overlap')
  assert.ok(sign * v < high, 'intersection strictly below its inset roof')
  for (const [i, semi] of [
    [(index + n - 1) % n, sign > 0],
    [index, sign < 0],
  ]) {
    const { point: p, bulge: b } = vertices[i]
    const q = vertices[(i + 1) % n].point
    const dx = q[0] - p[0]
    const dy = q[1] - p[1]
    assert.ok(sign * dx < 0, 'ordered incoming and outgoing flanks')
    const mid = [(p[0] + q[0] + b * dy) / 2, (p[1] + q[1] - b * dx) / 2]
    for (const [a, y] of [p, mid, q]) {
      const depth = high - sign * y
      if (semi) {
        const t = (a - x) ** 2
        assert.ok(t < 4 && depth > -1, 'lower semicircle')
        near(depth, (3 - t) / (Math.sqrt(4 - t) + 1), 'semicircle support', 2e-14)
      } else {
        assert.ok(Math.abs(a) * (r - 1) < r, 'normal foot inside the shallow source arc')
        const expected = (1 + 2 * k - a * a) / (Math.sqrt(r * r - a * a) + r - k)
        near(depth, expected, 'shallow support', 2e-14)
      }
    }
  }
}

async function checkOverlap(opposed, hole, turns, start) {
  const x = 2.7320535
  const g = 2 ** -31
  const top = 2 + g
  const k = 0.0000031
  const roof = [
    [6, top, 0],
    [x + 1, top, -1],
    [x - 1, top, 0],
    [1, top, -k],
    [-1, top, 0],
    [-6, top, 0],
  ]
  // At the inset roof the squared half-width is w^2+2dwk. Forming
  // the large circle center first loses the sign of the overlap.
  const right = Math.sqrt(1 + 2 * k)
  const left = x - Math.sqrt(3)
  assert.ok(right - left > 4e-7, 'the two disks cover the whole intervening line')
  const r = 1 + (1 + k * k) / (2 * k)
  // Integrate the shallow cap without subtracting large sectors.
  // The omitted term is below 7e-18. Across the overlap the shallow
  // depth is below 3e-12, so double counting costs less than 2e-18.
  const removed = 2 * (k * right - right ** 3 / (6 * r) + sector(2, Math.sqrt(3)) - Math.sqrt(3))
  const area = opposed ? 2 * (10 * (1 + g) - removed) : 10 * (1 + 2 * g) - removed
  const out = await offsetOverlap(roof, opposed ? undefined : -1 - g, turns, start, hole, area)
  const vertices = checkOpen(out, area, 5)
  for (const sign of opposed ? [1, -1] : [1]) {
    const atJoin = vertices.filter(
      ({ point: [u, v] }) => u >= left - 2e-11 && u <= right + 2e-11 && sign * v > 0,
    )
    assert.equal(atJoin.length, 1, 'one arc-to-arc intersection without a residual ledge')
    const index = vertices.indexOf(atJoin[0])
    assert.ok(
      atJoin[0].bulge < 0 && vertices.at(index - 1).bulge < 0,
      'adjacent arcs meet directly',
    )
    checkJoin(vertices, index, sign, 1 + g, x, k, r)
  }
}

for (const opposed of [false, true]) {
  const label = `neck overlapping shallow and semicircular recesses ${opposed ? 'opposed' : 'flat'}`
  for (const hole of [false, true]) {
    for (const [turns, start] of [
      [0, 0],
      [0, 4],
      [1, 0],
      [2, 1],
      [3, 5],
    ]) {
      const variant = hole || turns || start ? ` hole=${hole} turns=${turns} start=${start}` : ''
      test(label + variant, () => checkOverlap(opposed, hole, turns, start))
    }
  }
}
