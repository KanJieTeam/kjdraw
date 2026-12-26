import assert from 'node:assert/strict'
import test from 'node:test'
import {computePlanarContours} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import {extraArcContacts,extraMixedContacts} from './offset-chain-audit.mjs'

const ring = rows => ({closed:true,vertices:rows.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})

test('a second transverse crossing survives near a shared endpoint', () => {
  // A rounded fillet formerly emitted by the unequal three-disk chain.
  // The arcs meet at x=0 and again near x=1.92248e-16 on y=0.
  const x = 2.1760316583301043, y = 1.1568340618495685
  const fillet = b => ring([[0,0,b],[x,-y,1],[x,y,b]])
  assert.deepEqual(extraArcContacts([fillet(-0.24929327900701645)]), [[[0,0],[0,2]]])
  assert.deepEqual(extraArcContacts([fillet(-0.2492932790070164)]), [])
})

test('coincident supports distinguish complementary and retraced arcs', () => {
  assert.deepEqual(extraArcContacts([ring([[-1,0,1],[1,0,1]])]), [])
  assert.deepEqual(extraArcContacts([ring([[-1,0,1],[1,0,-1]])]), [[[0,0],[0,1]]])
})

const adjacent = (x,k) => {
  const a = new Float64Array([x])
  new BigUint64Array(a.buffer)[0] += BigInt(k)
  return a[0]
}

// Exact dyadic chords and bulges. The three supports have centers on y=0,
// radii greater than 3, and the two junctions are interior to the chain.
// Shrinking the union by e cuts a throat at e >= its own half-height.
// At equality the two adjacent lobes share one point.
const chain = [[-9,0,.75],[0,-2.625,.5],[7.5,-3,.5],[11.5,0,.5],[7.5,3,.5],[0,2.625,.75]]
const tips = [[0,2.625],[7.5,3]]
for (const o of [0,99000000]) for (const hole of [false,true]) {
  test(`unequal three-disk chain at ${o}, hole=${hole}: both throat transitions`, async () => {
    const s = hole ? -1 : 1
    const contours = [ring(chain.map(([x,y,b])=>[x+o,s*y-o,s*b]))]
    if (hole) contours.unshift(ring([[o-80,-o,1],[o+80,-o,1]]))
    for (const [,height] of tips) for (const k of [-8,-1,0,1,8]) {
      const e = adjacent(height,k)
      const out = await computePlanarContours({operation:'offset',distance:-s*e,tolerance:1e-7,contours})
      const parts = out.contours.filter(c=>c.hole===hole)
      const label = `e=${e}`
      assert.equal(parts.length,1+tips.filter(([,h])=>e>=h).length,label)
      assert.equal(out.contours.length,parts.length+Number(hole),label)
      assert.deepEqual(extraArcContacts(out.contours),[],label)
      const boundaries = new Set(), repeated = []
      for (const part of parts) for (const {point:[x,y]} of part.vertices) {
        const key = x+','+y
        if (boundaries.has(key)) repeated.push([x-o,y+o])
        boundaries.add(key)
      }
      const contacts = tips.filter(([,h])=>e===h)
      assert.equal(repeated.length,contacts.length,label)
      if (contacts.length) assert.ok(Math.hypot(repeated[0][0]-contacts[0][0],repeated[0][1]) <= 1e-7,label)
    }
  })
}

test('the mixed audit sees nonincident tangencies, crossings and collinear overlaps', () => {
  const disk = ring([[-1,0,1],[1,0,1]])
  const box = y => ring([[-2,y,0],[2,y,0],[2,y+1,0],[-2,y+1,0]])
  assert.deepEqual(extraMixedContacts([disk,box(adjacent(1,1))]), [])
  assert.deepEqual(extraMixedContacts([disk,box(1)]), [[[0,1],[1,0]]])
  assert.deepEqual(extraMixedContacts([disk,box(adjacent(1,-1))]), [[[0,1],[1,0]]])
  assert.ok(extraMixedContacts([box(0),box(1)]).length)
  assert.deepEqual(extraMixedContacts([box(0),box(2)]), [])
  const cross = ring([[0,0,0],[2,2,0],[2,0,0],[0,2,0]])
  assert.deepEqual(extraMixedContacts([cross]), [[[0,0],[0,2]]])
})
