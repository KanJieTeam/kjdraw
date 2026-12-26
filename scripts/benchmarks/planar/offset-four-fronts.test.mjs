import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const thin = 6 - 2 ** -23
const subtol = 6 - 2 ** -24
const fine = 6 - 2 ** -27
const prefix = [4.5, 5, 5.5]
const chain = (end) => [...prefix, end]
const cases = [
  ['transitions', [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6, 6.5]],
  ['before-chain', chain(5.75)],
  ['before-direct', [5.75]],
  ['after-chain', chain(6.25)],
  ['after-direct', [6.25]],
  ['minimal-chain', chain(6.25), 1e-7, false],
  ['thin', [thin]],
  ['thin-control', [thin], 1e-9],
  ['subtol', [subtol]],
  ['subtol-control', [subtol], 1e-9],
  ['subtol-control-chain', chain(subtol), 1e-9],
  ['subtol-through-collapse', [...prefix, subtol, 6.25, 6.5], 1e-9],
  ['subtol-chain', chain(subtol), 1e-7],
  ['fine-chain', chain(fine), 1e-9],
]

const circle = (x, y, r, bulge) => ({
  closed: true,
  vertices: [-r, r].map((dx) => ({ point: [x + dx, y, 0], bulge })),
})

function input(sign, nested) {
  const contours = [circle(0, 0, 50, -sign)]
  if (sign > 0) contours.unshift(circle(0, 0, 100, 1))
  for (const x of [-6, 6]) {
    for (const y of [-8, 8]) {
      contours.push(circle(x, y, 4, sign))
      if (nested) contours.push(circle(x, y, 3, -sign), circle(x, y, 1, sign))
    }
  }
  return contours
}

// Avoid cancellation in the circular segment area for tiny sweeps.
function segment(t) {
  if (Math.abs(t) > 0.01) return t - Math.sin(t)
  const u = t * t
  return t * u * (1 / 6 - u * (1 / 120 - u * (1 / 5040 - u / 362880)))
}

function signedArea({ closed, vertices, hole }) {
  assert.ok(closed && vertices.length >= 2, 'closed ring')
  const [ox, oy] = vertices[0].point
  let area = 0
  for (const [i, { point, bulge: k }] of vertices.entries()) {
    assert.ok(Number.isFinite(k) && k !== 0, 'lost native arc')
    const [x, y] = point
    const [a, b] = vertices[(i + 1) % vertices.length].point
    const radius = (Math.hypot(a - x, b - y) * (1 + k * k)) / (4 * k)
    const cross = (x - ox) * (b - oy) - (y - oy) * (a - ox)
    area += (cross + radius ** 2 * segment(4 * Math.atan(k))) / 2
  }
  assert.ok(Number.isFinite(area) && area !== 0, 'nondegenerate ring')
  assert.equal(hole, area < 0, 'ring winding')
  return area
}

function checkPocket(rings, sign, d, tolerance) {
  // Rationalize the four axis intercepts as the fronts meet at the origin.
  const r = 4 + d
  const residual = (6 - d) * (10 + r)
  const x = residual / (6 + Math.sqrt(r * r - 64))
  const y = residual / (8 + Math.sqrt(r * r - 36))
  const tips = [
    [x, 0],
    [-x, 0],
    [0, y],
    [0, -y],
  ]
  // At the finest endpoint the four steps accumulate up to 8.62e-15 of tip drift.
  const limit = Math.min(tolerance, d === fine ? 1e-14 : (6 - d) * 1e-6)
  const matches = rings.filter(({ vertices }) =>
    tips.every(([a, b]) => vertices.some(({ point: [u, v] }) => Math.hypot(u - a, v - b) <= limit)),
  )
  assert.equal(matches.length, 1, `central pocket position at d=${d}`)
  const { hole, area, measured } = matches[0]
  assert.equal(hole, sign > 0, `central pocket role at d=${d}`)
  const theta = 2 * Math.asin(Math.hypot(x, y) / (2 * r))
  const expected = -sign * 2 * (x * y - r * r * segment(theta))
  const error = Math.max(Math.abs(area / expected - 1), Math.abs(measured / expected - 1))
  assert.ok(error <= 1e-6, `central pocket relative area error ${error} at d=${d}`)
  return matches[0]
}

