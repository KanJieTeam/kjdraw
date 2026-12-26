import assert from 'node:assert/strict'
import test from 'node:test'
import {certifyAngle} from './algebraic-audit-angle.mjs'

const cx=-11n, cy=7n, radius=5n
const certify=(degrees,p,exact=true)=>
  certifyAngle(degrees*Math.PI/180,cx,cy,radius,p,96,exact,degrees)

// The 30-60-90 triangle gives (2 cos, 2 sin) = (x + u sqrt(3), y + v sqrt(3)).
// Move a square factor into the radicand to encode the same point differently.
function tip(x,y,u,v,k=1n) {
  return {x:k*(2n*cx+radius*x),y:k*(2n*cy+radius*y),w:2n*k,
    u:radius*u,v:radius*v,r:3n*k*k}
}

test('degree twelfths certify both coordinates and exact x order in every quadrant',()=>{
  const roots=[
    [ 30,'1/12', 0n, 1n, 1n, 0n],
    [ 60,'1/6',  1n, 0n, 0n, 1n],
    [120,'1/3', -1n, 0n, 0n, 1n],
    [150,'5/12', 0n, 1n,-1n, 0n],
    [210,'7/12', 0n,-1n,-1n, 0n],
    [240,'2/3', -1n, 0n, 0n,-1n],
    [300,'5/6',  1n, 0n, 0n,-1n],
    [330,'11/12',0n,-1n, 1n, 0n]
  ]
  for (const [degrees,turn,x,y,u,v] of roots) {
    const p=tip(x,y,u,v,2n)
    const {evidence,compareX}=certify(degrees,p)
    assert.deepEqual(evidence,{turn:turn.split('/'),bits:96,exact:true,degrees,twelfth:degrees/30})
    const q=tip(x,y,u,v,1n<<1100n)
    assert.deepEqual(certify(degrees,q).evidence,evidence)
    assert.equal(compareX({...q,y:0n,v:0n}),0)
    assert.equal(compareX({...q,x:q.x-1n}),1)
    assert.equal(compareX({...q,x:q.x+1n}),-1)

    // Reflections and swaps stay on the circle. Changing only the radicand
    // by one also tests errors far below the tolerance for inexact proxies.
    for (const wrong of [tip(-x,y,-u,v),tip(x,-y,u,-v),tip(y,x,v,u),{...q,r:q.r+1n}])
      assert.throws(()=>certify(degrees,wrong),/incorrect twelfth coordinates/)
    assert.throws(()=>certify(degrees,p,false),/incorrect degree exactness/)
  }
})

test('wrapped phases retain their exact degree fractions even for a huge negative angle',()=>{
  // 2^980 = 4 (mod 6), so -60 * 2^980 is congruent to 120 degrees.
  const east=tip(0n,1n,1n,0n), west=tip(-1n,0n,0n,1n)
  for (const degrees of [390,-330,30-360*2**44]) {
    const {evidence}=certify(degrees,east)
    assert.deepEqual(evidence,{turn:['1','12'],bits:96,exact:true,degrees,twelfth:1})
  }
  const degrees=-60*2**980
  assert.deepEqual(certify(degrees,west).evidence,
    {turn:['1','3'],bits:96,exact:true,degrees,twelfth:4})

  const rounded=390*(Math.PI/180)
  assert.notEqual(rounded,390*Math.PI/180)
  assert.throws(()=>certifyAngle(rounded,cx,cy,radius,east,96,true,390),/degree\/radian mismatch/)
  assert.throws(()=>certifyAngle(30*Math.PI/180,cx,cy,radius,east,96,true),/incorrect octant exactness/)
})

test('the 30 degree tip ties the other circle cut and separates either side',()=>{
  // Radius-2 circles centered at (0,0) and (0,d) meet at y=d/2.
  // The positive x root sqrt(16-d^2)/2 decreases strictly near d=2.
  const p={x:0n,y:1n,w:1n,u:1n,v:0n,r:3n}
  const {compareX}=certifyAngle(30*Math.PI/180,0n,0n,2n,p,96,true,30)
  const h=1n<<1100n
  function cut(delta) {
    const t=2n*h+delta // d = t/h
    return {x:0n,y:t,w:2n*h,u:1n,v:0n,r:16n*h*h-t*t}
  }
  assert.equal(compareX(cut(0n)),0)
  assert.equal(compareX(cut(-1n)),-1)
  assert.equal(compareX(cut(1n)),1)
})

test('45 degrees retains the radian octant proof and its exact x tie',()=>{
  const p={x:2n*cx,y:2n*cy,w:2n,u:radius,v:radius,r:2n}
  const legacy=certifyAngle(Math.PI/4,cx,cy,radius,p,96,true)
  const explicit=certify(45,p)
  const octant={turn:['1','8'],bits:96,exact:true,octant:1}
  assert.deepEqual(legacy.evidence,octant)
  assert.deepEqual(explicit.evidence,{...octant,degrees:45})
  const q={...p,x:4n*cx,y:4n*cy,w:4n,r:8n}
  for (const {compareX} of [legacy,explicit]) assert.equal(compareX(q),0)
})

test('69 degrees uses 23/120 of a turn even when the binary64 radian phase drifts',()=>{
  // Bracket tan(69°/2) by consecutive rationals. Doubling atan changes
  // the angle by at most 2/q, below the 96-bit proxy tolerance.
  const q=10n**32n, k=68728095860161321746862196717670n
  const proxy=t=>({x:q*q-t*t,y:2n*q*t,w:q*q+t*t,u:0n,v:0n,r:0n})
  const lo=proxy(k), hi=proxy(k+1n)
  function side({x,y}) {
    assert.ok(2n*x<y && y<3n*x) // 60° < angle < 75°
    // cos(15a) + sin(15a) crosses zero only at 15a = 1035° in this range.
    let re=1n, im=0n
    for (let i=0;i<15;i++) [re,im]=[re*x-im*y,re*y+im*x]
    return re+im
  }
  assert.ok(side(lo)<0n && side(hi)>0n)
  const angle=69*Math.PI/180
  const {evidence,compareX}=certifyAngle(angle,0n,0n,1n,lo,96,false,69)
  assert.deepEqual(evidence.turn,['23','120'])
  assert.equal(evidence.degrees,69)
  assert.equal(evidence.exact,false)
  assert.equal(compareX(lo),-1)
  assert.equal(compareX(hi),1)
  assert.throws(()=>certifyAngle(angle,0n,0n,1n,lo,96,false),/angular proxy error/)
  assert.throws(()=>certifyAngle(angle,0n,0n,1n,lo,96,true,69),/incorrect degree exactness/)
})
