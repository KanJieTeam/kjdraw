import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const ring = (rows) => ({
  closed: true,
  vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
})
const disk = (x, y, r, k) =>
  ring([
    [x - r, y, k],
    [x + r, y, k],
  ])
function source(centers, hole) {
  const box = [
    [-10, -10],
    [10, -10],
    [10, 10],
    [-10, 10],
  ]
  const contours = [
    ring(hole ? box.reverse() : box),
    ...centers.map(([x, y]) => disk(x, y, 1, hole ? 1 : -1)),
  ]
  if (hole) contours.unshift(disk(0, 0, 24, 1))
  return contours
}

const length = ([x, y], [u, v]) => Math.hypot(x - u, y - v)
const cross = ([x, y], [u, v]) => x * v - y * u
const polygon = (p) => p.reduce((sum, v, i) => sum + cross(p.at(i - 1), v), 0) / 2

// All centers lie on |C|=5 and strictly surround the origin. For a pair
// with midpoint M the near intersection is t*M, |M|² t(2-t) = 25-R².
// Factor the deficit before 1+d can round to 5. The far root is (2-t)*M.
function reference(centers, d) {
  const r = 1 + d
  const deficit = (4 - d) * (6 + d)
  const points = centers.map(([x, y], i) => {
    const [u, v] = centers[(i + 1) % 3]
    const a = (x + u) / 2
    const b = (y + v) / 2
    const h = a * a + b * b
    const t = deficit / (h + Math.sqrt(h * (h - deficit)))
    return [t * a, t * b]
  })
  // At R=5 only the common point remains. Larger disks cover it.
  if (deficit <= 0) return { points, area: 0, shortest: Infinity }
  const chords = points.map((p, i) => length(p, points[(i + 1) % 3]))
  let area = polygon(points)
  for (const chord of chords) {
    const angle = 2 * Math.asin(chord / (2 * r))
    // Direct angle - sin(angle) loses the entire shallow segment.
    area -= (r * r * angle ** 3 * (1 - angle ** 2 / 20)) / 12
  }
  assert.ok(area > 0)
  return { points, area, shortest: Math.min(...chords) }
}

function checkIsland({ vertices, hole, area }, ref, r) {
  assert.equal(vertices.length, 3, 'three pairwise intersections')
  const rows = vertices.map(({ point: [x, y], bulge }, i) => [
    x,
    y,
    hole ? -vertices.at(i - 1).bulge : bulge,
  ])
  if (hole) rows.reverse()
  const start = rows.findIndex(([, y]) => y < 0)
  assert.ok(start >= 0, 'lower intersection')
  let measured = polygon(rows)
  for (const [i, expected] of ref.points.entries()) {
    const p = rows[(start + i) % 3]
    const q = rows[(start + i + 1) % 3]
    const chord = length(p, q)
    const k = p[2]
    assert.ok(length(p, expected) < ref.shortest * 1e-12, 'central vertex')
    assert.ok(chord > tolerance && k < 0, 'writable clockwise arc')
    assert.ok(cross(p, q) > (-k * chord ** 2) / 2, 'origin clears each arc sagitta')
    const half = chord / (2 * r)
    assert.ok(Math.abs(k + half / (1 + Math.sqrt(1 - half ** 2))) < 2 * Number.EPSILON, 'bulge')
    // Independently integrate the written chord and signed bulge. Here
    // |k| < 2e-8 and the omitted relative term is O(k^4).
    measured += chord ** 2 * k * (1 / 3 + (k * k) / 15)
  }
  for (const actual of [measured, hole ? -area : area]) {
    assert.ok(Math.abs(actual / ref.area - 1) < 1e-12, `central area ${actual} vs ${ref.area}`)
  }
}

// Reflect each surviving outer region to the right. Its two circular
// sides meet at the far root, regardless of any extra semicircle seams.
function cornerArea([x, y], [u, v], r, w) {
  const a = [w, y + Math.sqrt(r * r - (w - Math.abs(x)) ** 2)]
  const b = [Math.sqrt(r * r - (w - 5) ** 2), w]
  const far = [Math.abs(x - u), y + 5 - v]
  let area = polygon([a, [w, w], b, far])
  for (const p of [a, b]) {
    const angle = 2 * Math.asin(length(p, far) / (2 * r))
    area -= (r * r * (angle - Math.sin(angle))) / 2
  }
  return area
}

function check(out, centers, hole, d, ref) {
  const faces = out.contours.filter((p) => p.hole === hole)
  const frame = out.contours.filter((p) => p.hole !== hole)
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(frame.length, Number(hole))
  assert.equal(faces.length, d < 4 ? 3 : 2, 'two upper corners plus any live central island')
  assert.ok(faces.every((p) => p.closed && (hole ? p.area < 0 : p.area > 0)))
  const w = 10 - d
  let area = ref.area
  for (const [i, side] of [-1, 1].entries()) {
    const index = faces.findIndex((p) =>
      p.vertices.some((v) => length(v.point, [side * w, w]) < 1e-12),
    )
    assert.ok(index >= 0, 'distinct upper corner')
    const [corner] = faces.splice(index, 1)
    const expected = cornerArea(centers[i], ref.points[2 - i], 1 + d, w)
    assert.ok(Math.abs(Math.abs(corner.area) - expected) < 1e-12, 'corner area')
    area += expected
  }
  if (d < 4) checkIsland(faces[0], ref, 1 + d)
  const diskArea = hole ? Math.PI * (24 + d) ** 2 : 0
  if (hole) assert.ok(frame[0].closed && Math.abs(frame[0].area - diskArea) < 5e-12)
  assert.ok(Math.abs(out.area - (hole ? diskArea - area : area)) < 5e-12, 'filled area')
}

// Spacing doubles at 4. Include both immediate neighbors of every probe.
const depths = [4 - 2 ** -24, 4 - 2 ** -28, 4, 4 + 2 ** -24].flatMap((d) => [
  d - 2 ** (d <= 4 ? -51 : -50),
  d,
  d + 2 ** (d < 4 ? -51 : -50),
])
for (const left of [
  [-3, -4],
  [-4, -3],
]) {
  const centers = [left, [3, -4], [0, 5]]
  for (const hole of [false, true]) {
    for (const d of depths) {
      test(`staggered triple left=${left} ${hole ? 'complement' : 'inset'} d=${d}`, async (t) => {
        const ref = reference(centers, d)
        const q = {
          operation: 'offset',
          contours: source(centers, hole),
          distance: hole ? d : -d,
          tolerance,
        }
        if (ref.shortest < tolerance) {
          await assert.rejects(computePlanarContours(q), (error) => {
            assert.ok(error instanceof KJValidationError && error.details?.status === 'refused')
            assert.ok(['validation_failed', 'precision_exhausted'].includes(error.details.code))
            assert.equal(
              error.message,
              'Contour operation refused: World writeback collapsed a boundary edge',
            )
            t.diagnostic(
              `short chord ${ref.shortest} < ${tolerance}, explicit refusal ${error.details.code}`,
            )
            return true
          })
          return
        }
        const out = await computePlanarContours(q)
        check(out, centers, hole, d, ref)
      })
    }
  }
}
