import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea, projection } from './identities.mjs'

const bridge = [
  [-11, -4],
  [-3, -4],
  [-3, -1],
  [3, -1],
  [3, -6],
  [15, -6],
  [15, 6],
  [3, 6],
  [3, 1],
  [-3, 1],
  [-3, 4],
  [-11, 4],
]

function ring(rows, reverse = false) {
  const vertices = rows.map(([x, y, b = 0], i) => ({
    point: [x, y, 0],
    bulge: reverse ? -(rows.at(i - 1)[2] ?? 0) : b,
  }))
  return { closed: true, vertices: reverse ? vertices.reverse() : vertices }
}

function source(rows, sign) {
  if (sign < 0) return [ring(rows)]
  const frame = ring([
    [-20, -15],
    [20, -15],
    [20, 15],
    [-20, 15],
  ])
  return [frame, ring(rows, true)]
}

const offset = (contours, distance, tolerance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })
const refeed = (out) => out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
const previous = 1 - 2 ** -53

// Lift the actual binary64 coordinates and bulges before any arithmetic.
// BigInt conversion fails if the grid cannot represent a value exactly.
const unit = 1n << 128n
const lift = (x) => BigInt(x * Number(unit))
const square = (x) => x * x
const abs = (x) => (x < 0n ? -x : x)

// A minor arc is a positive-weight rational quadratic. Its middle control
// point is (A+B)/2 - b*perp(B-A)/(1-b²). Bounding all three controls
// proves the full arc lies in the strip, including any interior extrema.
// At inset 1 the only possible centers have y=0, hence no positive area.
function proveExtinction({ vertices }) {
  for (const [i, { point, bulge }] of vertices.entries()) {
    const next = vertices[(i + 1) % vertices.length].point
    const y = lift(point[1])
    assert.ok(abs(y) <= unit, 'endpoint outside the height-two strip')
    if (!bulge) continue
    const b = lift(bulge)
    const weight = square(unit) - square(b)
    assert.ok(weight > 0n, 'minor arc required')
    const dx = lift(next[0]) - lift(point[0])
    const controlY = (y + lift(next[1])) * weight - 2n * b * unit * dx
    assert.ok(abs(controlY) <= 2n * unit * weight, 'arc control outside the strip')
  }
}

// At nextDown(1) the left room still contains a strictly larger disk.
// Test the witness against all returned supports, including the slightly
// tilted bottom edge. Its side on every chord establishes winding since
// the witness is also outside each circular segment's supporting disk.
function proveSurvival({ vertices }, sign) {
  const d2 = square(lift(previous))
  for (const [i, { point, bulge }] of vertices.entries()) {
    const next = vertices[(i + 1) % vertices.length].point
    const dx = lift(next[0]) - lift(point[0])
    const dy = lift(next[1]) - lift(point[1])
    const x = lift(-111 / 16) - lift(point[0])
    const y = lift(15 * 2 ** -57) - lift(point[1])
    const side = BigInt(-sign) * (dx * y - dy * x)
    const length2 = square(dx) + square(dy)
    assert.ok(side > 0n, 'witness must be inside the chord polygon')
    if (!bulge) {
      assert.ok(square(side) > d2 * length2, 'strict line clearance')
      continue
    }
    // For b=|bulge| compare 2b*(power-d²) with d*(1+b²)*chord.
    const b = lift(sign * bulge)
    assert.ok(b > 0n && b < unit, 'inward minor arc')
    const u = 2n * b * unit * (x * (x - dx) + y * (y - dy) - d2) + (square(unit) - square(b)) * side
    assert.ok(
      u > 0n && square(u) > d2 * length2 * square(square(unit) + square(b)),
      'strict arc clearance',
    )
  }
}

function checkArea(ring, expected, eps) {
  const limit = Math.min(eps, Math.abs(expected) * 1e-6)
  for (const area of [ring.area, measuredArea(ring.vertices)]) {
    assert.ok(Math.abs(area - expected) <= limit, `signed area ${area} vs ${expected}`)
  }
}

