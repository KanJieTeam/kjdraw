import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as sdk from '../../packages/kjdraw-sdk/src/index.js'

const python = process.env.KJDRAW_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const script = fileURLToPath(new URL('measure.py', import.meta.url))
const rows = JSON.parse(execFileSync(python, ['-B', script], { encoding: 'utf8', maxBuffer: 16 << 20 }))

function measure(kind, [a, z, b, r]) {
  switch (kind) {
    case 'bulge': {
      const { chord, radius, sweep, length } = sdk.bulgeSegmentMetrics(a, z, b)
      assert.equal(sdk.polylineLength2([{ point: a, bulge: b }, z]), length)
      return [chord, radius, sweep, length]
    }
    case 'arc': {
      const arc = { type: 'ARC', startAngle: a, endAngle: z, clockwise: b, radius: r }
      return [sdk.arcSweep(arc), sdk.entityLength2(arc).value]
    }
    case 'circle': {
      const circle = { type: 'CIRCLE', radius: a }
      return [sdk.entityLength2(circle).value, sdk.entityArea2(circle).value]
    }
    case 'midpoint': return sdk.midpoint2(a, z)
    case 'path': return [sdk.polylineLength2(a.map((point, i) => ({ point, bulge: z[i] })), { closed: b })]
    default: throw Error('Unknown measurement ' + kind)
  }
}

const totals = {}
for (const [kind, args, expected] of rows) {
  assert.deepEqual(measure(kind, args), expected.map(Number), JSON.stringify([kind, args, expected]))
  totals[kind] = (totals[kind] ?? 0) + 1
}
assert.deepEqual(totals, { bulge: 3151, arc: 2100, circle: 1100, midpoint: 1000, path: 1400 })
console.log(totals)
