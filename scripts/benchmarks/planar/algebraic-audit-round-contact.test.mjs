import assert from 'node:assert/strict'
import test from 'node:test'
import {classifyContact} from './algebraic-audit-round-contact.mjs'

const point=(x,y,w=1,u=0,v=0,r=0,exponent=0)=>Object.freeze({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),exponent,
})
const horizontal=y=>[-2,y,0,2,y]
const lower=Object.freeze([-1,0,1,1,0])
const origin=point(0,0)

function check(a,b,p,kind,left=true,right=true) {
  assert.deepEqual(classifyContact(a,b,p),{interior:[left,right],kind})
  assert.deepEqual(classifyContact(b,a,p),{interior:[right,left],kind})
}

test('line incidence, strict interiors and a separately scaled rational point',()=>{
  check([0,0,0,1,2],[0,1,0,1,0],point(2,4,3,0,0,0,-1),'crossing')
  check(horizontal(0),[0,1,0,0,0],origin,'crossing',true,false)
  assert.throws(()=>classifyContact(horizontal(0),[0,1,0,0,2],origin),/outside/)
  assert.throws(()=>classifyContact([0,0,0,1,0],[0,0,0,0,1],origin),/endpoints/)
})

test('lower semicircle admits only its own half and distinguishes endpoint tangents',()=>{
  check(lower,[0,-1,0,2,-1],point(0,-1),'tangent',true,false)
  check(lower,[1,-2,0,1,2],point(1,0),'tangent',false,true)
  check(lower,horizontal(0),point(-1,0),'crossing',false,true)
  check(lower,[0,0,0,1,-1],point(0,0,2,1,-1,2),'crossing')
  assert.throws(()=>classifyContact(lower,horizontal(1),point(0,1)),/outside/)
  assert.throws(()=>classifyContact(lower,horizontal(0),origin),/off contact support/)
  assert.throws(()=>classifyContact(lower,[1,0,0,1,1],point(1,0)),/endpoints/)
})

test('major arc, reversed chord and complementary minor arc',()=>{
  const major=[-1,0,2,1,0],minor=[-1,0,-0.5,1,0]
  check(major,horizontal(-2),point(0,-2),'tangent')
  check([1,0,-2,-1,0],horizontal(-2),point(0,-2),'tangent')
  check(minor,horizontal(0.5),point(0,1,2),'tangent')
  assert.throws(()=>classifyContact(major,horizontal(0.5),point(0,1,2)),/outside/)
  assert.throws(()=>classifyContact(minor,horizontal(-2),point(0,-2)),/outside/)
})

test('arc gradients at an irrational crossing and internal and external tangencies',()=>{
  // Circles of squared radius 2 centered at (0,0) and (1,1).
  check([-1,-1,1,1,1],[0,0,1,2,2],point(1,1,2,1,-1,3),'crossing')
  const bottom=point(-2,1,1,1,-1,4) // (0,-1) after cancellation
  check(lower,[-2,1,1,2,1],bottom,'tangent')
  check(lower,[-1,-2,-1,1,-2],bottom,'tangent')
})

test('overlapping intervals on a single line or circle are rejected',()=>{
  assert.throws(()=>classifyContact(horizontal(0),[1,0,0,-1,0],origin),/coincident/)
  // Distinct chords of the radius-five circle.
  assert.throws(()=>classifyContact([-5,0,1,5,0],[-4,-3,0.5,4,-3],point(0,-5)),/coincident/)
})

test('subnormal gradients, extreme bulges and both grid bounds stay exact',()=>{
  const tiny=Number.MIN_VALUE,max=Number.MAX_VALUE
  check([-1,1,1,1,1],[-1,-tiny,0,1,tiny],origin,'crossing')
  check([-1,0,tiny,1,0],horizontal(-tiny),point(0,-1,1,0,0,0,-1074),'tangent')
  check([-1,0,max,1,0],horizontal(-max),point(0,1n-(1n<<53n),1,0,0,0,971),'tangent')
  const d=1n<<4096n
  check(lower,horizontal(-1),point(0,-d,1,0,0,0,-4096),'tangent')
  check(lower,horizontal(-1),point(0,-1,d,0,0,0,4096),'tangent')
  assert.throws(()=>classifyContact(lower,horizontal(-1),point(1,-d,1,0,0,0,-4096)),/off/)
})

test('reject malformed root fields, atom shapes and zero chords',()=>{
  const a=horizontal(0),b=[0,-1,0,0,1]
  check(a,b,{...origin,u:'1'.repeat(16384)},'crossing')
  for (const patch of [{x:0},{y:' '},{u:'0'.repeat(16385)},{v:'1e2'},{r:'-1'},
    {w:'0'},{w:'-1'},{w:'+1'},{extra:0},{exponent:0.5},{exponent:'0'},
    {exponent:-4097},{exponent:4097}])
    assert.throws(()=>classifyContact(a,b,{...origin,...patch}))
  for (const key of Object.keys(origin)) {
    const p={...origin}
    delete p[key]
    assert.throws(()=>classifyContact(a,b,p))
  }
  for (const row of [null,[],a.slice(0,4),[...a,0],[0,0,1,0,0],[0,0,0,0,-0],
    [-1,0,NaN,1,0],[-Infinity,0,0,1,0],[-1,0,'0',1,0]])
    assert.throws(()=>classifyContact(row,b,origin))
})
