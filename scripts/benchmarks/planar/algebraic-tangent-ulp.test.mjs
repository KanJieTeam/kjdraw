import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicNetwork } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

// Synthetic arrangements only. Counts and use multiplicities are analytic,
// independent of the implementation. This does not verify each coordinate
// or face winding. Scaling by powers of two keeps the construction exact.
function fixture(t, step) {
  const distance = new Float64Array([10 * t])
  new BigUint64Array(distance.buffer)[0] += BigInt(step)
  const disk = (x, clockwise) => ({ center: [x, 0, 0], radius: 5 * t, clockwise })
  const left = disk(0, false), right = disk(distance[0], true)
  const span = (x, y, u, v, bulge = 0) => ({
    start: [x * t, y * t, 0], end: [u * t, v * t, 0], bulge,
  })
  return [
    left, right,
    { ...left, startAngle: 0, endAngle: Math.PI },
    { ...right, startAngle: Math.PI, endAngle: 0 },
    span(-10, 0, 25, 0), span(-10, 5, 25, 5), span(5, -7, 5, 7),
    // Both arcs are on x²+y²=25 before scaling. The second is a major arc.
    span(4, 3, -4, 3, 0.5), span(-4, 3, 4, 3, 2), span(5, 0, -5, 0, 1),
  ]
}

function expected(step) {
  const cross = Number(step < 0), touch = Number(step === 0)
  // Two disks and two horizontal lines. A shared seam merges a vertex
  // and a span of y=0. Two crossing points split both disks.
  let vertices = 10 - touch + 2 * cross
  let edges = 14 - touch + 4 * cross
  // x=5 adds two ends and a vertex at y=5. The y=0 seam is already
  // present. Only the closer disk has two extra hits on this line.
  vertices += 3 + 2 * cross
  edges += 4 + 4 * cross
  // The overlapping arcs contribute just two extra endpoints.
  vertices += 2
  edges += 2
  const faces = edges - vertices + 2 // Connected, including the unbounded face.
  const uses = [
    5 + 2 * cross, 3 + 4 * cross, 4 + cross, 2 + 2 * cross,
    5 - touch, 4, 3 + 2 * cross, 2, 3 + 2 * cross, 4 + cross,
  ]
  return { vertices, edges, faces, uses }
}

test('coincident arcs, opposite directions and circle tangency at ±1 ULP', async () => {
  const powers = [-1074, -1073, -1070, -1050, -1024, -1000, -780, -680, -512,
    -160, -60, -32, -1, 0, 1, 12, 20, 25]
  for (const e of powers) for (const step of [-1, 0, 1]) for (const reverse of [false, true]) {
    const input = fixture(2 ** e, step)
    const graph = await computeAlgebraicNetwork(reverse ? input.reverse() : input)
    const uses = Array(input.length).fill(0)
    for (const edge of graph.edges) for (const use of edge.uses) uses[use.source]++
    if (reverse) uses.reverse()
    assert.deepEqual({
      vertices: graph.points.length, edges: graph.edges.length, faces: graph.faces.length, uses,
    }, expected(step), JSON.stringify({ e, step, reverse }))
  }
})
