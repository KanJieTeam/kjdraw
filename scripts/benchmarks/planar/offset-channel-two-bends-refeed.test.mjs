import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const slack = 2 ** -46 // 16 coordinate ULPs at scale 4, only for writeback comparisons
const bends = [1 / 16, 2 ** -25]
const ring = (rows) => ({
  closed: true,
  vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
})

function source(low, high, hole) {
  const lower = [-3, -4 + low]
  const upper = [-3, 4 - high]
  if (!hole) return [ring([[-4.5, -4], lower, [0, -4, -0.5], [0, 4], upper, [-4.5, 4]])]
  return [
    ring([
      [-16, 0, 1],
      [16, 0, 1],
    ]),
    ring([[0, 4, 0.5], [0, -4], lower, [-4.5, -4], [-4.5, 4], upper]),
  ]
}

function faces({ contours }, hole, depth) {
  const channels = contours.filter((c) => c.hole === hole)
  assert.equal(contours.length, channels.length + Number(hole), 'frame count')
  if (hole) {
    const frame = contours.find((c) => !c.hole)
    assert.ok(frame.closed && Math.abs(frame.area - Math.PI * (16 + depth) ** 2) < 1e-10)
  }
  return channels.map(({ closed, area, vertices }) => {
    assert.ok(closed && (hole ? area < 0 : area > 0), 'channel orientation')
    // Even a split main arc has |bulge| > 0.1. Both reflex joins are smaller.
    const arcs = vertices.filter((v) => Math.abs(v.bulge) > 0.1)
    assert.equal(arcs.length, 1, 'one main arc per face')
    const [arc] = arcs
    const end = vertices[(vertices.indexOf(arc) + 1) % vertices.length]
    const [a, b] = hole ? [end.point, arc.point] : [arc.point, end.point]
    const k = hole ? arc.bulge : -arc.bulge
    assert.ok(
      k > 0 && (1 - k * k) * (b[1] - a[1]) > 2 * k * Math.abs(b[0] - a[0]),
      'clockwise y-monotone main arc read bottom to top',
    )
    return { a, b, k, vertices }
  })
}

// Lift the returned binary64 coordinates and bulge before taking differences.
const scale = 1n << 160n
const lift = (x) => BigInt(x * Number(scale))
const abs = (x) => (x < 0n ? -x : x)

function throat({ a, b, k, vertices }, depth, step) {
  const wall = vertices.find(({ point: [x, y], bulge }, i) => {
    const [u, v] = vertices[(i + 1) % vertices.length].point
    return bulge === 0 && x === u && Math.min(y, v) < -2 && Math.max(y, v) > 2
  })
  assert.ok(wall && a[1] < -2 && b[1] > 2, 'arc and vertical wall span the throat')
  const x = wall.point[0]
  assert.ok(Math.abs(x - (depth - 4.5)) <= tolerance, 'wall position')

  // For bulge -k, C = (A+B)/2 + (1-k²)/(4k) * (dy,-dx).
  // Keep the actual center shift from unequal bends, even below a coordinate ULP.
  const [ax, ay, bx, by, K] = [a[0], a[1], b[0], b[1], k].map(lift)
  const q = 4n * K * scale
  const den = q * scale
  const factor = scale ** 2n - K ** 2n
  const cx = (q * (ax + bx)) / 2n + factor * (by - ay)
  const cy = (q * (ay + by)) / 2n - factor * (bx - ax)
  const r2 = (cx - q * ax) ** 2n + (cy - q * ay) ** 2n
  const radius = Math.sqrt(Number(r2)) / Number(den)
  assert.ok(abs(cx - 3n * den) < q * lift(tolerance) && abs(cy) < q * lift(tolerance), 'arc center')
  assert.ok(Math.abs(radius - (5 + depth)) < tolerance, 'arc radius')

  // H is the returned center-to-wall distance. Sign H-R-2d exactly.
  const h = cx - q * lift(x)
  const d = q * lift(step)
  const z = h - 2n * d
  assert.ok(z > 0n && h * h > r2, 'written throat must be strictly open')
  const sign = z * z - r2
  const opening = Number(sign) / Number(den * den) / (Number(z) / Number(den) + radius)

  // Compare t² with (R+d)²-(H-d)² without rounding the radius.
  function compareHalfGap(t) {
    const lhs = t * t + h * z - r2
    return lhs < 0n ? lhs : lhs * lhs - 4n * d * d * r2
  }
  return { sign, opening, compareHalfGap, cy, q, wallX: x + step }
}