// For y >= 0 the protrusion beyond the inset square has width
// r - sqrt(r²-(1-y)²). Integrate both halves between y=0 and min(1,h).
function checkRoom(room, side, r, sign, eps) {
  const h = (side > 0 ? 6 : 4) - r
  const lo = Math.max(0, 1 - h)
  const primitive = (u) => 2 * r * u - u * Math.sqrt(r * r - u * u) - r * r * Math.asin(u / r)
  const area = -sign * (4 * h * h + primitive(1) - primitive(lo))
  checkArea(room, area, eps)
  const tip = 3 + Math.sqrt(r * r - 1)
  const back = (side > 0 ? 15 : 11) - r
  const span = (x, y) => projection(room.vertices, 0, x, y)
  assert.ok(Math.abs(span(side, 0) - back) <= eps, 'back wall')
  assert.ok(Math.abs(span(-side, 0) + tip) <= eps, 'intersection of the two expanding arcs')
  for (const y of [-1, 1]) assert.ok(Math.abs(span(0, y) - h) <= eps, 'inset horizontal edge')
  let arcLength = 0
  for (const [i, { point, bulge }] of room.vertices.entries()) {
    const next = room.vertices[(i + 1) % room.vertices.length].point
    const chord = Math.hypot(next[0] - point[0], next[1] - point[1])
    assert.ok(chord > eps, 'short output edge')
    if (!bulge) continue
    assert.equal(Math.sign(bulge), sign, 'arc orientation')
    const cy = Math.sign(point[1] + next[1])
    for (const [x, y] of [point, next]) {
      assert.ok(Math.abs(Math.hypot(x - side * 3, y - cy) - r) <= eps, 'bridge arc support')
    }
    const radius = (chord * (1 + bulge * bulge)) / (4 * Math.abs(bulge))
    arcLength += radius * 4 * Math.abs(Math.atan(bulge))
  }
  const expected = 2 * r * (Math.asin(1 / r) - Math.asin(lo / r))
  assert.ok(Math.abs(arcLength - expected) <= eps, 'native arc length')
  return area
}

const frameArea = (r) => 1200 + 140 * r + Math.PI * r * r

function rooms(out, sign, r, eps) {
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(out.receipt.backendTolerance, eps)
  assert.ok(out.contours.every((c) => c.closed))
  const holes = sign > 0
  const frame = out.contours.filter((c) => c.hole !== holes)
  assert.equal(frame.length, Number(holes), 'frame count')
  if (holes) checkArea(frame[0], frameArea(r), eps)
  return out.contours.filter((c) => c.hole === holes)
}

function checkBridge(out, sign, r, eps) {
  const parts = rooms(out, sign, r, eps)
  assert.equal(parts.length, r < 4 ? 2 : 1, 'surviving rooms')
  let total = sign > 0 ? frameArea(r) : 0
  for (const side of r < 4 ? [-1, 1] : [1]) {
    const room = parts.find((c) => c.vertices.every((v) => side * v.point[0] > 0))
    assert.ok(room, `missing room on side ${side}`)
    total += checkRoom(room, side, r, sign, eps)
  }
  assert.ok(Math.abs(out.area - total) <= eps, 'total filled area')
  return parts.find((c) => c.vertices[0].point[0] < 0)
}

async function atThree(sign, eps) {
  const first = await offset(source(bridge, sign), sign * 1.25, eps)
  checkBridge(first, sign, 1.25, eps)
  const second = await offset(refeed(first), sign * 1.75, eps)
  const left = checkBridge(second, sign, 3, eps)
  proveExtinction(left)
  return { contours: refeed(second), left }
}

