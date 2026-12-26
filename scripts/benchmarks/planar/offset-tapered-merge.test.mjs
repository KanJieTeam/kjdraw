import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const tolerance = 1e-9
const unit = 2 ** 160
const exact = (x) => BigInt(x * unit)
const vec = (p, q) => [exact(p[0]) - exact(q[0]), exact(p[1]) - exact(q[1])]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
const offset = (contours, distance) =>
  computePlanarContours({ operation: 'offset', contours, distance, tolerance })

// Lower run, upper run and outside wall distance from each slot end.
const profiles = [
  [0, 5, 9, 11.25, 9, 5, 15],
  [1, 5, 5, 10, 9, 9, 11.625],
  [6, 9, 5, 11.25, 5, 9, 11.25],
]

function input([, a, b, left, c, e, right], scale, hole, start) {
  const rows = [
    [-2 - left, -13],
    [-2 - a, -13],
    [-2, -1],
    [2, -1],
    [2 + c, -13],
    [2 + right, -13],
    [2 + right, 13],
    [2 + e, 13],
    [2, 1],
    [-2, 1],
    [-2 - b, 13],
    [-2 - left, 13],
  ]
  const vertices = rows.map((_, i) => {
    const [x, y] = rows[(start + (hole ? -i : i) + rows.length) % rows.length]
    return { point: [x * scale, y * scale, 0], bulge: 0 }
  })
  const contours = [{ closed: true, vertices }]
  if (hole) {
    const frame = [-48, 48].map((x) => ({ point: [x * scale, 0, 0], bulge: 1 }))
    contours.unshift({ closed: true, vertices: frame })
  }
  return contours
}

// Certify a unique closest vertex pair on the actual returned convex polygons.
// The dot-product margin keeps both roots strictly on the finite corner arcs.
async function split(profile, prefix, scale, hole, start) {
  const first = await offset(input(profile, scale, hole, start), (hole ? 1 : -1) * prefix * scale)
  const parts = first.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, 2)
  assert.equal(first.contours.length, 2 + Number(hole))
  parts.sort((a, b) => a.vertices[0].point[0] - b.vertices[0].point[0])
  const tips = parts.map(
    ({ vertices }) =>
      vertices.map((v) => v.point).sort((a, b) => Math.abs(a[0]) - Math.abs(b[0]))[0],
  )
  const axis = vec(tips[1], tips[0])
  const D = dot(axis, axis)
  const gap = Math.sqrt(Number(D)) / unit
  const lobes = parts.map(({ closed, vertices }, i) => {
    assert.ok(closed && vertices.length >= 3)
    let perimeter = 0
    for (const [j, { point, bulge }] of vertices.entries()) {
      assert.equal(Math.abs(bulge), 0)
      assert.ok(i ? point[0] > 0 : point[0] < 0)
      const q = vertices.at(j - 1).point
      const edge = vec(point, q)
      const prev = vec(q, vertices.at(j - 2).point)
      assert.ok((prev[0] * edge[1] - prev[1] * edge[0]) * (hole ? -1n : 1n) > 0n)
      perimeter += Math.hypot(point[0] - q[0], point[1] - q[1])
      if (point === tips[i]) continue
      const delta = vec(point, tips[i])
      const outward = dot(delta, axis) * (i ? 1n : -1n)
      assert.ok(outward > 0n && 100n * outward ** 2n > D * dot(delta, delta))
    }
    return { perimeter, area: Math.abs(measuredArea(vertices)) }
  })
  const contours = first.contours.map(({ closed, vertices }) => ({ closed, vertices }))
  return { contours, tips, axis, D, gap, lobes }
}

function reference({ tips, axis, D, gap, lobes }, r) {
  // Steiner's formula for each convex dilation. Only the two tip disks
  // overlap near first contact. Subtract their lens with a small-angle series.
  const areas = lobes.map(({ area, perimeter }) => area + r * perimeter + Math.PI * r * r)
  const power = 4n * exact(r) ** 2n - D
  if (power <= 0n) return { areas }
  const z = Math.sqrt(Number(power)) / (2 * unit)
  const angle = Math.atan2(z, gap / 2)
  assert.ok(z > tolerance && angle < 0.001)
  const lens = 2 * r * r * angle ** 3 * (2 / 3 - (2 * angle ** 2) / 15 + (4 * angle ** 4) / 315)
  const [x, y] = tips[0].map((v, i) => (v + tips[1][i]) / 2)
  const [dx, dy] = axis.map((v) => (z * Number(v)) / unit / gap)
  const roots = [
    [x - dy, y + dx],
    [x + dy, y - dx],
  ]
  return { areas: [areas[0] + areas[1] - lens], roots }
}

function check(out, { areas, roots }, hole, scale, prefix, r) {
  const parts = out.contours.filter((c) => c.hole === hole)
  assert.equal(parts.length, areas.length, `component count at r=${r}`)
  assert.equal(out.contours.length, parts.length + Number(hole))
  assert.ok(out.contours.every((c) => c.closed))
  const sign = hole ? -1 : 1
  if (roots) {
    const joins = parts[0].vertices.filter(
      (v, i, vs) => sign * v.bulge > 0 && sign * vs.at(i - 1).bulge > 0,
    )
    for (const [x, y] of roots) {
      const error = Math.min(...joins.map(({ point: [u, v] }) => Math.hypot(u - x, v - y)))
      assert.ok(error <= tolerance, `arc intersection (${x}, ${y}) at r=${r} missed by ${error}`)
    }
  }
  const budget = 5e-11 * scale ** 2
  const frame = hole ? Math.PI * ((48 + prefix) * scale - r) ** 2 : 0
  if (hole) assert.ok(Math.abs(out.contours.find((c) => !c.hole).area - frame) <= budget)
  parts.sort((a, b) => sign * (a.area - b.area))
  areas.sort((a, b) => a - b)
  for (const [i, ring] of parts.entries()) {
    assert.ok(Math.abs(sign * ring.area - areas[i]) <= budget, 'reported area')
    assert.ok(Math.abs(sign * measuredArea(ring.vertices) - areas[i]) <= budget, 'written area')
  }
  const total = frame + sign * areas.reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(out.area - total) <= budget, 'net area')
}

const shifts = [2 ** -40, 2 ** -30, 2 ** -24, 2 ** -50]
for (const profile of profiles) {
  for (const prefix of [4.25, 4.625]) {
    for (const scale of [1, 1024]) {
      for (const hole of [false, true]) {
        for (const start of [0, 5]) {
          let first
          const name = `tapered merge profile=${profile[0]} prefix=${prefix} scale=${scale} hole=${hole} start=${start}`
          for (const q of [...shifts, 0, ...shifts.map((x) => -x)]) {
            test(`${name} q=${q}`, async () => {
              first ??= split(profile, prefix, scale, hole, start)
              const source = await first
              const r = source.gap / 2 + q * scale
              const ref = reference(source, r)
              const out = await offset(source.contours, hole ? -r : r)
              check(out, ref, hole, scale, prefix, r)
            })
          }
        }
      }
    }
  }
}