function checkResult(parts, { sign, opening, compareHalfGap, cy, q, wallX }, depth) {
  assert.equal(parts.length, sign > 0n ? 1 : 2, `signed throat opening ${opening}`)
  if (sign > 0n) {
    const written = throat(parts[0], depth, 0)
    assert.ok(Math.abs(written.opening - opening) <= slack, 'written opening')
    return
  }

  const [lower, upper] = parts.sort((p, r) => p.a[1] - r.a[1])
  const lo = lower.b
  const hi = upper.a
  assert.ok(lower.a[1] < -2 && upper.b[1] > 2)
  assert.ok(
    lower.vertices.every((v) => v.point[1] <= lo[1]) &&
      upper.vertices.every((v) => v.point[1] >= hi[1]),
    'arc tips bound the gap',
  )
  for (const tip of [lo, hi]) assert.ok(Math.abs(tip[0] - wallX) <= slack, 'tip on shifted wall')
  const low = q * lift(lo[1])
  const high = q * lift(hi[1])
  const error = q * lift(slack)
  assert.ok(abs(high + low - 2n * cy) <= 2n * error, 'midpoint of the two tips')
  if (sign === 0n) return assert.deepEqual(lo, hi, 'shared tangent point')
  assert.ok(high > low, `expected strict separation for opening ${opening}, got ${hi[1] - lo[1]}`)
  const half = (high - low) / 2n
  assert.ok(
    (half <= error || compareHalfGap(half - error) <= 0n) && compareHalfGap(half + error) >= 0n,
    `wrong separation ${hi[1] - lo[1]} for opening ${opening}`,
  )
}

for (const low of bends) {
  for (const high of bends) {
    for (const first of [0.25, 0.625, 1]) {
      for (const hole of [false, true]) {
        const label = hole ? 'shrink hole' : 'inset'
        for (const ulp of [-1, 0, 1]) {
          const depth = 1.25 + ulp * 2 ** -52
          const step = depth - first
          test(`two bends ${label} low=${low} high=${high} first=${first} total=${depth}`, async () => {
            const offset = (contours, d) =>
              computePlanarContours({
                operation: 'offset',
                contours,
                distance: hole ? d : -d,
                tolerance,
              })
            const out = await offset(source(low, high, hole), first)
            const initial = faces(out, hole, first)
            assert.equal(initial.length, 1, 'connected after first offset')
            const target = throat(initial[0], first, step)
            const feed = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
            const result = await offset(feed, step)
            checkResult(faces(result, hole, depth), target, depth)
          })
        }
      }
    }
  }
}

for (const low of bends) {
  for (const high of bends) {
    for (const hole of [false, true]) {
      const label = hole ? 'shrink hole' : 'inset'
      for (const ulp of [-1, 0, 1]) {
        const depth = 1.25 + ulp * 2 ** -52
        test(`two bends ${label} low=${low} high=${high} first=0.25+0.375 total=${depth}`, async () => {
          const offset = (contours, d) =>
            computePlanarContours({
              operation: 'offset',
              contours,
              distance: hole ? d : -d,
              tolerance,
            })
          const feed = ({ contours }) =>
            contours.map(({ closed, vertices }) => ({ closed, vertices }))
          const first = await offset(source(low, high, hole), 0.25)
          const initial = faces(first, hole, 0.25)
          assert.equal(initial.length, 1, 'connected after first offset')
          const middle = throat(initial[0], 0.25, 0.375)
          const second = await offset(feed(first), 0.375)
          const written = faces(second, hole, 0.625)
          checkResult(written, middle, 0.625)

          // The second writeback can shift the critical depth across a tested ULP.
          const step = depth - 0.625
          const target = throat(written[0], 0.625, step)
          const result = await offset(feed(second), step)
          checkResult(faces(result, hole, depth), target, depth)
        })
      }
    }
  }
}

