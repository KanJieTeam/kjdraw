import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'

const tolerance = 1e-7, tiny = Number.MIN_VALUE
const formats = ['JSON', 'KJD', 'DXF']
const ring = points => ({
  closed: true, vertices: points.map(([x,y]) => ({ point: [x,y,0], bulge: 0 })),
})

// Moving just one far support breaks the contact on y=x. The other two
// contacts split off thin triangles along the top and left edges.
function sample(M, y = tiny) {
  const a = [[-M,-M],[4,4],[-M,4]]
  const b = [[tiny,y],[4-2**-16,4],[-M,4-2**-44]]
  return { operation: 'difference', tolerance, contours: [ring(a),ring(b)] }
}

const bytes = Buffer.alloc(8)
function ticks(x) {
  assert.ok(Number.isFinite(x))
  bytes.writeDoubleBE(Math.abs(x))
  const bits = bytes.readBigUInt64BE(), exponent = bits >> 52n
  const fraction = bits & ((1n << 52n)-1n)
  const value = exponent ? ((1n << 52n) + fraction) << (exponent-1n) : fraction
  return x < 0 ? -value : value
}

function checkCycles({ origin, localContours }, M) {
  // Build the expected world points directly in 2^-1074 units.
  const far = -(BigInt(M) << 1074n), top = 4n << 1074n
  const r = [1n,1n], p = [top-(1n << 1058n),top], q = [far,top-(1n << 1030n)]
  const expected = [[[far,far],r,q],[[top,top],p,r],[[far,top],q,p]]
  assert.equal(origin[2],0)
  assert.equal(localContours.length,3)
  const loops = localContours.map(loop => {
    assert.equal(loop.closed,true)
    if ('hole' in loop) assert.equal(loop.hole,false)
    assert.equal(loop.vertices.length,3)
    return loop.vertices.map(({point:[x,y,z],bulge}) => {
      assert.equal(z,0)
      assert.equal(bulge,0)
      return [ticks(x)+ticks(origin[0]),ticks(y)+ticks(origin[1])]
    })
  })
  for (const want of expected) {
    const atCorner = ([x,y]) => x === want[0][0] && y === want[0][1]
    const index = loops.findIndex(loop => loop.some(atCorner))
    assert.notEqual(index,-1)
    const [loop] = loops.splice(index,1)
    const start = loop.findIndex(atCorner)
    const [a,b,c] = loop.slice(start).concat(loop.slice(0,start))
    assert.deepEqual([a,b,c],want)
    assert.ok((b[0]-a[0])*(c[1]-a[1]) > (b[1]-a[1])*(c[0]-a[0]))
  }
}

function checkFrame(frame, M) {
  assert.equal(frame.status,'verified_checked',frame.reason)
  assert.equal(frame.tolerance,tolerance)
  assert.equal(frame.cumulativeDistanceUpper,0)
  assert.equal(frame.symmetricDifferenceUpper,0)
  checkCycles(frame,M)
}

for (const M of [2**27,1e9]) {
  test(`paired far supports retain three directed triangles at M=${M}`, async () => {
    const input = sample(M)
    const [a,b] = input.contours.map(loop => loop.vertices.map(v => v.point))
    const expected = [[a[0],b[0],b[2]],[a[1],b[1],b[0]],[a[2],b[2],b[1]]].map(ring)
    const proof = certifyPlanarBoolean(input,expected)
    assert.equal(proof.status,'verified_exact',proof.reason)
    assert.equal(proof.symmetricDifferenceAreaBound,0)
    checkFrame(await computePlanarContourFrame(input),M)
  })

  for (const format of formats) {
    test(`${format} preserves all three shared vertices at M=${M}`, async () => {
      const input = sample(M)
      const file = await exportPlanarContourFrame(input,format,'meter')
      assert.equal(file.status,'verified_checked',file.reason)
      checkFrame(file.frame,M)
      const decoded = await readPlanarContourFrame(file.data,format,'meter')
      checkCycles(decoded,M)
      checkFrame(await verifyPlanarContourFrame(input,decoded),M)
    })
  }

  test(`a one-tick move off the diagonal forces a non-dyadic cut at M=${M}`, async () => {
    // The first edge now crosses y=x at y = 4 / (2^1058 + 1).
    const input = sample(M,0)
    const refused = { status:'refused', reason:'inexact-frame' }
    assert.deepEqual(await computePlanarContourFrame(input),refused)
    for (const format of formats)
      assert.deepEqual(await exportPlanarContourFrame(input,format,'meter'),refused,format)
  })
}
