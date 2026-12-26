import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { bulgeSegmentMetrics, polylineArea2 } from '../../packages/kjdraw-sdk/src/index.js'

const python = process.env.KJDRAW_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const script = fileURLToPath(new URL('arc_area.py', import.meta.url))
const cases = JSON.parse(execFileSync(python, ['-B', script], { encoding: 'utf8' }))
let finite = 0
for (const [a, b, bulge, expected] of cases) {
  const segment = () => bulgeSegmentMetrics(a, b, bulge).segmentArea
  const area = () => polylineArea2([{ point: a, bulge }, b])
  if (expected === null) {
    assert.throws(segment, /exceeds binary64 range/)
    assert.throws(area, /exceeds binary64 range/)
  } else {
    assert.equal(segment(), expected)
    assert.equal(area(), expected)
    finite++
  }
}

// Equal, oppositely directed arc segments cancel before rounding.
// The remaining signed area is the determinant of the straight sides.
let cancellation = 0
for (const [width, height] of [
  [2 ** 27, 1e-9], [2 ** 60, 1], [2 ** 50, 1 / 256], [2 ** 600, 2 ** -500],
  [2 ** -600, 2 ** -420], [2 ** -300, 2 ** -720], [2 ** 340, Number.MIN_VALUE],
]) {
  for (const b of [2 ** -52, 0.25, 0.5, 1 - 2 ** -53, 1, 1 + 2 ** -52, 2, 2 ** 128]) {
    for (const sx of [1, -1]) for (const sy of [-1, 1]) for (const swap of [true, false]) {
      const ring = [[0, 0, b], [width, 0, 0], [width, height, -b], [0, height, 0]]
        .map(([x, y, bulge]) => ({ point: swap ? [sy * y, sx * x] : [sx * x, sy * y], bulge }))
      for (let i = 0; i < 4; i++) {
        const value = polylineArea2(ring.slice(i).concat(ring.slice(0, i)))
        assert.equal(value, (swap ? -1 : 1) * sy * sx * width * height)
        cancellation++
      }
    }
  }
}
assert.equal(cases.length, 2154)
assert.equal(cancellation, 1792)
console.log(JSON.stringify({ finite, overflowRefusals: cases.length - finite, cancellation }))
