import assert from 'node:assert/strict'
import test from 'node:test'
import {linearFrameTrials} from '../packages/kjdraw-sdk/src/geometry/rounding.js'
import {
  computePlanarContourFrame, exportPlanarContourFrame, readPlanarContourFrame,
  verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const units = 'meter'
const ring = points => ({
  closed:true, vertices:points.map(([x,y]) => ({point:[x,y,0],bulge:0})),
})

// Add origin and local coordinates as integers in units of 2^-1074.
function ticks(x) {
  assert.ok(Number.isFinite(x))
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0,Math.abs(x))
  const bits = view.getBigUint64(0), exponent = bits >> 52n
  const fraction = bits & ((1n << 52n)-1n)
  const value = exponent ? ((1n << 52n)+fraction) << (exponent-1n) : fraction
  return x < 0 ? -value : value
}

function checkWorld({origin,localContours},expected) {
  assert.equal(localContours.length,1)
  const [outer] = localContours
  assert.equal(outer.closed,true)
  assert.equal(outer.hole ?? false,false)
  const actual = outer.vertices.map(({point,bulge}) => {
    assert.equal(bulge,0)
    return point.map((x,i) => ticks(origin[i])+ticks(x))
  })
  const target = expected.map(([x,y]) => [ticks(x),ticks(y),0n])
  const start = actual.findIndex(p => p.every((x,i) => x === target[0][i]))
  assert.ok(start >= 0)
  assert.deepEqual(actual.slice(start).concat(actual.slice(0,start)),target)
  return start
}

for (const rotated of [false,true]) {
  const label = rotated ? 'rotated reversed inputs with original collinear nodes' : 'partial shared edge'
  test(`difference retains every overlap node once for ${label}`, async () => {
    const a = [[0,0],[4,0],[4,4],[0,4]], b = [[4,1],[5,1],[5,3],[4,3]]
    const boundary = [[0,0],[4,0],[4,1],[4,3],[4,4],[0,4]]
    if (rotated) {
      // Each operand contributes a distinct cut and both supply [4,2].
      a.splice(2,0,[4,1.5],[4,2])
      b.push([4,2.5],[4,2])
      boundary.splice(3,0,[4,1.5],[4,2],[4,2.5])
    }
    const turn = ([x,y]) => [-y,x]
    const expected = rotated ? boundary.map(turn) : boundary
    const contours = [a,b].map(row => ring(rotated ? row.toReversed().map(turn) : row))
    const input = {operation:'difference',tolerance:1e-7,contours}
    const frame = await computePlanarContourFrame(input)
    assert.equal(frame.status,'verified_checked',frame.reason)
    assert.equal(frame.cumulativeDistanceUpper,0)
    assert.equal(frame.symmetricDifferenceUpper,0)
    checkWorld(frame,expected)

    for (const format of ['KJD','DXF','JSON']) {
      const file = await exportPlanarContourFrame(input,format,units)
      assert.equal(file.status,'verified_checked',file.reason ?? format)
      const read = data => readPlanarContourFrame(data,format,units)
      const verify = data => verifyPlanarContourFrameFile(input,data,format,units)
      const start = checkWorld(await read(file.data),expected)
      const proof = await verify(file.data)
      assert.equal(proof.status,'verified_checked',proof.reason ?? format)
      checkWorld(proof,expected)
      if (format !== 'JSON') continue

      // These edits leave the filled square unchanged. Only the node list differs.
      const edits = [2,expected.length-3,'insert']
      if (rotated) edits.push(4) // Original vertex shared by both operands.
      for (const edit of edits) {
        const data = JSON.parse(file.data)
        const vertices = data.localContours[0].vertices
        const index = (start + (edit === 'insert' ? 2 : edit)) % vertices.length
        if (edit === 'insert') {
          const next = vertices[(index+1)%vertices.length].point
          const point = vertices[index].point.map((x,i) => (x+next[i])/2)
          vertices.splice(index+1,0,{point,bulge:0})
        } else vertices.splice(index,1)
        const changed = JSON.stringify(data)
        assert.equal((await read(changed)).localContours[0].vertices.length,vertices.length)
        assert.deepEqual(await verify(changed),{status:'refused',reason:'frame-mismatch'},String(edit))
      }
    }
  })
}

test('restoration requires a positive overlap and an exact native support', () => {
  const square = ring([[0,0],[4,0],[4,4],[0,4]])
  const expected = [ring([[0,0],[4,0],[4,1],[4,3],[4,4],[0,4]])]
  const restore = other => linearFrameTrials([square,ring(other)],expected,1e-7,false).next().value.restore
  const overlap = restore([[4,1],[5,1],[5,3],[4,3]])
  assert.deepEqual(overlap([square]),expected)
  const tilted = ring([[0,0],[4,0],[4+2**-50,4],[0,4]])
  assert.deepEqual(overlap([tilted]),[tilted])
  // A single common point, even at the exact requested cut, cannot
  // establish a common span. Nor can an edge tilted by one binary64 step.
  for (const other of [
    [[4,1],[5,0],[5,2]],
    [[4,1],[5,1],[5,3],[4+2**-50,3]],
  ]) assert.deepEqual(restore(other)([square]),[square])
})

test('a short output subdivision does not authorize a short input edge', async () => {
  const y = 2**-24
  const b = ring([[4,y],[5,y],[5,3],[4,3]])
  const request = a => ({operation:'difference',tolerance:1e-7,contours:[ring(a),b]})
  const full = [[0,0],[4,0],[4,4],[0,4]]
  const result = await computePlanarContourFrame(request(full))
  assert.equal(result.status,'verified_checked',result.reason)
  checkWorld(result,[[0,0],[4,0],[4,y],[4,3],[4,4],[0,4]])
  assert.deepEqual(await computePlanarContourFrame(request([[0,0],[4,0],[4,y],[4,4],[0,4]])),
    {status:'refused',reason:'source-edge'})
})