// Reflect the lower flank into the upper half-plane. Walk from the main
// arc to the wall. The normal feet bound the finite radius-d fillet.
// These flank events are far from critical, unlike the main arc/wall gap.
function checkFlank({ a, b, vertices }, hole, side, x, d) {
  const dip = 1 / 16
  const wall = d - 4.5
  const m = dip / -x
  const leftAngle = -Math.atan(dip / (4.5 + x))
  const rightAngle = Math.atan(m)
  const left = x + d * Math.sin(leftAngle)
  const right = x + d * Math.sin(rightAngle)
  const full = wall < left
  const survives = wall < right
  assert.equal(full, d === 0.625, 'wall consumes the outer flank only on refeed')
  assert.equal(survives, full || x === -3.21875, 'wall crosses the right normal foot')

  const line = (u) => 4 + m * u - d * Math.hypot(1, m)
  const hit = side > 0 ? b : a
  assert.ok(
    hit[0] > Math.max(wall, right) && hit[0] < 0,
    'finite flank meets the left circle branch',
  )
  const profile = [[hit[0], line(hit[0]), 0]]
  if (survives) {
    const angle = full ? leftAngle : Math.asin((wall - x) / d)
    const bulge = -Math.tan((rightAngle - angle) / 4)
    profile.push([right, line(right), bulge])
    profile.push([full ? left : wall, 4 - dip - d * Math.cos(angle), 0])
    if (full)
      profile.push([wall, 4 + (wall + 4.5) * Math.tan(leftAngle) - d / Math.cos(leftAngle), 0])
  } else {
    profile.push([wall, line(wall), 0])
  }

  const start = vertices.findIndex((v) => v.point === hit)
  const dir = hole ? -side : side
  for (const [j, [u, v, bulge]] of profile.entries()) {
    const i = (start + dir * j + vertices.length) % vertices.length
    const [px, py] = vertices[i].point
    assert.ok(Math.hypot(px - u, side * py - v) < 2e-12, `flank ${side} vertex ${j}`)
    const k = vertices.at(dir > 0 ? i : i - 1).bulge
    if (bulge === 0) assert.equal(Math.abs(k), 0, 'straight flank or wall')
    else assert.ok(Math.abs((hole ? -k : k) - bulge) < slack, 'remaining fillet sweep')
    if (j === profile.length - 1) {
      const next = vertices[(i + dir + vertices.length) % vertices.length].point
      assert.equal(next[0], px, 'vertical wall')
    }
  }
  return { count: profile.length, survives }
}

function checkTrimShape(parts, hole, lowX, highX, d) {
  // checkResult orders split faces from bottom to top.
  for (const [i, part] of parts.entries()) {
    const { a, b, k, vertices } = part
    const ends = []
    if (i === 0) ends.push(checkFlank(part, hole, -1, lowX, d))
    if (i === parts.length - 1) ends.push(checkFlank(part, hole, 1, highX, d))
    const fillets = vertices.filter((v) => v.bulge !== 0 && Math.abs(v.bulge) <= 0.1)
    assert.equal(fillets.length, ends.filter((end) => end.survives).length, 'native fillet count')
    const count = ends.reduce((sum, end) => sum + end.count, 0)
    assert.equal(vertices.length, count + Number(parts.length === 2), 'flanks and split tip')

    const radius = 5 + d
    for (const [x, y] of [a, b]) {
      assert.ok(Math.abs(Math.hypot(x - 3, y) - radius) < 2e-12, 'main arc endpoint')
    }
    const sweep = Math.asin(b[1] / radius) - Math.asin(a[1] / radius)
    assert.ok(Math.abs(k - Math.tan(sweep / 4)) < slack, 'main arc sweep')
    if (parts.length === 2) {
      // The vertical wall from the tip must immediately leave the returned
      // disk. Determine the sign of 4k(Cy - tipY) before rounding Cy.
      const [ax, ay, bx, by, K] = [a[0], a[1], b[0], b[1], k].map(lift)
      const tipY = i === 0 ? by : ay
      const delta = 2n * K * scale * (ay + by - 2n * tipY) - (scale ** 2n - K ** 2n) * (bx - ax)
      assert.ok(i === 0 ? delta >= 0n : delta <= 0n, 'wall re-enters the main arc at the tip')
    }
  }
}

