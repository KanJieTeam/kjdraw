import assert from 'node:assert/strict'
import {test} from 'node:test'
import {separator,writebackCases} from './writeback-mixed.mjs'

test('synthetic offset gaps stay positive below one world ULP',()=>{
  const cases=[...writebackCases()]
  assert.equal(new Set(cases.map(f=>f.id)).size,1152)
  for (const {request:{contours:[cap,box],distance},clearance} of cases) {
    const x=cap[0][1], radius=cap[1][0]-x
    const [[x0,y0],[x1,y1]]=box
    const a=(y0-y1)/2,b=(x1-x0)/2,c=Math.round(Math.hypot(a,b))
    assert.equal(a*a+b*b,c*c)
    assert.equal(((x0-x)*a+(y0-x)*b)/c-radius-2*distance,clearance)
    assert.ok(clearance>0 && x+clearance===x)
  }
})

test('exact half-plane test sees an interior bulge extremum invisible at endpoints',()=>{
  const cap={vertices:[[-1,0,0],[1,0,1]]}
  const box=y=>({vertices:[[-1,y,0],[1,y,0],[1,2,0],[-1,2,0]]})
  assert.ok(separator([cap,box(1+2**-28)]))
  assert.equal(separator([cap,box(1)]),null)
  assert.equal(separator([cap,box(1-2**-28)]),null)
  assert.ok(separator([box(1+2**-28),cap]))
})

test('an unrepresentable fixed grid bulge cannot be silently rounded',()=>{
  const cap={vertices:[[-1,0,0],[1,0,2**-65]]}
  const box={vertices:[[-1,1,0],[1,1,0],[1,2,0],[-1,2,0]]}
  assert.throws(()=>separator([cap,box]),RangeError)
})
