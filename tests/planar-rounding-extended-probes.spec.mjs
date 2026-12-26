import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicBoolean, computePlanarContourFrame } from '../packages/kjdraw-sdk/src/index.js'

const h = 2**-50
const families = {
  cross: {
    a: [[-5,-2],[5,-2],[5,4-h],[4,4-h],[0,-h],[-4,4-h],[-5,4-h]],
    b: left => [[left,0],[6,0],[6,3],[left,3]],
    cycles: [
      [[5,0],[5,3],[3+h,3],[h,0]],
      [[-h,0],[-3-h,3],[-5,3],[-5,0]],
    ],
  },
  turn: {
    a: [[-5,-6],[5,-6],[5,4-h],[4,4-h],[0,-h],[-2,-4],[2,4],[-5,4]],
    b: left => [[left,-9],[-2,-8-4*h],[2,8-4*h],[left,9]],
    cycles: [[[-5,-6],[-1.5+h,-6],[h,0],[0,-h],[-2,-4],[2*h,4*h],[1+h,4],[-5,4]]],
  },
}

// Reconstruct the sum before removing the translation. Adding the two
// doubles in world space would erase the very cuts under test.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0,Math.abs(x))
  const bits = view.getBigUint64(0), exp = bits >> 52n
  const fraction = bits & ((1n << 52n)-1n)
  const value = exp ? ((1n << 52n)+fraction) << (exp-1n) : fraction
  return x < 0 ? -value : value
}

// Ignore only the loop order and cyclic start. Retain every directed
// vertex, including any unexpected collinear construction point.
function cycles(rows) {
  return rows.map(row => row.map((_,i) =>
    row.slice(i).concat(row.slice(0,i)).join('|')).sort()[0]).sort()
}

for (const [name,family] of Object.entries(families)) {
  for (const left of [-7,-10,-26,-100]) for (const shift of [5e8,-5e8]) {
    test(`${name} retains only exact cuts at left=${left}, shift=${shift}`, async () => {
      const contours = [family.a,family.b(left)].map(row => ({
        closed:true,vertices:row.map(([x,y]) => ({point:[shift+x,y,0],bulge:0})),
      }))
      const input = {operation:'intersection',tolerance:1e-7,contours}
      const expected = cycles(family.cycles.map(row => row.map(([x,y]) => [ticks(shift)+ticks(x),ticks(y)])))
      const graph = await computeAlgebraicBoolean(input)
      assert.equal(graph.points.length,8)
      const exact = graph.loops.map(loop => loop.map(edge => {
        const p = graph.points[graph.edges[edge].from]
        return [p.x,p.y].map(v => {
          const n = BigInt(v) << BigInt(graph.exponent+1074)
          assert.equal(n%BigInt(p.w),0n)
          return n/BigInt(p.w)
        })
      }))
      assert.deepEqual(cycles(exact),expected)

      const frame = await computePlanarContourFrame(input)
      assert.equal(frame.status,'verified_checked',frame.reason)
      assert.equal(frame.tolerance,input.tolerance)
      assert.equal(frame.cumulativeDistanceUpper,0)
      assert.equal(frame.symmetricDifferenceUpper,0)
      const actual = frame.localContours.map(r => {
        assert.equal(r.closed,true)
        assert.equal(r.hole,false)
        return r.vertices.map(({point,bulge}) => {
          assert.equal(bulge,0)
          assert.equal(ticks(frame.origin[2])+ticks(point[2]),0n)
          return [0,1].map(i => ticks(frame.origin[i])+ticks(point[i]))
        })
      })
      assert.deepEqual(cycles(actual),expected)
    })
  }
}