const bendXs = [-3.21875, -3.375]
for (const lowX of bendXs) {
  for (const highX of bendXs) {
    for (const hole of [false, true]) {
      for (const ulp of [-1, 0, 1]) {
        const depth = 1.25 + ulp * 2 ** -52
        test(`wall trim refeed lowX=${lowX} highX=${highX} hole=${hole} total=${depth}`, async () => {
          const offset = (contours, d) =>
            computePlanarContours({
              operation: 'offset',
              contours,
              distance: hole ? d : -d,
              tolerance,
            })
          const contours = source(1 / 16, 1 / 16, hole)
          for (const { point } of contours.at(-1).vertices) {
            if (point[0] === -3) point[0] = point[1] < 0 ? lowX : highX
          }
          const first = await offset(contours, 0.625)
          const initial = faces(first, hole, 0.625)
          assert.equal(initial.length, 1, 'connected before wall trim')
          checkTrimShape(initial, hole, lowX, highX, 0.625)
          const step = depth - 0.625
          const target = throat(initial[0], 0.625, step)
          const feed = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
          const parts = faces(await offset(feed, step), hole, depth)
          checkResult(parts, target, depth)
          checkTrimShape(parts, hole, lowX, highX, depth)
        })
      }
    }
  }
}

// Quarter turns use only sign changes and coordinate swaps. Keep the
// original point so the tie is checked on the SDK's actual world axis.
function quarterTurn([x, y, z], turns) {
  const [u, v] = [
    [x, y],
    [-y, x],
    [-x, -y],
    [y, -x],
  ][turns % 4]
  return [u, v, z]
}

function wallCoordinates({ vertices }, axis) {
  // Locate the entire straight span without assuming its ends already agree.
  const i = vertices.findIndex(({ point, bulge }, j) => {
    const next = vertices[(j + 1) % vertices.length].point
    return bulge === 0 && Math.abs(point[1] - next[1]) > 2
  })
  assert.ok(i >= 0, 'full straight wall')
  return [vertices[i].world[axis], vertices[(i + 1) % vertices.length].world[axis]]
}

for (const turns of [0, 1, 2, 3]) {
  for (const lowX of bendXs) {
    const highX = lowX === -3.375 ? -3.21875 : -3.375
    test(`hole wall ties to even rotation=${90 * turns} lowX=${lowX} highX=${highX}`, async () => {
      const contours = source(1 / 16, 1 / 16, true)
      for (const ring of contours) {
        for (const v of ring.vertices) {
          if (v.point[0] === -3) v.point[0] = v.point[1] < 0 ? lowX : highX
          v.point = quarterTurn(v.point, turns)
        }
      }
      const offset = (contours, distance) =>
        computePlanarContours({ operation: 'offset', contours, distance, tolerance })
      const local = (out, depth) => {
        const contours = out.contours.map((c) => ({
          ...c,
          vertices: c.vertices.map(({ point, bulge }) => ({
            point: quarterTurn(point, 4 - turns),
            world: point,
            bulge,
          })),
        }))
        return faces({ contours }, true, depth)
      }

      const first = await offset(contours, 0.625)
      const initial = local(first, 0.625)
      assert.equal(initial.length, 1)
      const depth = 1.25 + 2 ** -52
      const step = depth - 0.625
      const target = throat(initial[0], 0.625, step)
      const axis = turns % 2
      const direction = turns < 2 ? 1 : -1
      const [start, end] = wallCoordinates(initial[0], axis)
      assert.equal(start, end, 'common first-step wall coordinate')

      // In [2,4) one ULP is 2^-51. Add before rounding to prove a midpoint
      // with the even candidate on the side farther from zero.
      const ideal = lift(start) + lift(direction * step)
      const even = -direction * 3.25
      const ulp = lift(2 ** -51)
      assert.equal(2n * (ideal - lift(even)), BigInt(direction) * ulp, 'exact half ULP')
      assert.equal(lift(even) % (2n * ulp), 0n, 'even significand')

      const feed = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      const parts = local(await offset(feed, step), depth)
      checkResult(parts, target, depth)
      // The lower and upper ends share a wall if the returned throat stays open.
      const gone = parts.at(lowX === -3.375 ? 0 : -1)
      const [a, b] = wallCoordinates(gone, axis)
      assert.equal(a, b, 'same coordinate at both ends of the wall after fillet loss')
      assert.equal(a, even, 'whole wall rounds to the even coordinate')
      checkTrimShape(parts, true, lowX, highX, depth)
    })
  }
}
