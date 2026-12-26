import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as sdk from '../packages/kjdraw-sdk/src/index.js'

const wasm = new URL('../web/public/kjcore/kjcore.wasm', import.meta.url)
const { instance } = await WebAssembly.instantiate(await readFile(wasm))

// Bulges and ARC use the shared SDK measurement path in both modes.
for (const registered of [false, true]) {
  test(`arc measurements with ${registered ? 'registered WASM' : 'JS reference'} backend`, () => {
    if (registered) sdk.registerGeometryBackend(sdk.createWasmGeometryBackend(instance))
    try {
      const tiny = Number.MIN_VALUE
      const start = [0, 0], end = [tiny, tiny]
      // Exact chord is sqrt(2) * tiny. Rounding that to tiny before
      // dividing by 4*b would lose almost 30% of the radius.
      for (const sign of [1, -1]) {
        const small = sdk.bulgeSegmentMetrics(start, end, sign * tiny)
        assert.equal(small.radius, Math.SQRT2 / 4)
        assert.equal(small.sweep, sign * 4 * tiny)
        assert.equal(small.length, tiny)
        const large = sdk.bulgeSegmentMetrics(start, end, sign * 2 ** 1023)
        assert.equal(large.radius, Math.SQRT2 * 2 ** -53)
        assert.equal(large.length, 9.865181867315367e-16)
        assert.equal(sdk.polylineLength2([{ point: start, bulge: sign * 2 ** 1023 }, end]), large.length)
        assert.equal(sdk.bulgeSegmentMetrics(end, start, sign).radius, tiny)
      }

      // Reduce the exact endpoint difference on the SDK turn grid.
      const delta = 2 ** -60, turn = 2 * Math.PI
      for (const clockwise of [true, false]) {
        const arc = { type: 'ARC', startAngle: clockwise ? delta : turn,
          endAngle: clockwise ? turn : delta, clockwise, radius: 2 ** 60 }
        assert.equal(sdk.arcSweep(arc), clockwise ? -delta : delta)
        assert.equal(sdk.entityLength2(arc).value, 1)
        assert.equal(sdk.arcSweep({ ...arc, startAngle: 0, endAngle: turn }), 0)
        assert.equal(sdk.arcSweep({ ...arc, fullCircle: true }), clockwise ? -turn : turn)
      }
      assert.equal(sdk.arcSweep({ startAngle: -Number.MAX_VALUE, endAngle: Number.MAX_VALUE }), 1.1613063042402274)
      // The squared radius alone rounds to zero, but pi * tiny / 4 rounds up.
      assert.equal(sdk.entityArea2({ type: 'CIRCLE', radius: 2 ** -538 }).value, tiny)
      assert.throws(() => sdk.arcSweep({ startAngle: NaN }), /finite/)
    } finally {
      if (registered) sdk.unregisterGeometryBackend()
    }
  })
}
