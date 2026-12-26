import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, exportPlanarContourApproximation,
  verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 6e6, unit = 2 ** -30

// Before shearing, the two strip boundaries are x+y=0 and x+y=5
// in local ulps. Intersect them with 2x-3y=10i+k for k=1,...,4.
// The shear adds m*(x+y) to x, an integer on both boundaries.
function sample(m, transpose) {
  function ring(points) {
    return {closed:true, vertices:points.map(([x,y]) => ({
      point: [origin+(transpose ? y : x)*unit,origin+(transpose ? x : y)*unit,0], bulge:0,
    }))}
  }
  const a = [], b = [[-5,5],[45,-45],[48,-43],[-2,7]], witness = []
  const width = 3+5*m
  for (let i=0; i<7; i++) {
    for (let k=1; k<=4; k++) {
      const u = 10*i+k, hi = 30+(3*k%5)
      const end = (i === 0 && k === 1) || (i === 6 && k === 4)
      const lo = hi-35-(end ? 10 : 0)
      for (const v of k%2 ? [lo,hi] : [hi,lo]) a.push([(u+3*v)/5,(2*v-u)/5])
    }
    // The two rings in a pair must compete for the same four corners.
    // Their candidate boxes overlap the next pair in X and Y. In contrast,
    // 2x-width*y spans [0,width+2] and shifts by 2*(width+2) per pair.
    for (const dy of [0,-1]) {
      const row = [[0,0],[1,0],[width+1,2],[width,2]].map(([x,y]) => [x+2*i,y-2*i+dy])
      witness.push(ring(transpose ? row.reverse() : row))
    }
  }
  const contours = [a,b].map(row => ring(row.map(([x,y]) => [x+m*(x+y),y])))
  return {input:{operation:'intersection',tolerance:1e-7,contours},witness}
}

function cycles(rows) {
  return rows.map(({vertices}) => {
    const row = vertices.map(({point,bulge}) => [point,bulge])
    return row.map((_,i) => JSON.stringify(row.slice(i).concat(row.slice(0,i)))).sort()[0]
  }).sort()
}

function bounds(result) {
  assert.equal(result.status,'verified_checked',result.reason)
  // In each pair the nearest choices cost 24/5 ulp. Four collisions
  // force at least one additional fifth each. All seven pairs attain it.
  assert.deepEqual(result.cumulativeDistanceUpper,{n:'49',d:'1342177280'})
  assert.deepEqual(result.maxDistanceUpper,{n:'1',d:'1073741824'})
}

for (const m of [0,1,17]) for (const transpose of [false,true]) {
  test(`14 slanted rings preserve the minimum at shear ${m}, transpose=${transpose}`, async () => {
    const {input,witness} = sample(m,transpose)
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length,56)
    bounds(checkRoundingReplay(graph,witness,input.tolerance,'cumulative'))
    for (const budget of ['cumulative','boundary']) {
      const result = await computePlanarContourApproximation(input,{budget})
      bounds(result)
      assert.deepEqual(cycles(result.contours),cycles(witness))
      input.contours.reverse()
      for (const {vertices} of input.contours) vertices.reverse()
    }
  })
}

test('one binary64 step brackets the minimum for seven interacting pairs', async () => {
  const {input} = sample(17,true)
  const below = (196n << 47n)/5n
  input.tolerance = Number(below)*2 ** -77
  assert.deepEqual(await computePlanarContourApproximation(input),{status:'refused',reason:'tolerance'})
  input.tolerance = Number(below+1n)*2 ** -77
  bounds(await computePlanarContourApproximation(input))
})

test('standalone files retain the sheared world vertices and all orientations', async () => {
  const {input,witness} = sample(17,true)
  for (const format of ['JSON','KJD','DXF']) {
    const file = await exportPlanarContourApproximation(input,format,'meter')
    assert.equal(file.status,'verified_checked',file.reason)
    const replay = await verifyPlanarContourApproximationFile(input,file.data,format,'meter')
    bounds(replay)
    assert.deepEqual(cycles(replay.contours),cycles(witness))
  }
})
