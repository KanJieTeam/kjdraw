import {test} from 'node:test'
import assert from 'node:assert/strict'
import {auditRingContacts as audit} from './offset-ring-audit.mjs'

const ring = rows => ({closed:true,vertices:rows.map(([x,y,bulge=0])=>({point:[x,y,0],bulge}))})
const box = (x,y,X,Y) => ring([[x,y],[X,y],[X,Y],[x,Y]])
const disk = (x,y,r,b=1) => ring([[x-r,y,b],[x+r,y,b]])
const permissions = {allowSharedVertices:true,allowInteriorTouches:true}
const kinds = result => result.violations.map(v=>v.kind)
const below = 1-Number.EPSILON/2, above = 1+Number.EPSILON

test('proper straight crossings, returns to an earlier vertex and retraced intervals',()=>{
  assert.deepEqual(kinds(audit([ring([[0,0],[3,3],[0,3],[3,0]])])),['crossing'])
  const pinch = ring([[0,0],[1,0],[1,1],[0,0],[-1,0],[-1,-1]])
  assert.ok(kinds(audit([pinch],permissions)).includes('self-contact'))
  assert.ok(kinds(audit([ring([[0,0],[4,0],[2,0],[2,1]])])).includes('overlap'))
  assert.ok(kinds(audit([ring([[0,0],[4,0],[4,4],[2,0],[0,4]])])).includes('self-contact'))
  assert.equal(audit([ring([[0,0],[2,0],[4,0],[4,2],[0,2]])]).ok,true)
})

test('a subnormal separation has a different sign from a subnormal overlap',()=>{
  const a = box(-1,-1,0,1)
  assert.ok(audit([a,box(Number.MIN_VALUE,-.5,1,.5)]).ok)
  assert.ok(kinds(audit([a,box(0,-.5,1,.5)],permissions)).includes('overlap'))
  assert.deepEqual(kinds(audit([a,box(-Number.MIN_VALUE,-.5,1,.5)])),['crossing','crossing'])
})

test('an adjacent line can cross its semicircle again',()=>{
  assert.ok(audit([ring([[-1,0,1],[1,0]])]).ok)
  assert.ok(audit([ring([[-1,0,Number.MIN_VALUE],[1,0]])]).ok)
  assert.deepEqual(kinds(audit([ring([[-1,0,1],[1,0],[-1,-.5]])])),['crossing'])
})

for (const [u,v,o] of [[1,0,0],[3,4,0],[-4,3,99000000],[5,-12,-99000000]]) {
  test(`halfcircle and oblique line at one-ULP separation, axis ${u},${v}, origin ${o}`,()=>{
    const transform = r => ring(r.vertices.map(({point:[x,y],bulge})=>[
      o+x*u-y*v, -o+x*v+y*u, bulge,
    ]))
    const check = (b,opts) => audit([transform(box(-3,-3,3,-1)),transform(disk(0,0,1,b))],opts)
    assert.ok(check(below).ok)
    assert.equal(check(1).ok,false)
    assert.equal(check(1).interiorTouches.length,1)
    assert.ok(check(1,{allowInteriorTouches:true}).ok)
    assert.deepEqual(kinds(check(above,permissions)),['crossing','crossing'])
    const endpoint = b => audit([transform(box(-3,-3,-1,3)),transform(disk(0,0,1,b))],permissions)
    assert.ok(endpoint(below).ok)
    assert.ok(endpoint(1).ok)
    assert.equal(endpoint(1).interiorTouches.length,1)
    assert.equal(endpoint(above).ok,false)
    assert.deepEqual(kinds(endpoint(above)),['crossing','crossing'])
  })
}

test('shared vertices are distinct from a crossing through two vertices',()=>{
  const touching = [box(0,0,2,2),box(2,2,3,3)]
  const report = audit(touching)
  assert.equal(report.ok,false)
  assert.equal(report.sharedVertices.length,1)
  assert.equal(report.interiorTouches.length,0)
  assert.equal(audit(touching,{allowSharedVertices:true}).ok,true)
  const alternating = [box(0,0,2,2),ring([[1,-1],[2,0],[1,1],[0,0]])]
  assert.deepEqual(kinds(audit(alternating,permissions)),['vertex-crossing','vertex-crossing'])
})

test('outgoing tangent ties use signed curvature at a shared tip',()=>{
  for (const sign of [1,-1]) {
    for (const other of [disk(1,0,1,sign),disk(3,0,1,sign)]) {
      const hit = audit([disk(0,0,2),other],{allowSharedVertices:true})
      assert.ok(hit.ok)
      assert.equal(hit.sharedVertices.length,1)
    }
  }
  assert.ok(kinds(audit([disk(0,0,2),disk(0,0,2,-1)],permissions)).includes('overlap'))
  const overlap = ring([[0,-2,1],[0,2,1]])
  assert.ok(kinds(audit([disk(0,0,2),overlap],permissions)).includes('overlap'))
})

test('two tangent supports can meet in the interiors of both arcs',()=>{
  const a = disk(0,0,1)
  const circle = n => ring([[-n,0,1],[n,0,1]])
  const b = disk(0,2,1)
  const touch = audit([a,b],{allowInteriorTouches:true})
  assert.ok(touch.ok)
  assert.equal(touch.interiorTouches.length,1)
  assert.equal(touch.sharedVertices.length,0)
  assert.ok(audit([circle(below),b]).ok)
  assert.deepEqual(kinds(audit([circle(above),b],permissions)),['crossing','crossing'])
})

test('a rounded shell with multiple holes detects an intruding arc and a common chord',()=>{
  const shell = ring([[-10,-5],[10,-5,1],[10,5],[-10,5,1]])
  const holes = [disk(-6,0,2,-1),disk(0,0,2,-1),disk(6,0,2,-1)]
  assert.ok(audit([shell,...holes]).ok)
  assert.equal(audit([shell,...holes,disk(3,0,1,-1)],permissions).sharedVertices.length,2)
  assert.equal(audit([shell,...holes,disk(3,0,1.25,-1)],permissions).ok,false)
  assert.ok(kinds(audit([shell,...holes,box(-1,3,1,5)],permissions)).includes('overlap'))
})

test('invalid coordinates, open rings and zero-length edges fail explicitly',()=>{
  assert.throws(()=>audit([ring([[0,0],[0,0],[1,0]])]),/zero length/)
  assert.throws(()=>audit([ring([[0,0],[Infinity,1]])]),/non-finite/)
  assert.throws(()=>audit([ring([[0,0,NaN],[1,1]])]),/non-finite/)
  assert.throws(()=>audit([{...disk(0,0,1),closed:false}]),/closed/)
  assert.ok(audit([]).ok)
})
