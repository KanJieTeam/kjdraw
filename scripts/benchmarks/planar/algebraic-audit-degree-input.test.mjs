import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'

const radians=d=>d*Math.PI/180
const arc=(start,end,clockwise=false)=>({
  center:[0,0,0],radius:1,clockwise,startAngle:radians(start),endAngle:radians(end),
  startAngleDegrees:start,endAngleDegrees:end,
})
const point=(x,y,w=1,u=0,v=0,r=0)=>({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})
const east=point(1,0), north=point(0,1), thirty=point(0,1,2,1,0,3)

// For a turn fraction f, take k = floor(10^36 tan(pi f)). The rational
// unit-circle parametrization moves by at most 2/10^36 per step in k.
// Constants computed independently by decimal sine and cosine series.
const q=10n**36n
const tip=k=>point(q*q-k*k,2n*q*k,q*q+k*k)
const legacy30=tip(267949192431122686640329467377516755n) // 4716158501352293 / 56593902016227520
const kLegacy69=687280958601613162980536958163142488n    // 5423582276555137 / 28296951008113760
const k69=687280958601613217468621967176707418n          // 23 / 120
const legacy69=tip(kLegacy69), degree69=tip(k69)

// A single stroke on the upper half of the unit circle, in traversal order.
function upper(row,a=east,b=north,startExact=true,endExact=true) {
  return {schema:'kjdraw.algebraic-network.v1',exponent:0,sources:[structuredClone(row)],
    points:[a,b],angleBounds:[{source:0,bits:96,start:0,end:1,startExact,endExact}],
    edges:[{from:0,to:1,uses:[{source:0,half:row.clockwise?0:1,reverse:false}]}],
    walks:[[0,1]],faces:[{shell:null,holes:[0]}]}
}

test('degree fields must be preserved even when the radian values are unchanged',()=>{
  const row=arc(0,90)
  const {angles}=auditNetwork([row],upper(row))
  assert.deepEqual(angles.map(a=>a.evidence.degrees),[0,90])
  for (const field of ['startAngleDegrees','endAngleDegrees']) {
    const partial={...row}
    delete partial[field]
    auditNetwork([partial],upper(partial))
    assert.throws(()=>auditNetwork([row],upper(partial)),/degree source mismatch/)
    assert.throws(()=>auditNetwork([partial],upper(row)),/degree source mismatch/)
    const wrapped={...row,[field]:row[field]+360}
    assert.throws(()=>auditNetwork([row],upper(wrapped)),/degree source mismatch/)
    assert.throws(()=>auditNetwork([wrapped],upper(wrapped)),/degree\/radian mismatch/)
  }
  // Adjacent binary64 degrees can even pass the same strict conversion.
  const original=arc(0,30), changed=arc(0,30-2**-48)
  assert.equal(original.endAngle,changed.endAngle)
  assert.throws(()=>auditNetwork([original],upper(changed,east,thirty)),/degree source mismatch/)
})

test('matching degree metadata cannot replace either required finite radian field',()=>{
  for (const field of ['startAngle','endAngle']) {
    const row=arc(0,90)
    delete row[field]
    assert.throws(()=>auditNetwork([row],upper(row)),/mismatch/)
    assert.throws(()=>auditNetwork([arc(0,90)],upper(row)),/source mismatch/)
    for (const value of [NaN,Infinity,-Infinity,null,'0',undefined]) {
      const bad={...arc(0,90),[field]:value}
      assert.throws(()=>auditNetwork([bad],upper(bad)),/mismatch/,field+' = '+value)
      const degrees={...arc(0,90),[field+'Degrees']:value}
      assert.throws(()=>auditNetwork([degrees],upper(degrees)),/degree source mismatch/,field+'Degrees = '+value)
    }
  }
  const degreesOnly=arc(0,90)
  delete degreesOnly.startAngle
  delete degreesOnly.endAngle
  assert.throws(()=>auditNetwork([degreesOnly],upper(degreesOnly)),/degree source mismatch/)
})

test('the radian conversion multiplies by Math.PI before dividing by 180',()=>{
  const row=arc(390,69)
  const audit=source=>auditNetwork([source],upper(source,thirty,degree69,true,false))
  const {angles}=audit(row)
  assert.deepEqual(angles.map(({evidence:e})=>[e.degrees,e.turn,e.exact]),[
    [390,['1','12'],true],[69,['23','120'],false],
  ])
  for (const [field,value] of [['startAngle',390*(Math.PI/180)],['endAngle',69/180*Math.PI]]) {
    assert.notEqual(value,row[field])
    assert.throws(()=>audit({...row,[field]:value}),/degree\/radian mismatch/,field)
  }
})