function check({ contours, area }, sign, d, nested, tolerance) {
  // A front centered at (6, 8) reaches the two axes and then the origin.
  const fronts = d < 2 ? 4 : d < 4 ? 2 : 1
  const central = d > 4 && d < 6
  const shells = 1 + Number(central)
  const bands = nested && d < 1 ? 4 : 0
  const exteriors = bands + (sign > 0 ? 1 + fronts : shells)
  const holes = bands + (sign > 0 ? shells : fronts)
  const actualHoles = contours.filter((ring) => ring.hole).length
  assert.deepEqual(
    [contours.length - actualHoles, actualHoles],
    [exteriors, holes],
    `exteriors and holes at d=${d}`,
  )

  // Clip one disk to its quadrant. Beyond d=6 the two removed caps overlap.
  const r = 4 + d
  const disk = (radius) => Math.PI * radius ** 2
  const cap = (a) => (r > a ? r * r * Math.acos(a / r) - a * Math.sqrt(r * r - a * a) : 0)
  const caps = cap(6) + cap(8)
  const corner = d > 6 ? 48 - disk(r) / 4 + caps / 2 : 0
  const union = 4 * (disk(r) - caps + corner)
  const annuli = bands * (disk(3 - d) - disk(1 + d))
  const expected = (sign > 0 ? disk(100 + d) : 0) + sign * (union - annuli - disk(50 - d))
  const rings = contours.map((ring) => ({ ...ring, measured: signedArea(ring) }))
  const measured = rings.reduce((sum, ring) => sum + ring.measured, 0)
  assert.ok(Math.abs(area - expected) <= 1e-7, `reported area at d=${d}`)
  assert.ok(Math.abs(measured - expected) <= 1e-7, `integrated area at d=${d}`)
  if (central) return checkPocket(rings, sign, d, tolerance)
}

async function checkChain(sign, cumulative, tolerance, nested = true) {
  let contours = input(sign, nested)
  let previous = 0
  let pocket
  for (const d of cumulative) {
    const distance = sign * (d - previous)
    const out = await computePlanarContours({ operation: 'offset', contours, distance, tolerance })
    pocket = check(out, sign, d, nested, tolerance)
    contours = out.contours.map(({ vertices }) => ({ closed: true, vertices }))
    previous = d
  }
  return { contours, pocket }
}

for (const sign of [-1, 1]) {
  const direction = sign < 0 ? 'erode' : 'dilate'
  for (const [id, cumulative, tolerance = 1e-7, nested] of cases) {
    test(`offset four fronts ${direction}/${id}`, async () => {
      await checkChain(sign, cumulative, tolerance, nested)
    })
  }

  test(`offset four fronts ${direction}/reject-short-writeback`, async () => {
    const tolerance = 1e-7
    const { contours } = await checkChain(sign, prefix, tolerance)
    // Halving the remaining gap from 2^-24 to 2^-25 puts each pocket chord below 1e-7.
    const distance = sign * (6 - 2 ** -25 - prefix.at(-1))
    await assert.rejects(
      computePlanarContours({ operation: 'offset', contours, distance, tolerance }),
      {
        name: 'KJValidationError',
        message: /World writeback collapsed a boundary edge/,
        details: { status: 'refused', code: 'validation_failed' },
      },
    )
  })

  test(`offset four fronts ${direction}/shallow-two-rings`, async () => {
    const tolerance = 1e-9
    const { pocket } = await checkChain(sign, prefix, tolerance)
    assert.equal(pocket.vertices.length, 4, 'central four-arc ring at d=5.5')

    // Keep the actual arcs from the nested chain, with only a separate disk or enclosing shell.
    const [cx, radius] = sign < 0 ? [45, 5] : [0, 50]
    const contours = [circle(cx, 0, radius, 1), { closed: true, vertices: pocket.vertices }]
    const distance = sign * (subtol - prefix.at(-1))
    const out = await computePlanarContours({ operation: 'offset', contours, distance, tolerance })
    assert.equal(out.contours.length, 2, 'both the central ring and the circle must survive')
    const rings = out.contours.map((ring) => ({ ...ring, measured: signedArea(ring) }))
    const central = checkPocket(rings, sign, subtol, tolerance)
    const disk = rings.find((ring) => ring !== central)
    assert.equal(disk.hole, false, 'circle remains an exterior')
    const expected = Math.PI * (radius + distance) ** 2
    assert.ok(Math.abs(disk.area - expected) <= 1e-7, 'reported circle area')
    assert.ok(Math.abs(disk.measured - expected) <= 1e-7, 'integrated circle area')
  })
}
