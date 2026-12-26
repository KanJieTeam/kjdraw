import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computeAlgebraicBoolean, computePlanarContourFrame,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrame,
  verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const tolerance = 1e-7
const triangle = [[0,0],[4,0],[4,4]]
const exterior = (t,x=4) => [[x,t],[5,-1],[5,1]]
const boundary = t => [[0,0],[4,0],[4,t],[4,4]]
const ring = row => ({closed:true,vertices:row.map(([x,y]) => ({point:[x,y,0],bulge:0}))})
const request = (a,b) => ({operation:'difference',tolerance,contours:[ring(a),ring(b)]})
const mismatch = {status:'refused',reason:'frame-mismatch'}

// Add origin and local coordinates exactly on the binary64 subnormal grid.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0,Math.abs(x))
  const bits = view.getBigUint64(0), exp = bits >> 52n
  const mantissa = bits & ((1n << 52n)-1n)
  const value = exp ? ((1n << 52n)+mantissa) << (exp-1n) : mantissa
  return x < 0 ? -value : value
}

function checkCycle({origin,localContours},expected) {
  assert.equal(localContours.length,1)
  const [outer] = localContours
  assert.equal(outer.closed,true)
  assert.equal(outer.hole ?? false,false)
  const points = outer.vertices.map(({point,bulge}) => {
    assert.equal(bulge,0)
    return point.map((v,i) => ticks(v)+ticks(origin[i]))
  })
  const target = expected.map(([x,y]) => [ticks(x),ticks(y),0n])
  const start = points.findIndex(p => p.every((v,i) => v === target[0][i]))
  assert.ok(start >= 0)
  assert.deepEqual(points.slice(start).concat(points.slice(0,start)),target)
  return start
}

async function checkFrame(input,expected) {
  const frame = await computePlanarContourFrame(input)
  assert.equal(frame.status,'verified_checked',frame.reason)
  assert.equal(frame.tolerance,tolerance)
  assert.equal(frame.cumulativeDistanceUpper,0)
  assert.equal(frame.symmetricDifferenceUpper,0)
  checkCycle(frame,expected)
}

for (const t of [2**-24,tolerance,2**-32,2**-49,Number.MIN_VALUE]) {
  test(`exterior tip at height ${t} survives as one exact output node`, async () => {
    const input = request(triangle,exterior(t))
    assert.equal((await computeAlgebraicBoolean(input)).points.length,4)
    // The exact set alone cannot distinguish the missing subdivision.
    for (const row of [triangle,boundary(t)])
      assert.equal(certifyPlanarBoolean(input,[ring(row)]).status,'verified_exact')
    await checkFrame(input,boundary(t))
  })

  test(`the same subdivision at height ${t} is too short as an input edge`, async () => {
    const input = request(boundary(t),exterior(t))
    assert.deepEqual(await computePlanarContourFrame(input),{status:'refused',reason:'source-edge'})
  })
}

for (const [label,transform,expected] of [
  ['reversed traversal',row => row.toReversed(),row => row],
  ['reflection',row => row.map(([x,y]) => [y,x]),row => row.map(([x,y]) => [y,x]).reverse()],
  ['diagonal support',row => row.map(([x,y]) => [x-y,x+y])],
]) {
  test(`exterior tip keeps its directed cycle after ${label}`, async () => {
    const t = 2**-24
    const input = request(transform(triangle),transform(exterior(t)))
    await checkFrame(input,(expected ?? transform)(boundary(t)))
  })
}

test('the two binary64 neighbors of x=4 distinguish a gap from penetration', async () => {
  const t = 2**-24
  const outside = request(triangle,exterior(t,4+2**-50))
  assert.equal((await computeAlgebraicBoolean(outside)).points.length,3)
  await checkFrame(outside,triangle)
  const inside = request(triangle,exterior(t,4-2**-51))
  assert.equal((await computeAlgebraicBoolean(inside)).points.length,6)
  for (const row of [triangle,boundary(t)])
    assert.equal(certifyPlanarBoolean(inside,[ring(row)]).reason,'cell-disagreement')
  assert.deepEqual(await computePlanarContourFrame(inside),{status:'refused',reason:'inexact-frame'})
})

for (const format of ['JSON','KJD','DXF']) {
  test(`${format} accepts a cyclic start change and rejects losing or moving the tip`, async () => {
    const t = 2**-24, units = 'meter'
    const input = request(triangle,exterior(t))
    const file = await exportPlanarContourFrame(input,format,units)
    assert.equal(file.status,'verified_checked',file.reason)
    const decoded = structuredClone(await readPlanarContourFrame(file.data,format,units))
    const verify = data => format === 'JSON'
      ? verifyPlanarContourFrameFile(input,JSON.stringify({...JSON.parse(file.data),...data}),format,units)
      : verifyPlanarContourFrame(input,data)
    const [outer] = decoded.localContours
    outer.vertices.push(outer.vertices.shift())
    const tip = (checkCycle(decoded,boundary(t))+2)%4
    const checked = await verify(decoded)
    assert.equal(checked.status,'verified_checked',checked.reason)
    checkCycle(checked,boundary(t))
    for (const edit of ['delete','slide','reverse']) {
      const changed = structuredClone(decoded)
      const vertices = changed.localContours[0].vertices
      if (edit === 'delete') vertices.splice(tip,1)
      if (edit === 'slide') vertices[tip].point[1] += t
      if (edit === 'reverse') vertices.reverse()
      assert.deepEqual(await verify(changed),mismatch,edit)
    }
  })
}

// Uniform enlargement would put the far endpoint beyond the permitted
// coordinate range. The file must still retain this single subnormal tick.
test('the smallest exterior tip survives each standalone file', async () => {
  const t = Number.MIN_VALUE
  const input = request(triangle,exterior(t))
  for (const format of ['JSON','KJD','DXF']) {
    const file = await exportPlanarContourFrame(input,format,'meter')
    assert.equal(file.status,'verified_checked',file.reason)
    const decoded = await readPlanarContourFrame(file.data,format,'meter')
    checkCycle(decoded,boundary(t))
    assert.deepEqual(await verifyPlanarContourFrameFile(input,file.data,format,'meter'),file.frame)
  }
})
