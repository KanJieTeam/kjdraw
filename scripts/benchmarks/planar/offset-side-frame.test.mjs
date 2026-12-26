import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computePlanarContours as run } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'
import { auditRingContacts } from './offset-ring-audit.mjs'

const make = rows => ({ closed: true, vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })) })

function source(h, b, y, origin, turn, reverse) {
  const t = Math.SQRT2 - 1
  const box = make([[-5, -5], [0, -5, t], [1, -4], [1, 4, t],
    [0, 5], [-5, 5, t], [-6, 4], [-6, -4, t]])
  const lens = make([[1, y, b], [1 + 2 * h, y, b]])
  const pair = reverse ? [lens, box] : [box, lens]
  for (const { vertices } of pair) {
    if (reverse) vertices.push(vertices.shift())
    for (const { point } of vertices) {
      for (let i = 0; i < turn; i++) [point[0], point[1]] = [-point[1], point[0]]
      point[0] += origin
      point[1] -= origin
    }
  }
  return pair
}

function lensArea(h, b, d) {
  // Radius and depth of the two source circle centers from the chord.
  const R = h * (1 + b * b) / (2 * b)
  const c = h * (1 - b * b) / (2 * b)
  const radius = R + d
  if (d < 0) {
    // Erosion distributes over intersection of the two support disks.
    const x = Math.sqrt((radius - c) * (radius + c))
    return 2 * (radius ** 2 * Math.atan2(x, c) - c * x)
  }
  // For a convex lens, use Steiner's formula for the whole dilation.
  // The shifted side cuts each circular parallel before its outer join.
  // Integrate the exposed strip from the symmetry axis to that side.
  const theta = 2 * Math.atan(b)
  const whole = 2 * (R * R * theta - c * h) + 4 * R * theta * d + Math.PI * d * d
  const x = h - d
  const y = Math.sqrt((radius - x) * (radius + x))
  return whole / 2 + x * (y - 2 * c) + radius * radius * Math.atan2(x, y)
}


function check(result, expected, count, holes, budget) {
  assert.equal(result.contours.length, count)
  assert.equal(result.contours.filter(c => c.hole).length, holes)
  const area = result.contours.reduce((sum, r) => sum + measuredArea(r.vertices), 0)
  assert.ok(Math.abs(area - expected) < budget, `integral ${area} vs ${expected}`)
  assert.ok(Math.abs(result.area - expected) < budget, `metadata ${result.area} vs ${expected}`)
  const audit = auditRingContacts(result.contours)
  assert.ok(audit.ok, JSON.stringify(audit.violations))
}

for (const b of [1 - 2 ** -53, .99999, .9, .5]) {
  test(`side contact with bulge ${b} retains analytic area after a change of frame`, async () => {
    for (const d of [-.5, .125, .5]) for (const [origin, y, turn, reverse] of [
      [0, -.25, 0, false], [0, .25, 3, true], [99_000_000, 0, 1, true], [99_000_000, -.25, 2, false]
    ]) {
      const contours = source(2, b, y, origin, turn, reverse)
      const result = await run({ operation: 'offset', distance: d, tolerance: 1e-7, contours })
      const expected = 40 + 26 * (1 + d) + Math.PI * (1 + d) ** 2 + lensArea(2, b, d)
      check(result, expected, d > 0 ? 1 : 2, 0, origin ? 2e-6 : 1e-7)
    }
  })
}

function oblique(u, v, origin, b, mode) {
  const s = mode === 'holes' ? -1 : 1
  const ring = (rows, dir = s) => make(rows.map(([x, y, k = 0]) =>
    [origin + x * u - dir * y * v, -origin + x * v + dir * y * u, dir * k]))
  const t = Math.SQRT2 - 1
  const box = ring([[-6, -10], [0, -10, t], [1, -9], [1, 9, t],
    [0, 10], [-6, 10, t], [-7, 9], [-7, -9, t]])
  const lens = ring([[1, -.25, b], [9, -.25, b]])
  if (mode === 'holes') return [ring([[-40, -40], [40, -40], [40, 40], [-40, 40]], 1), box, lens]
  if (mode === 'detached') return [box, lens, ring([[25, -5], [35, -5], [35, 5], [25, 5]])]
  return [box, lens]
}

for (const mode of ['solid', 'holes', 'detached']) {
  test(`oblique native-arc ${mode} contacts discriminate neighboring binary64 bulges`, async () => {
    for (const [u, v] of [[3, 4], [7, 2], [-4, 3]]) for (const origin of [0, 99_000_000]) {
      const scale = Math.hypot(u, v)
      const holes = mode === 'holes'
      const detached = mode === 'detached'
      const offset = (b, d) => run({ operation: 'offset', tolerance: 1e-7,
        contours: oblique(u, v, origin, b, mode), distance: (holes ? -d : d) * scale })
      await assert.rejects(offset(1 + Number.EPSILON, .5), /intersect|overlap|touch/i)
      for (const b of [1, 1 - 2 ** -53]) for (const d of [.5, -.125]) {
        const core = 108 + 48 * (1 + d) + Math.PI * (1 + d) ** 2 + lensArea(4, b, d)
        const frame = d > 0 ? (80 - 2 * d) ** 2 : 6400 - 320 * d + Math.PI * d * d
        const extra = d > 0 ? 100 + 40 * d + Math.PI * d * d : (10 + 2 * d) ** 2
        const expected = holes ? frame - core : core + (detached ? extra : 0)
        const n = d > 0 ? 1 : 2
        check(await offset(b, d), expected * scale ** 2, n + Number(holes || detached),
          holes ? n : 0, 1e-7 * scale * (holes ? 400 : 100))
      }
    }
  })
}

test('a one-ULP gap closes under dilation while the neighboring component remains separate', async () => {
  const t = Math.SQRT2 - 1
  const box = make([[-5, -7], [0, -7, t], [1, -6], [1, 6, t], [0, 7],
    [-5, 7, t], [-6, 6], [-6, -6, t]])
  const shift = 2 ** -18
  for (const near of [1, 1 + Number.EPSILON]) {
    const lens = make([[near, .25, 1], [7, .25, 1]])
    const gap = auditRingContacts([box, lens], { allowInteriorTouches: true })
    assert.equal(gap.ok, true)
    assert.equal(gap.interiorTouches.length, Number(near === 1))
    for (const third of [
      make([[8 + shift, .25, 1], [12 + shift, .25, 1]]),
      make([[8 + shift, -3], [12 + shift, -3], [12 + shift, 3], [8 + shift, 3]])
    ]) {
      const result = await run({ operation: 'offset', distance: .5, tolerance: 1e-7,
        contours: [lens, third, box] })
      const extra = third.vertices.length === 2 ? Math.PI * 2.5 ** 2 : 24 + 10 + Math.PI * .25
      check(result, 60 + 34 * 1.5 + Math.PI * 1.5 ** 2 + lensArea(3, 1, .5) + extra, 2, 0, 1e-7)
    }
  }
})
