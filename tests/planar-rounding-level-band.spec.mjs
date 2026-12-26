import assert from 'node:assert/strict'
import test from 'node:test'
import { certifyPlanarBoolean, computePlanarContourFrame } from '../packages/kjdraw-sdk/src/index.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

const tiny = Number.MIN_VALUE, h = 3*tiny, w = 1 + 2**-52, tolerance = 1e-7
const ring = points => ({
  closed:true, vertices:points.map(([x,y]) => ({point:[x,y,0],bulge:0})),
})
const target = [ring([[0,0],[w,0],[.5,h]])]
function sample(u) {
  return {
    operation:'intersection', tolerance,
    contours:[
      ring([[-2,0],[w,0],[1-w,2*u],[-.25,4*u],[-.5,2]]),
      ring([[0,0],[.5,h],[w,0],[1,-2],[.5,-2]]),
    ],
  }
}

// Express both construction and world coordinates in units of 2^-1074.
const bytes = Buffer.alloc(8)
function ticks(x) {
  bytes.writeDoubleBE(Math.abs(x))
  const word = bytes.readBigUInt64BE(), exponent = word >> 52n
  const fraction = word & ((1n << 52n)-1n)
  const value = exponent ? ((1n << 52n) + fraction) << (exponent-1n) : fraction
  return x < 0 ? -value : value
}

function signs(rings) {
  const rows = rings.map(r => r.vertices.map(v => v.point.map(ticks)))
  const points = rows.flat()
  return rows.flatMap(row => row.flatMap(([x,y],i) => {
    const [a,b] = row[(i+1)%row.length]
    return points.map(([p,q]) => {
      const det = (a-x)*(q-y) - (b-y)*(p-x)
      return det > 0n ? 1 : det < 0n ? -1 : 0
    })
  }))
}

for (const u of [1e-32,4*tiny,h]) {
  test(`three close levels preserve the directed triangle and contacts at U=${u}`, async () => {
    const input = sample(u)
    assert.equal(certifyPlanarBoolean(input,target).status,'verified_exact')
    const frame = await computePlanarContourFrame(input)
    assert.equal(frame.status,'verified_checked',frame.reason)
    assert.equal(frame.tolerance,tolerance)
    assert.equal(frame.cumulativeDistanceUpper,0)
    assert.equal(frame.symmetricDifferenceUpper,0)
    assert.equal(frame.localContours.length,1)
    const [loop] = frame.localContours
    assert.equal(loop.closed,true)
    assert.equal(loop.hole,false)
    const world = loop.vertices.map(({point,bulge}) => {
      assert.equal(bulge,0)
      return point.map((x,i) => ticks(x)+ticks(frame.origin[i]))
    })
    const start = world.findIndex(([x,y]) => x === 0n && y === 0n)
    assert.ok(start >= 0)
    assert.deepEqual(world.slice(start).concat(world.slice(0,start)),target[0].vertices.map(v => v.point.map(ticks)))

    const original = signs([...input.contours,...target])
    let checked = 0
    for (const trial of linearFrameTrials(input.contours,target,tolerance,false)) {
      assert.ok((trial.tolerance ?? tolerance) <= tolerance)
      if (!trial.undo) continue
      const [a,b] = trial.contours
      const [, , lower, upper] = a.vertices.map(v => v.point[1])
      const [x,y] = b.vertices[1].point
      const mapped = [ring([[0,0],[2*x*w,0],[x,y]])]
      // At contact the apex stays on A's slanted edge, even after scaling.
      assert.equal(2n*ticks(y) === ticks(lower),u === h)
      assert.deepEqual(signs([...trial.contours,...mapped]),original)
      assert.deepEqual(trial.undo(mapped)[0].vertices,target[0].vertices)
      for (const level of [lower,upper]) {
        const extra = structuredClone(mapped)
        extra[0].vertices.push({point:[0,level,0],bulge:0})
        assert.equal(trial.undo(extra),undefined)
      }
      checked++
    }
    assert.ok(checked > 0)
  })
}

test('below contact the three-level construction cannot replace a non-dyadic cut', async () => {
  const input = sample(2*tiny)
  assert.equal(certifyPlanarBoolean(input,target).status,'unverified')
  assert.deepEqual(await computePlanarContourFrame(input),{status:'refused',reason:'inexact-frame'})
})
