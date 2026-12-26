import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const s = 2 ** 15
const gap = 27 * 2 ** -36
const d = 4 * s - gap
const tolerance = 1e-9

function source(b, fourth, sign) {
  const ring = (points, bulge = 0) => ({
    closed: true,
    vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge })),
  })
  const box = (w, dir) => ring([-1, 1, 1, -1].map((x, i) => [x * w, (i < 2 ? -w : w) * dir]))
  // Keep b in the fixed coordinate of a vertical diameter. Adding ±s would erase it.
  const vertical = (x, y) =>
    ring(
      [-s, s].map((dy) => [x, y + dy]),
      sign,
    )
  const contours = [
    box(10 * s, -sign),
    ...[-3, 3].map((x) =>
      ring(
        [-1, 1].map((dx) => [(x + dx) * s, -4 * s]),
        sign,
      ),
    ),
    vertical(fourth ? 0 : b, 5 * s),
  ]
  if (fourth) contours.push(vertical(b, -5.5 * s))
  if (sign > 0) contours.unshift(box(16 * s, 1))
  return contours
}

// The half-planes ±3x-4y <= 5g and y <= g enclose a surviving triangle
// for g=gap, even with the top disk shifted horizontally. The fourth disk
// ends below -s/2. On the triangle enlarged to g=gap+3gap²/s, each side
// lies inside its disk since |p| < 4gap and |b| < gap.
const lower = (27 / 4) * gap ** 2
const upper = (27 / 4) * (gap + (3 * gap ** 2) / s) ** 2
function checkPocket({ area, vertices }, sign) {
  assert.equal(vertices.length, 3, 'three circular sides')
  let measured = 0
  for (const [
    i,
    {
      point: [x, y],
      bulge,
    },
  ] of vertices.entries()) {
    const [u, v] = vertices[(i + 1) % 3].point
    const chord = Math.hypot(x - u, y - v)
    assert.ok(chord > tolerance && sign * bulge > 0, 'writable native arc')
    // For these sweeps the relative error in the segment term is O(bulge²).
    measured += (x * v - y * u) / 2 + (chord ** 2 * bulge) / 3
  }
  for (const a of [-sign * area, -sign * measured]) {
    assert.ok(a >= lower * (1 - 1e-12) && a <= upper * (1 + 1e-12), `central area ${a}`)
  }
}

const beyondGrid = [2 ** -233, Number.MIN_VALUE]
const offsets = [
  0,
  2 ** -80,
  2 ** -81,
  2 ** -160,
  (1 + Number.EPSILON) * 2 ** -180,
  2 ** -181,
  2 ** -232,
  ...beyondGrid,
]
for (const fourth of [false, true]) {
  for (const b of fourth ? [2 ** -81] : offsets) {
    for (const sign of [-1, 1]) {
      const label = fourth ? 'remote fourth disk' : 'top disk'
      test(`staggered ${label} b=${b} ${sign < 0 ? 'inset' : 'complement'}`, async (t) => {
        let out
        try {
          out = await computePlanarContours({
            operation: 'offset',
            contours: source(b, fourth, sign),
            distance: sign * d,
            tolerance,
          })
        } catch (error) {
          if (!beyondGrid.includes(b) || !(error instanceof KJValidationError)) throw error
          assert.equal(error.details?.status, 'refused')
          assert.ok(['precision_exhausted', 'validation_failed'].includes(error.details.code))
          assert.match(error.message, /surviving island/i)
          t.diagnostic(`${error.details.code} ${error.message}`)
          return
        }
        const faces = out.contours.filter((c) => c.hole === sign > 0)
        assert.equal(faces.length, 3, `two corners and central area >= ${lower}`)
        assert.equal(out.contours.length, sign < 0 ? 3 : 4)
        assert.ok(faces.every((c) => c.closed && -sign * c.area > 0))
        if (sign > 0) {
          const frame = out.contours.find((c) => c.hole === false)
          assert.ok(frame?.closed, 'closed complement frame')
          // The four side strips and four quarter circles add to the original square.
          const expected = (32 * s) ** 2 + 128 * s * d + Math.PI * d ** 2
          const limit = 32 * Number.EPSILON * expected
          for (const area of [frame.area, measuredArea(frame.vertices)]) {
            assert.ok(area > 0, 'counterclockwise complement frame')
            assert.ok(Math.abs(area - expected) <= limit, `frame area ${area} vs ${expected}`)
          }
        }
        const pocket = faces.filter((c) =>
          c.vertices.every(({ point: [x, y] }) => Math.hypot(x, y) < 4 * gap),
        )
        assert.equal(pocket.length, 1, 'one central island')
        checkPocket(pocket[0], sign)
      })
    }
  }
}
