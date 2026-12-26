import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  computePlanarContours,
  computePlanarContourSequence,
} from '../../../packages/kjdraw-sdk/src/planar-contours.js'

// Continuous insets of the original supports. A sequence passes rounded
// vertices to the next step, so these areas and positions can drift.
const trapezoid = {
  name: 'trapezoid',
  points: [
    [0, 0],
    [500, 525],
    [-127, 161],
    [-147, 140],
  ],
  extinction: 90.625,
  inset(d) {
    // In the (20,21)/29 frame, the sloping side is 7x + 24y = 5075.
    // Its inward parallel meets the left side below the top after d=25.375.
    const world = (x, y) => [(20 * x - 21 * y) / 29, (21 * x + 20 * y) / 29]
    const bottom = 725 - 8 * d
    const top = 29 - (8 * d) / 7
    const corners = [world(d, d), world(d + bottom, d)]
    if (d < 25.375) {
      corners.push(world(d + top, 203 - d), world(d, 203 - d))
      return { corners, area: ((bottom + top) * (203 - 2 * d)) / 2 }
    }
    const height = (7 * bottom) / 24
    corners.push(world(d, d + height))
    return { corners, area: (bottom * height) / 2 }
  },
}

// Integer similarities keep the supports and their separation exact.
// In local units the 3-4-5 cut disappears at 6. The parallel sides meet
// at 8, where the surviving center segment has no filled area.
function chamfered(name, a, b, width) {
  const scale = Math.sqrt(a * a + b * b)
  assert.ok(Number.isInteger(scale))
  const world = (x, y) => [a * x - b * y, b * x + a * y]
  return {
    name,
    points: [world(0, 0), world(width, 0), world(width, 12), world(width - 3, 16), world(0, 16)],
    center: world(width / 2, 8),
    extinction: 8 * scale,
    inset(d) {
      assert.ok(d >= 6 * scale)
      const left = d / scale
      const right = width - left
      const top = 16 - left
      return {
        corners: [world(left, left), world(right, left), world(right, top), world(left, top)],
        area: (width * scale - 2 * d) * (16 * scale - 2 * d),
      }
    },
  }
}

// Positive offsets erode the clockwise copy inside a growing exterior.
function asHole(shape) {
  const pad = 2 * shape.extinction
  const xs = shape.points.map(([x]) => x)
  const ys = shape.points.map(([, y]) => y)
  const l = Math.min(...xs) - pad,
    r = Math.max(...xs) + pad
  const b = Math.min(...ys) - pad,
    t = Math.max(...ys) + pad
  const frame = {
    points: [
      [l, b],
      [r, b],
      [r, t],
      [l, t],
    ],
    width: r - l,
    height: t - b,
  }
  return { ...shape, name: shape.name + '/dilate-hole', frame }
}

// All returned binary64 coordinates in these fixtures fit this grid.
// Sum exact determinants and round once, after cancellation.
function exactArea(vertices, center, tolerance) {
  const scale = 2 ** 96
  const lift = (x) => BigInt(x * scale)
  const anchor = center?.map(lift)
  const points = vertices.map(({ point: [x, y, z], bulge = 0 }) => {
    assert.equal(z, 0)
    assert.equal(bulge, 0, 'straight inset')
    return [lift(x), lift(y)]
  })
  let twice = 0n
  for (const [i, [x, y]] of points.entries()) {
    const [u, v] = points[(i + 1) % points.length]
    const [a, b] = points[(i + 2) % points.length]
    assert.ok((u - x) * (b - y) > (v - y) * (a - x), 'strict CCW turn')
    if (anchor) {
      // The returned rectangle must contain a disk of radius tolerance
      // about its original center, even after intermediate rounding.
      const cross = (u - x) * (anchor[1] - y) - (v - y) * (anchor[0] - x)
      const length2 = (u - x) ** 2n + (v - y) ** 2n
      assert.ok(cross > 0n && cross ** 2n > lift(tolerance) ** 2n * length2, 'center clearance')
    }
    twice += x * v - y * u
  }
  assert.ok(twice > 0n, 'positive signed area')
  return Number(twice) / (2 * scale ** 2)
}

// Minimize the maximum vertex error over cyclic starts, preserving winding.
function vertexError(vertices, corners) {
  return Math.min(
    ...vertices.map((_, start) =>
      Math.max(
        ...corners.map(([x, y], i) => {
          const [u, v] = vertices[(start + i) % vertices.length].point
          return Math.hypot(x - u, y - v)
        }),
      ),
    ),
  )
}

function count(shape, d) {
  return Number(!!shape.frame) + Number(d < shape.extinction)
}