for (const sign of [-1, 1]) {
  for (const eps of [1e-7, 1e-9]) {
    const label = `bridge extinction ${sign < 0 ? 'erode' : 'dilate'} eps=${eps}`
    test(`${label} direct 4`, async () => {
      checkBridge(await offset(source(bridge, sign), sign * 4, eps), sign, 4, eps)
    })

    test(`${label} right room alone from 3 to 4`, async () => {
      const { contours, left } = await atThree(sign, eps)
      const withoutLeft = contours.filter((c) => c.vertices !== left.vertices)
      checkBridge(await offset(withoutLeft, sign, eps), sign, 4, eps)
    })

    for (const step of [1 - 2 ** -20, 1]) {
      test(`${label} refeed 1.25, 3, ${3 + step}`, async () => {
        const { contours } = await atThree(sign, eps)
        checkBridge(await offset(contours, sign * step, eps), sign, 3 + step, eps)
      })
    }

    test(`${label} refeed nextDown(1) cannot silently erase the left room`, async (t) => {
      const { contours, left } = await atThree(sign, eps)
      proveSurvival(left, sign)
      // Adding the step to 3 would round to 4. The remaining height is at
      // most 2^-52. Only this case allows an explicit writeback refusal.
      assert.ok(2 * (1 - previous) < eps)
      let out
      try {
        out = await offset(contours, sign * previous, eps)
      } catch (error) {
        assert.equal(error.name, 'KJValidationError')
        assert.deepEqual(error.details, { status: 'refused', code: 'validation_failed' })
        assert.match(
          error.message,
          /^Contour operation refused: World writeback (collapsed a boundary edge|produced a backtracking edge)$/,
        )
        t.diagnostic(error.message)
        return
      }
      const parts = rooms(out, sign, 4, eps)
      assert.equal(parts.length, 2, 'both rooms still have positive area')
      const tiny = parts.find((c) => c.vertices.every((v) => v.point[0] < 0))
      assert.ok(tiny && -sign * tiny.area > 0, 'missing surviving left room')
      assert.ok(
        tiny.vertices.every((v) => Math.abs(v.point[1]) <= eps),
        'thin strip location',
      )
      checkRoom(
        parts.find((c) => c !== tiny),
        1,
        4,
        sign,
        eps,
      )
    })

    for (const rise of [0, 2 ** -51, 2 ** -30]) {
      test(`${label} four vertices, bottom rise=${rise}`, async () => {
        const quad = [
          [0, 1],
          [0, -1 + rise],
          [3, -1, -0.125],
          [3, 1],
        ]
        const contours = source(quad, sign)
        proveExtinction(contours.at(-1))
        const out = await offset(contours, sign, eps)
        assert.equal(rooms(out, sign, 1, eps).length, 0, 'quadrilateral must vanish')
        assert.ok(Math.abs(out.area - (sign > 0 ? frameArea(1) : 0)) <= eps)
      })
    }
  }
}

// A translated shoelace sum can flip this ring's winding. The vertex box
// has height 2d, but the lower semicircle extends well beyond that box.
function proveSemicircleSurvival({ vertices }, reverse, d, eps) {
  // Read the actual input in clockwise order, starting at the left tip.
  const first = vertices.findIndex(({ point }) => point[0] < 0)
  const cw = [0, 1, 2, 3].map((i) => vertices[(first + 4 + (reverse ? -i : i)) % 4])
  assert.equal(vertices.filter((v) => v.bulge).length, 1)
  assert.equal(cw[reverse ? 3 : 2].bulge, reverse ? 1 : -1)
  const [[ax, ay], [bx, by], [rx, ry], [lx, ly]] = cw.map(({ point }) => point.map(lift))
  assert.ok(ax < lx && lx < rx && rx < bx && ly === ry)
  assert.equal(by - ay, 2n * lift(d))

  // AB lies strictly above both ends of the diameter. The other two
  // lines are outside its open x interval, so the whole half-disk is filled.
  for (const x of [lx, rx]) {
    assert.ok((bx - ax) * (ly - ay) < (by - ay) * (x - ax), 'diameter below AB')
  }
  // The inscribed disk has radius (rx-lx)/4. After erosion its radius
  // still exceeds two tolerances, proving strictly positive residual area.
  assert.ok(rx - lx - 4n * lift(d) > 8n * lift(eps), 'surviving disk')
}

for (const reverse of [false, true]) {
  for (let start = 0; start < 4; start++) {
    test(`bridge extinction semicircle ${reverse ? 'CCW' : 'CW'} start=${start}`, async (t) => {
      const m = 2 ** 29
      const u = 2 ** -28
      const d = 7 * 2 ** -32
      const y = 9 * 2 ** -86
      const eps = 1e-9
      const rows = [
        [-m, -d],
        [m, d],
        [15 * u, y, -1],
        [11 * u, y],
      ]
      const contour = ring(rows, reverse)
      const first = reverse ? 3 - start : start
      const { vertices } = contour
      contour.vertices = vertices.slice(first).concat(vertices.slice(0, first))
      proveSemicircleSurvival(contour, reverse, d, eps)

      let out
      try {
        out = await offset([contour], -d, eps)
      } catch (error) {
        assert.equal(error.name, 'KJValidationError')
        assert.equal(error.details?.status, 'refused')
        assert.match(error.message, /^Contour operation refused: .+/)
        t.diagnostic(error.message)
        return
      }
      assert.ok(out.area > 0, 'erosion silently erased the inscribed disk')
      assert.ok(
        out.contours.some((c) => c.closed && !c.hole && c.area > 0 && measuredArea(c.vertices) > 0),
        'missing positive-area exterior',
      )
    })
  }
}
