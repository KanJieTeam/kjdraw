import assert from 'node:assert/strict'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { extraArcContacts } from './offset-chain-audit.mjs'

// Native arc replay. Every step consumes the previous SDK output, including
// any rounding introduced by the drawing origin. This checks incidence,
// not Hausdorff distance, component count or ideal continuous-time topology.
const samples = {
  bent: [
    [-6, 0, 1.875],
    [0, 0, 2.25],
    [6, 2, 2],
  ],
  zig: [
    [-9, 0, 2.25],
    [-3, 2, 1.75],
    [3, -0.75, 2.25],
    [9, 1, 1.875],
  ],
  fork: [
    [-6, 0, 1.75],
    [0, 0, 2.125],
    [5, 4, 2],
    [5, -4, 2.375],
  ],
  steps: [
    [-7, 4, 2.625],
    [-1, 3, 2],
    [2, -2, 1.625],
    [7, -6, 2.375],
  ],
  u: [
    [-6, 4, 1.75],
    [-6, -2, 2.375],
    [0, -4, 2],
    [6, -2, 1.875],
    [6, 4, 2],
  ],
  triangle: [
    [-3, 0, 1.875],
    [3, 0, 2],
    [0, 5.5, 1.75],
  ],
  skew: [
    [-6.5, 2.5, 2.375],
    [0, 0, 2.25],
    [6.25, -0.625, 2.125],
  ],
  broad: [
    [-6, 0, 1.75],
    [0, 0, 2.25],
    [6, 1, 2.75],
  ],
  exact: [
    [-6, 0, 2],
    [0, 0, 2.5],
    [4.5, 4, 2.125],
  ],
  radial: [
    [0, 0, 2],
    [-6, 0, 2.125],
    [6, 0.25, 1.875],
    [0.5, 6, 2.25],
    [0, -6, 2],
  ],
}
const paths = [
  [1.5, -0.5, -0.125, 0.25],
  [1.5, -1.5, -0.25, 0.375],
  [1.5, -2.125, 0.125, -0.625],
  [1.75, -2.75, -0.125, 0.25],
  [2, -3, 0.25, -0.75],
  [1.5, -0.75, -1.25, -0.5],
  [1.75, -1.5, 1.125, -1.875],
]
let state = 0x610ff5e7
function rand() {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0
  return state / 2 ** 32
}
for (let i = 0; i < 28; i++) {
  const n = 3 + Math.floor(rand() * 4)
  samples['case' + i] = Array.from({ length: n }, (_, j) => [
    (j - n / 2) * 6 + 0.25 * rand(),
    2.25 * rand(),
    1.8 + 0.55 * rand(),
  ])
}

let runs = 0
let steps = 0
for (const [name, circles] of Object.entries(samples)) {
  for (const origin of [0, 99_000_000])
    for (const holes of [false, true])
      for (const path of paths) {
        const disk = ([x, y, radius], bulge) => ({
          closed: true,
          vertices: [-radius, radius].map((dx) => ({
            point: [x + dx + origin, y - origin, 0],
            bulge,
          })),
        })
        const direction = holes ? -1 : 1
        let contours = circles.map((c) => disk(c, direction))
        if (holes) contours.unshift(disk([0, 0, 64], 1))
        for (const [index, delta] of path.entries()) {
          const context = JSON.stringify({ name, origin, holes, path, index })
          try {
            const out = await computePlanarContours({
              operation: 'offset',
              contours,
              distance: direction * delta,
              tolerance: 1e-7,
            })
            assert.ok(out.contours.length > 0)
            assert.deepEqual(extraArcContacts(out.contours), [])
            contours = out.contours.map((c) => ({ closed: true, vertices: c.vertices }))
            steps++
          } catch (cause) {
            throw new Error(context, { cause })
          }
        }
        runs++
      }
}
assert.equal(runs, 1064)
assert.equal(steps, 4256)
console.log({ runs, steps, unexpectedContacts: 0 })
