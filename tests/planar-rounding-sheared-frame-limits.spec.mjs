import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourFrame,
  exportPlanarContourApproximation, verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkCells } from '../scripts/benchmarks/planar/algebraic-graph-check.mjs'

const h = 2**-50
const a = [[-5,-6],[5,-6],[5,4-h],[4,4-h],[0,-h],[-2,-4],[2,4],[-5,4]]
const b = [[-6,-9],[-2,-8-4*h],[2,8-4*h],[-6,9]]

// Check the actual binary64 input after shearing. Some shears round a
// source ordinate, so transforming the unsheared result is not an oracle.
function input(m, shift, swap) {
  const contours = [a,b].map(row => ({
    closed:true,
    vertices:row.map(([x,y]) => {
      const u = x+shift, v = y+m*x
      return {point:swap ? [v,u,0] : [u,v,0],bulge:0}
    }),
  }))
  return {operation:'intersection',tolerance:1e-7,contours}
}

// A sum of two finite doubles is dyadic. Removing every factor of
// two from w leaves a divisor that must divide both numerators.
function nonDyadic({x,y,w}) {
  let odd = BigInt(w)
  assert.ok(odd > 0n)
  while (!(odd & 1n)) odd >>= 1n
  return BigInt(x)%odd !== 0n || BigInt(y)%odd !== 0n
}

function incompatibleOrigins(graph, axis) {
  assert.ok(graph.exponent >= -52)
  const values = graph.points.map(p => {
    const n = BigInt(p[axis]) << BigInt(graph.exponent + 52)
    assert.equal(n % BigInt(p.w),0n)
    return n / BigInt(p.w)
  })
  // Work in ticks of 2^-52. Any two world ordinates at least 8 apart
  // force at least one local magnitude >= 4, a multiple of four ticks.
  // If both world values have the same residue mod 4, the origin must
  // have that residue too, even if we allowed an arbitrary real origin.
  const required = new Set()
  for (const x of values) for (const y of values) {
    if (x-y >= (8n << 52n) && (x-y)%4n === 0n) required.add(x & 3n)
  }
  assert.ok(required.size > 1,'two distant pairs force incompatible residues')
}

for (const m of [-5.5,-5.25,-5,-4,-3,-0.75,-0.5,-0.25,0.25,0.5,0.75]) {
  test(`one exact local frame cannot encode shear ${m} at height 2^-50`, async () => {
    for (const shift of [-5e8,0,5e8]) for (const swap of [false,true]) {
      const req = input(m,shift,swap)
      const graph = await computeAlgebraicBoolean(req)
      const contours = req.contours.map(c => c.vertices.map(({point:[x,y]}) => [x,y,0]))
      checkCells({operation:req.operation,contours},graph)
      assert.equal(graph.points.length,8)
      assert.ok(graph.points.every(p => !BigInt(p.u) && !BigInt(p.v)))
      assert.equal(graph.points.some(nonDyadic),m <= -3)
      if (m > -3) incompatibleOrigins(graph,swap ? 'x' : 'y')
      assert.deepEqual(await computePlanarContourFrame(req),{status:'refused',reason:'inexact-frame'})

      // A refusal of an exact frame does not preclude an explicitly
      // requested world approximation within the original cumulative cap.
      const format = shift < 0 ? 'KJD' : shift > 0 ? 'DXF' : 'JSON'
      const file = await exportPlanarContourApproximation(req,format,'meter')
      assert.equal(file.status,'verified_checked',file.reason)
      assert.equal(file.geometry.budget,'cumulative')
      assert.equal(file.geometry.tolerance,1e-7)
      const {n,d} = file.geometry.cumulativeDistanceUpper
      assert.ok(BigInt(n) > 0n)
      assert.ok((BigInt(n)<<76n) <= BigInt(1e-7 * 2**76)*BigInt(d))
      const proof = await verifyPlanarContourApproximationFile(req,file.data,format,'meter')
      assert.deepEqual(proof,file.geometry)
    }
  })
}
