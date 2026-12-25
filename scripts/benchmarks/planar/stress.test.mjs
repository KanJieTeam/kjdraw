import assert from 'node:assert/strict'
import test from 'node:test'
import {check, diskCases, offsetCases} from './stress.mjs'

const disks = [...diskCases()]
const offsets = [...offsetCases()]

test('stress inputs are unique and the three Boolean area identities agree', () => {
  const all = [...disks,...offsets]
  assert.equal(disks.length,4578)
  assert.equal(offsets.length,339)
  assert.equal(new Set(all.map(f=>f.request.id)).size,all.length)
  assert.equal(new Set(all.map(({request:{id,...r}})=>JSON.stringify(r))).size,all.length)
  for (let i=0;i<disks.length;i+=3) {
    const [union,intersection,difference] = disks.slice(i,i+3)
    const [a,b] = union.request.contours.map(([[x,y],[u,v]])=>Math.PI*((u-x)**2+(v-y)**2)/4)
    const error = Number.EPSILON*16*(a+b)
    assert.ok(Math.abs(union.truth.area+intersection.truth.area-(a+b))<=error)
    assert.ok(Math.abs(difference.truth.area+intersection.truth.area-a)<=error)
    assert.ok(Math.abs(union.truth.area-difference.truth.area-b)<=error)
  }
})

test('nearly concentric equal disks cannot have empty intersection', () => {
  const f = disks.find(({request:{contours:[a,b],operation}})=>
    operation==='intersection' && a[0][0]===-5 && b[0][1]===2**-14 && b[0][0]===-5)
  assert.ok(f.truth.area>78.5 && f.truth.area<78.54)
  assert.equal(check(f,{area:0,contours:[]}).status,'silent_wrong')
  assert.equal(check(f,{error:'precision_exhausted'}).status,'refused')
})

test('recomputed boundary area catches a forged receipt and winding', () => {
  const f = disks[0]
  const original = f.request.contours[0]
  const judge = vertices => check(f,{area:f.truth.area,contours:[{vertices,hole:false}]})
  assert.equal(judge(original).status,'checked')
  const mirrored = judge(original.map(([x,y,k])=>[x,y,-k]))
  assert.ok(mirrored.problems.includes('winding'))
  assert.ok(mirrored.problems.includes('integrated-area'))
  assert.ok(judge(original.map(([x,y])=>[x,y,0])).problems.includes('arc-loss'))
})

test('a narrow surviving strip still counts even within the area budget', () => {
  const f = offsets.find(({request})=>request.id==='strip-35')
  assert.equal(f.truth.exteriors,1)
  assert.ok(f.truth.area<24*f.scale*f.request.tolerance)
  assert.ok(check(f,{area:0,contours:[]}).problems.includes('topology'))
  const collapsed = offsets.find(f=>f.kind==='strip' && f.truth.exteriors===0)
  assert.equal(check(collapsed,{area:0,contours:[]}).status,'checked')
})
