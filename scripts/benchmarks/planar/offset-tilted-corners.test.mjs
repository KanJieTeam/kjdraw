import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const depths = [0.125, 0.32, 0.37, 0.41]
const profiles = [
  { name: 'lower survives', r: 0.5, k: 1, top: [-1, 1], bottom: [-1.25, -1], survivor: -1 },
  { name: 'upper survives', r: 0.75, k: 0.75, top: [-1.25, 1.125], bottom: [-1, -1], survivor: 1 },
]

const sub = ([x, y], [a, b]) => [x - a, y - b]
const move = ([x, y], [a, b], t) => [x + t * a, y + t * b]
const dot = ([x, y], [a, b]) => x * a + y * b
const cross = ([x, y], [a, b]) => x * b - y * a
const length = ([x, y]) => Math.hypot(x, y)
const next = (points, i) => points[(i + 1) % points.length]

function source({ r, k, top, bottom }, [c, s], hole) {
  const points = hole ? [[0, r], [0, -r], bottom, top] : [[0, -r], [0, r], top, bottom]
  const vertices = points.map(([x, y], i) => ({
    point: [c * x - s * y, s * x + c * y, 0],
    bulge: i === 0 ? (hole ? k : -k) : 0,
  }))
  const contours = [{ closed: true, vertices }]
  if (hole) {
    contours.unshift({
      closed: true,
      vertices: [-4, 4].map((x) => ({ point: [x, 0, 0], bulge: 1 })),
    })
  }
  return contours
}

// Trace the straight chain counterclockwise, leaving its concave arc last.
function boundary({ vertices }, hole) {
  const n = vertices.length
  assert.equal(vertices.filter((v) => v.bulge !== 0).length, 1, 'one native arc')
  const i = vertices.findIndex((v) => v.bulge !== 0)
  const bulge = vertices[i].bulge * (hole ? -1 : 1)
  assert.ok(bulge >= -1 && bulge < 0, 'concave minor arc or semicircle')
  const points = vertices.map((_, j) => vertices[(hole ? i - j + n : i + 1 + j) % n].point)
  return { points, bulge }
}

// Clip the convex chord polygon against every inward translated half-plane.
function inset(points, d) {
  let polygon = points
  for (const [i, a] of points.entries()) {
    const edge = sub(next(points, i), a)
    const height = (p) => cross(edge, sub(p, a)) / length(edge)
    assert.ok(
      points.every((p) => height(p) >= -1e-12),
      'convex chord polygon',
    )
    const clipped = []
    for (const [j, p] of polygon.entries()) {
      const q = next(polygon, j)
      const u = height(p) - d
      const v = height(q) - d
      if (u >= 0) clipped.push(p)
      if (u * v < 0) clipped.push(move(p, sub(q, p), u / (u - v)))
    }
    polygon = clipped
  }
  return polygon
}

// Each run outside the expanded disk closes with a clockwise circular arc.
// Sum triangles about the disk center and subtract the intercepted sector.
function island(points, center, radius) {
  const rays = points.map((p) => sub(p, center))
  const first = rays[0]
  const last = rays.at(-1)
  const sweep = Math.atan2(cross(first, last), dot(first, last))
  assert.ok(sweep > 0 && sweep < Math.PI)
  let twiceArea = -(radius ** 2) * sweep
  for (let i = 1; i < rays.length; i++) twiceArea += cross(rays[i - 1], rays[i])
  assert.ok(twiceArea > 0, 'positive reference area')
  return { points, bulge: -Math.tan(sweep / 4), area: twiceArea / 2 }
}