function checkFrame(contours, { width, height }, d) {
  const exteriors = contours.filter((c) => !c.hole)
  assert.equal(exteriors.length, 1, 'surviving frame')
  const [outer] = exteriors
  assert.equal(outer.closed, true)
  // Four strips and four quarter disks surround the original frame.
  const expected = width * height + 2 * (width + height) * d + Math.PI * d * d
  assert.ok(Math.abs(outer.area - expected) <= 8 * Number.EPSILON * expected, 'expanded frame area')
  return outer.area
}

function check(t, { contours, area, receipt }, shape, d, tolerance) {
  const hole = !!shape.frame
  const targets = contours.filter((c) => c.hole === hole)
  const survives = d < shape.extinction
  const expected = survives ? shape.inset(d) : null
  if (survives && targets.length === 0) {
    t.diagnostic(
      `lost ring at gap=${shape.extinction - d} sides=${expected.corners.length} continuous=${expected.area}`,
    )
  }
  assert.equal(targets.length, Number(survives), `shrinking ring count at d=${d}`)
  assert.equal(contours.length, count(shape, d), `ring count at d=${d}`)
  assert.equal(receipt.resultCount, contours.length)
  const frameArea = hole ? checkFrame(contours, shape.frame, d) : 0
  if (!survives) {
    assert.equal(area, frameArea)
    return
  }
  const { corners, area: continuous } = expected
  const [ring] = targets
  assert.equal(ring.closed, true)
  assert.equal(ring.vertices.length, corners.length, 'surviving sides')
  const vertices = hole ? ring.vertices.toReversed() : ring.vertices
  const emitted = exactArea(vertices, shape.center, tolerance)
  const signed = hole ? -emitted : emitted
  const drift = vertexError(vertices, corners)
  t.diagnostic(
    `d=${d} continuous=${continuous} shoelace=${emitted} reportDelta=${ring.area - signed} ` +
      `areaDrift=${emitted - continuous} maxVertexError=${drift}`,
  )
  assert.deepEqual(
    [ring.area, area],
    [signed, frameArea + signed],
    'ring and filled areas from returned vertices',
  )
}

function regression(shape, label, distances, tolerance = 1e-7) {
  test(`offset exhausted sides ${shape.name}/${label} eps=${tolerance}`, async (t) => {
    const ring = (points) => ({
      closed: true,
      vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
    })
    const initial = shape.frame
      ? [ring(shape.frame.points), ring(shape.points.toReversed())]
      : [ring(shape.points)]
    const sign = shape.frame ? 1 : -1
    const steps = distances.map((d, i) => ({
      operation: 'offset',
      distance: sign * (d - (distances[i - 1] ?? 0)),
    }))
    const request =
      steps.length === 1
        ? computePlanarContours({ contours: initial, ...steps[0], tolerance })
        : computePlanarContourSequence({ initial, steps, tolerance })
    const result = await request.catch((error) => {
      const detail = error.details?.diagnostic ?? error.details
      if (detail?.status === 'refused') t.diagnostic(`refused ${detail.code} ${error.message}`)
      throw error
    })
    check(t, result.geometry ?? result, shape, distances.at(-1), tolerance)
    if (result.steps) {
      assert.deepEqual(
        result.steps.map((s) => s.resultCount),
        distances.map((d) => count(shape, d)),
      )
    }
  })
}

// Separate prefix tests prevent an early area discrepancy from masking
// a lost ring in the next step. All path distances below are cumulative.
function controls(shape, first) {
  const end = shape.extinction
  regression(shape, 'first', [first])
  for (const tolerance of [1e-7, 1e-9]) {
    const near = end - 2 ** -22
    regression(shape, 'direct', [near], tolerance)
    regression(shape, 'chain', [first, near], tolerance)
  }
  regression(shape, 'chain at extinction', [first, end])
}
controls(trapezoid, 14.5)
regression(trapezoid, 'first past short side', [29])
regression(trapezoid, 'chain from triangle', [29, 90.625 - 2 ** -22])
for (const k of [21, 23]) {
  regression(trapezoid, `chain gap 2^-${k}`, [14.5, 90.625 - 2 ** -k])
}

for (const rectangle of [
  chamfered('chamfer', 3, 4, 16384),
  chamfered('chamfer 3:4', 3, 4, 64),
  chamfered('chamfer 5:12', 5, 12, 128),
  chamfered('chamfer axis', 1, 0, 64),
]) {
  for (const shape of [rectangle, asHole(rectangle)]) {
    const end = shape.extinction
    const first = (end * 7) / 8
    controls(shape, first)
    regression(shape, 'direct at extinction', [end])
    const past = end + 2 ** -22
    regression(shape, 'direct past extinction', [past])
    regression(shape, 'chain past extinction', [first, past])
  }
}
