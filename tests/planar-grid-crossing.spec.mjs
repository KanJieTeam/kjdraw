import test from 'node:test'
import assert from 'node:assert/strict'
import { computeAuditedAlgebraicNetwork } from '../packages/kjdraw-sdk/src/index.js'

// A cluster of tips moves by less than one grid step across a horizontal
// segment. Both assignments satisfy the chord budget. Only one closes a
// face against the tangent, so endpoint order and distance alone cannot
// certify the choice. Test both orientations and both sides of the pole.
for (const bits of [96, 192, 768]) {
  for (const sign of [-1, 1]) {
    for (const reverse of [false, true]) {
      test(`grid preserves a face at a stationary crossing, bits=${bits} sign=${sign} reverse=${reverse}`, async () => {
        const step = 2 ** -bits
        const n = sign < 0 ? 8 : 4
        const height = sign * 20.125 * step
        function line(start, end) {
          return reverse ? { start: end, end: start, bulge: 0 } : { start, end, bulge: 0 }
        }
        for (const center of [20.03125, 20.25]) {
          const arcs = Array.from({ length: n }, (_, j) => {
            const angle = sign * (center + j / 128) * step
            return {
              center: [0, 0, 0], radius: 1,
              startAngle: reverse ? angle : 0,
              endAngle: reverse ? 0 : angle,
              clockwise: reverse !== (sign < 0)
            }
          })
          const sources = [...arcs, line([0.75, height, 0], [1.25, height, 0]), line([1, -0.5, 0], [1, 0.5, 0])]
          if (reverse) sources.reverse()
          const { network } = await computeAuditedAlgebraicNetwork(sources, {
            maxAngularBits: bits, contactRecovery: 'grid'
          })
          const crossed = Number(center > 20.125)
          assert.equal(network.points.length, n + 6 + crossed)
          assert.equal(network.edges.length, n + 5 + 2 * crossed)
          assert.equal(network.walks.length, 1 + crossed)
          assert.equal(network.faces.length, 1 + crossed)
          // Crossing splits the segment and all n uses of the same arc.
          assert.equal(network.edges.reduce((sum, edge) => sum + edge.uses.length, 0),
            n * (n + 1) / 2 + 5 + (n + 1) * crossed)
        }
      })
    }
  }
}