function reference({ points, bulge }, d) {
  const a = points.at(-1)
  const chord = sub(points[0], a)
  const normal = [-chord[1], chord[0]]
  const center = move(move(a, chord, 0.5), normal, (1 / bulge - bulge) / 4)
  const originalRadius = length(sub(center, a))
  // The disk may cut the chord only. Check each finite straight edge
  // before representing this ring as a convex polygon minus a disk.
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1]
    const edge = sub(points[i], p)
    const t = dot(sub(center, p), edge) / dot(edge, edge)
    const closest = move(p, edge, Math.max(0, Math.min(1, t)))
    assert.ok(length(sub(closest, center)) >= originalRadius - 1e-12, 'straight edge outside disk')
  }
  const radius = originalRadius + d
  const poly = inset(points, d)
  if (poly.length < 3) return []

  // The shifted chord lies inside the disk. Start there so even a cut
  // through the opposite edge produces two separate exterior runs.
  const start = poly.findIndex((p) => length(sub(p, center)) < radius)
  assert.ok(start >= 0, 'covered chord endpoint')
  const islands = []
  let run = []
  for (let i = 0; i < poly.length; i++) {
    const p = poly[(start + i) % poly.length]
    const q = next(poly, start + i)
    const edge = sub(q, p)
    const size = length(edge)
    const toCenter = sub(center, p)
    const along = dot(edge, toCenter) / size
    const height = Math.abs(cross(edge, toCenter)) / size
    if (height < radius) {
      const half = Math.sqrt((radius - height) * (radius + height))
      for (const t of [along - half, along + half]) {
        if (t <= 0 || t >= size) continue
        run.push(move(p, edge, t / size))
        if (run.length > 1) {
          islands.push(island(run, center, radius))
          run = []
        }
      }
    }
    if (run.length) run.push(q)
  }
  assert.equal(run.length, 0, 'all exterior runs closed')
  return islands
}

function near(actual, expected, label) {
  assert.ok(Math.abs(actual / expected - 1) <= 1e-9, `${label} got ${actual}, expected ${expected}`)
}

function check(out, expected, profile, [c, s], hole, depth) {
  const side = ({ points }) => {
    const ys = points.map(([x, y]) => c * y - s * x)
    return Math.min(...ys) > 0 ? 1 : Math.max(...ys) < 0 ? -1 : 0
  }
  const sides = { 0.125: [0], 0.32: [-1, 1], 0.37: [profile.survivor], 0.41: [] }[depth]
  const bySide = (a, b) => side(a) - side(b)
  const parts = out.contours.filter((v) => v.hole === hole)
  const frames = out.contours.filter((v) => v.hole !== hole)
  assert.equal(out.receipt.resultCount, out.contours.length)
  assert.equal(out.receipt.tolerance, tolerance)
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.ok(out.contours.every((v) => v.closed))
  assert.equal(frames.length, Number(hole))
  const actual = parts.map((ring) => ({ ...boundary(ring, hole), ring })).sort(bySide)
  expected.sort(bySide)
  assert.deepEqual(expected.map(side), sides, 'analytic surviving corners')
  assert.deepEqual(actual.map(side), sides, `surviving corners at ${depth}`)

  const frameArea = hole ? Math.PI * (4 + depth) ** 2 : 0
  if (hole) near(frames[0].area, frameArea, 'enclosing disk')
  let total = frameArea
  for (const [i, target] of expected.entries()) {
    const { points, bulge, ring } = actual[i]
    assert.equal(points.length, target.points.length)
    for (const [j, p] of points.entries()) {
      assert.ok(length(sub(p, target.points[j])) <= tolerance, `vertex ${j} at ${depth}`)
      assert.ok(length(sub(p, next(points, j))) > tolerance, 'writable edge')
    }
    near(bulge, target.bulge, 'arc bulge')
    const area = hole ? -target.area : target.area
    near(ring.area, area, 'reported island area')
    near(measuredArea(ring.vertices), area, 'integrated island area')
    total += area
  }
  if (total === 0) assert.equal(out.area, 0)
  else near(out.area, total, 'filled area')
}

for (const profile of profiles) {
  for (const rotation of [
    [1, 0],
    [0.6, 0.8],
  ]) {
    for (const hole of [false, true]) {
      const direction = hole ? 'dilate complement' : 'erode'
      const label = `offset tilted corners ${profile.name} ${direction} rotation=${rotation}`
      for (const path of [[0.32], [0.37], [0.41], depths]) {
        test(`${label} depths=${path.join('->')}`, async () => {
          let contours = source(profile, rotation, hole)
          let inputs = [contours.at(-1)]
          let previous = 0
          for (const depth of path) {
            const delta = depth - previous
            // Rebuild the supports from the actual preceding SDK vertices.
            const expected = inputs.flatMap((v) => reference(boundary(v, hole), delta))
            const out = await computePlanarContours({
              operation: 'offset',
              contours,
              distance: hole ? delta : -delta,
              tolerance,
            })
            check(out, expected, profile, rotation, hole, depth)
            inputs = out.contours.filter((v) => v.hole === hole)
            contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
            previous = depth
          }
        })
      }
    }
  }
}