test('overflow in degrees * Math.PI cannot be repaired by reducing degrees modulo 360',()=>{
  for (const sign of [-1,1]) {
    // An exact multiple of 360. The fallback would certify a valid quarter arc.
    const huge=sign*360*2**1015
    assert.ok(Number.isFinite(huge))
    assert.equal(huge*Math.PI,sign*Infinity)
    const row=arc(huge%360,90)
    assert.ok(row.startAngle===0)
    auditNetwork([row],upper(row))
    row.startAngleDegrees=huge
    assert.throws(()=>auditNetwork([row],upper(row)),/degree\/radian mismatch/)
    row.startAngle=radians(huge)
    assert.throws(()=>auditNetwork([row],upper(row)),/arc source mismatch/)
  }
})

test('only the annotated endpoint uses 69/360 even with bit-identical radians',()=>{
  // The binary64 radian fraction is exactly 1/84890853024341280 turn
  // below 23/120. This short stroke exists in either direction.
  const legacy=['5423582276555137','28296951008113760']
  for (const clockwise of [false,true]) {
    const row=arc(69,69,clockwise)
    delete row[clockwise?'endAngleDegrees':'startAngleDegrees']
    const ordered=(a,b)=>clockwise?[b,a]:[a,b]
    const g=upper(row,...ordered(legacy69,degree69),false,false)
    const {angles,edges}=auditNetwork([row],g)
    assert.equal(edges,1)
    const [plain,annotated]=ordered(...angles)
    assert.deepEqual(plain.evidence.turn,legacy)
    assert.ok(!Object.hasOwn(plain.evidence,'degrees'))
    assert.deepEqual(annotated.evidence.turn,['23','120'])
    assert.equal(annotated.evidence.degrees,69)
    // Change one tip at a time. Keep two distinct points in traversal order.
    for (const points of [ordered(legacy69,tip(kLegacy69+1n)),ordered(tip(k69-1n),degree69)])
      assert.throws(()=>auditNetwork([row],{...g,points}),/angular proxy error/)
  }
})

test('a 30 degree endpoint splits the other support exactly at (sqrt(3)/2, 1/2)',()=>{
  const row=arc(0,30), raw=[row,[0,.5,0,1,.5]]
  delete row.startAngleDegrees
  const g=upper(row,east,thirty)
  g.sources.push({start:[0,.5,0],end:[1,.5,0],bulge:0})
  g.points.push(point(0,1,2),point(2,1,2))
  const line=(from,to)=>({from,to,uses:[{source:1,reverse:false}]})
  g.edges.push(line(2,1),line(1,3))
  g.walks=[[0,3,2,4,5,1]]
  const {vertices,edges,contacts,angles,displacement}=auditNetwork(raw,g)
  assert.deepEqual([vertices,edges,contacts],[4,3,1])
  assert.deepEqual(angles[1].evidence.turn,['1','12'])
  assert.deepEqual(displacement.unionUpper,{mantissa:'0',exponent:0})

  // Keep the exact tip but claim two independent strokes, omitting the cut.
  g.edges=[g.edges[0],line(2,3)]
  g.walks=[[0,1],[2,3]]
  g.faces[0].holes=[0,1]
  assert.throws(()=>auditNetwork(raw,g),/incorrect atomic edge count/)

  // Without degrees the rounded radian arc really stops below y = 1/2.
  // Its valid disconnected graph cannot certify the degree-tagged input.
  assert.ok(2n*BigInt(legacy30.y)<BigInt(legacy30.w))
  g.points[1]=legacy30
  g.angleBounds[0].endExact=false
  assert.throws(()=>auditNetwork(raw,g),/angle id or exactness/)
  delete row.endAngleDegrees
  delete g.sources[0].endAngleDegrees
  const old=auditNetwork(raw,g)
  assert.deepEqual([old.contacts,old.topology.components],[0,2])
  assert.deepEqual(old.angles[1].evidence.turn,['4716158501352293','56593902016227520'])
})

test('whole turns have zero sweep even with different rounded radians and distinct proxies',()=>{
  const row=arc(0,360), g=upper(row)
  g.angleBounds[0].end=0
  g.points=[east]
  g.edges=[]
  g.walks=[]
  g.faces[0].holes=[]
  assert.throws(()=>auditNetwork([row],g),/zero angular span/)

  // Both proxies fit the 96-bit disk. The degree phases alone coincide.
  for (const start of [-291,69]) {
    const wrapped=arc(start,start+360)
    assert.notEqual(wrapped.endAngle-wrapped.startAngle,2*Math.PI)
    const graph=upper(wrapped,degree69,tip(k69+1n),false,false)
    assert.throws(()=>auditNetwork([wrapped],graph),/zero angular span/)
  }
})
