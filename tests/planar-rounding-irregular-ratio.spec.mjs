import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, computePlanarContours, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'

const unit = 1n << 52n
const ticks = x => BigInt(x * 2 ** 52)
function scalar(x) {
  const value = Number(x) * 2 ** -52
  assert.equal(ticks(value), x)
  return value
}
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [scalar(x),scalar(y),0], bulge: 0 })),
})

function sample(d) {
  const shear = (x,y) => [x+y, 2n*x+y]
  const A = [[0n,0n], [3n*unit,0n], [unit,8n*unit]].map(([x,y]) => shear(x,y))
  const B = [shear(unit,-unit), shear(unit+d,unit), shear(unit+2n*d,-unit), shear(unit+d,7n*unit)]
  // Before the shear, the flanks rise by 8 or 2 from y=-1. Their
  // intersections with y=0 are at offsets (1,4,12,15) * d/8 from x=1.
  const [p,q,u,v] = [1n,4n,12n,15n].map(k => shear(unit + k*d/8n, 0n))
  const expected = [p,B[3],v,u,B[1],q] // The shear reverses orientation.
  const split = [[A[0],p,q,u,v,A[1],A[2]], [B[0],q,B[1],u,B[2],v,B[3],p], expected]
  const input = { operation: 'intersection', tolerance: 1e-7, contours: [ring(A),ring(B)] }
  return { input, expected, split }
}

const original = sample(unit >> 48n)
const expanded = sample(unit >> 7n)
const sign = d => d < 0n ? -1 : d > 0n ? 1 : 0
function signs(rows) {
  const points = rows.flat()
  return rows.flatMap(row => row.flatMap(([x,y],i) => {
    const [a,b] = row[(i+1) % row.length]
    return points.map(([u,v]) => sign((a-x)*(v-y) - (b-y)*(u-x)))
  }))
}

function checkCycle(contours, expected, origin = [0,0,0]) {
  assert.equal(origin[2], 0)
  assert.equal(contours.length, 1)
  const [{ closed,vertices }] = contours
  assert.equal(closed, true)
  assert.equal(vertices.length, 6)
  const points = vertices.map(({ point: [x,y,z],bulge }) => {
    assert.equal(z, 0)
    assert.equal(bulge, 0)
    return [ticks(x)+ticks(origin[0]), ticks(y)+ticks(origin[1])]
  })
  const start = points.findIndex(([x,y]) => x === expected[0][0] && y === expected[0][1])
  assert.notEqual(start, -1)
  assert.deepEqual(points.slice(start).concat(points.slice(0,start)), expected)
  return points
}

test('parallel expansion preserves all four 3:8:3 cuts and certifies both native and restored cycles', async () => {
  // Parallel displacements make each determinant affine in time. Include
  // the split source edges and every output edge, including zero signs.
  const before = original.split.flat()
  const after = expanded.split.flat()
  for (const [i,[x,y]] of before.entries()) {
    const [a,b] = after[i]
    assert.equal(b-y, 2n*(a-x))
    for (const [j,[u,v]] of before.entries()) {
      assert.equal(sign(a-after[j][0]), sign(x-u))
      assert.equal(sign(b-after[j][1]), sign(y-v))
    }
  }
  assert.deepEqual(signs(expanded.split), signs(original.split))
  const { contours } = await computePlanarContours(expanded.input)
  const native = checkCycle(contours, expanded.expected)
  assert.equal(certifyPlanarBoolean(expanded.input, contours).status, 'verified_exact')

  // The pre-shear abscissa is y-x. Contract its offset from 1 by 2^41.
  const restored = native.map(([x,y]) => {
    const offset = y-x-unit
    assert.equal(offset % (1n << 41n), 0n)
    const delta = offset - (offset >> 41n)
    return [x-delta, y-2n*delta]
  })
  const output = [ring(restored)]
  checkCycle(output, original.expected)
  const proof = certifyPlanarBoolean(original.input, output)
  assert.equal(proof.status, 'verified_exact', proof.reason)
  assert.equal(proof.symmetricDifferenceAreaBound, 0)
})

test('moving the first cut one ulp along the shared support changes the exact set', () => {
  const bad = structuredClone(original.expected)
  bad[0][0] += 1n
  bad[0][1] += 2n
  const proof = certifyPlanarBoolean(original.input, [ring(bad)])
  assert.equal(proof.status, 'unverified')
  assert.equal(proof.reason, 'cell-disagreement')
})

test('public frame retains the six directed vertices at the original 3:8:3 spacing', async () => {
  const frame = await computePlanarContourFrame(original.input)
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.tolerance, original.input.tolerance)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  checkCycle(frame.localContours, original.expected, frame.origin)

  const reversed = structuredClone(frame.localContours)
  reversed[0].vertices.reverse()
  assert.deepEqual(await verifyPlanarContourFrame(original.input, {
    origin: frame.origin, localContours: reversed,
  }), { status: 'refused', reason: 'frame-mismatch' })
})
