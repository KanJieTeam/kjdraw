import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'

const tiny = Number.MIN_VALUE, e = 2**-29, w = 1+e, tolerance = 1e-7
const formats = ['JSON', 'KJD', 'DXF']

// At q=51 the old order spent 15 solves at zero and one at [-8388607,0].
// Its first exact result was solve 17. Allow any exact origin within budget.
function sample(q, { swap = false, direction = 1, reverse = false, gap = 8 } = {}) {
  const x = 2**q*tiny
  const a = [[-(2**24),x],[w,x],[-e,x+gap*tiny],[-.25,x+16*tiny],[-(2**23),2]]
  const b = [[0,x],[.25,x+2*tiny],[.5,x+3*tiny],[w,x],[1,-2],[.5,-2]]
  const ring = points => ({
    closed: true, vertices: points.map(([u,v]) => ({
      point: swap ? [direction*v,u,0] : [u,direction*v,0], bulge: 0,
    })),
  })
  const target = ring(swap !== (direction < 0) ? b.slice(0,4) : [b[0],b[3],b[2],b[1]])
  const contours = [a,b].map(points => ring(reverse ? points.slice().reverse() : points))
  return { input: { operation: 'intersection', tolerance, contours }, target }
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

function checkCycle({ origin, localContours }, target) {
  assert.equal(origin[2],0)
  assert.equal(localContours.length,1)
  const [loop] = localContours
  assert.equal(loop.closed,true)
  if ('hole' in loop) assert.equal(loop.hole,false)
  assert.equal(loop.vertices.length,4)
  // Add in 2^-1074 ticks so rounding cannot hide a changed world vertex.
  const world = loop.vertices.map(({point,bulge}) => {
    assert.equal(bulge,0)
    return point.map((v,i) => ticks(v)+ticks(origin[i]))
  })
  const expected = target.vertices.map(v => v.point.map(ticks))
  const start = world.findIndex(p => p.every((v,i) => v === expected[0][i]))
  assert.ok(start >= 0)
  assert.deepEqual(world.slice(start).concat(world.slice(0,start)),expected)
}

function checkFrame(frame, target) {
  assert.equal(frame.status,'verified_checked',frame.reason)
  assert.equal(frame.tolerance,tolerance)
  assert.equal(frame.cumulativeDistanceUpper,0)
  assert.equal(frame.symmetricDifferenceUpper,0)
  checkCycle(frame,target)
}

for (const q of [41,50,51]) for (const swap of [false,true]) {
  for (const direction of [1,-1]) for (const reverse of [false,true]) {
    test(`origin budget q=${q}, ${swap ? 'yx' : 'xy'}, direction=${direction}, reverse=${reverse}`, async () => {
      const { input, target } = sample(q,{swap,direction,reverse})
      assert.equal(certifyPlanarBoolean(input,[target]).status,'verified_exact')
      checkFrame(await computePlanarContourFrame(input),target)
    })
  }
}

for (const format of formats) {
  test(`${format} preserves the four directed vertices at q=51`, async () => {
    const { input, target } = sample(51)
    const file = await exportPlanarContourFrame(input,format,'meter')
    assert.equal(file.status,'verified_checked',file.reason)
    checkFrame(file.frame,target)
    const decoded = await readPlanarContourFrame(file.data,format,'meter')
    checkCycle(decoded,target)
    checkFrame(await verifyPlanarContourFrame(input,decoded),target)
  })
}

test('changing the origin cannot make a non-dyadic cut exact', async () => {
  // At a four-tick gap the cut's x coordinate is (3+2e)/(8*(1+e)).
  // Its reduced denominator retains the odd factor 2^29+1.
  const { input, target } = sample(51,{gap:4})
  assert.equal(certifyPlanarBoolean(input,[target]).status,'unverified')
  const refused = { status:'refused', reason:'inexact-frame' }
  assert.deepEqual(await computePlanarContourFrame(input),refused)
  for (const format of formats)
    assert.deepEqual(await exportPlanarContourFrame(input,format,'meter'),refused,format)
})
