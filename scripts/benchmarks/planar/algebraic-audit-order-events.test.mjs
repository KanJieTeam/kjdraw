import assert from 'node:assert/strict'
import test from 'node:test'
import {orderEvents} from './algebraic-audit-order-events.mjs'

const circle=(x,y,radius)=>({center:[x,y,0],radius,clockwise:false})
const arc=(x,y,r)=>({...circle(x,y,r),startAngle:0,endAngle:Math.PI/8})
const unit=arc(0,0,1),five=arc(0,0,5)

// Match exact values regardless of scale, square factors or event order.
// A rational result can still be encoded with a nonzero square radicand.
function rational(n,d=1n) {
  return ({a,b,r,w})=>{
    const x=d*a-n*w,y=d*b
    return x*y<=0n && x*x===y*y*r
  }
}

// Each expected (n + s sqrt(q)) / d below has nonsquare q and s = +/-1.
function radical(n,s,q,d=1n) {
  return ({a,b,r,w})=>a*d===n*w && b*s>0n && b*b*r*d*d===q*w*w
}

function check(target,other,expected,base=0) {
  const events=orderEvents(target,other,base)
  const label=JSON.stringify({target,other,base})
  assert.ok(Array.isArray(events))
  assert.equal(events.length,expected.length,label)
  for (const t of events) {
    assert.deepEqual(Object.keys(t).sort(),['a','b','r','w'])
    for (const z of Object.values(t)) assert.equal(typeof z,'bigint')
    assert.ok(t.w>0n && t.r>=0n)
  }
  for (const matches of expected) assert.equal(events.filter(matches).length,1,label)
}

test('line segments include endpoints and reject roots beyond either end',()=>{
  // At y=3 the 3-4-5 triangle gives x=+/-4, t=1/3 or 3.
  const left=rational(3n),right=rational(1n,3n)
  check(five,[-4,3,0,4,3],[left,right])
  check(five,[4,3,0,-4,3],[left,right])
  check(five,[0,3,0,-6,3],[left])
  check(five,[0,3,0,4,3],[right])
  check(five,[-3,3,0,3,3],[])
  check(five,[-3,-4,0,-3,3],[rational(-2n)])
  check(five,[3,4,0,-3,-4],[rational(1n,2n),rational(-2n)])
  check(five,[0,5,0,0,5],[]) // skipped zero-length line in a closed path
})

test('zero and infinite half-angles drop out, off-axis tangencies count once',()=>{
  check(five,[-5,0,0,0,5],[rational(1n)])
  check(five,[5,0,0,0,-5],[rational(-1n)])
  check(five,[-6,0,0,6,0],[])
  for (const x of [-5,5]) check(five,[x,-1,0,x,1],[])
  check(five,[-3,5,0,0,5],[rational(1n)])
  check(five,[1,-5,0,-1,-5],[rational(-1n)])
  check(five,[1,5,0,2,5],[])
  check(five,[-6,6,0,6,6],[])
})

test('irrational roots retain their signed branches after clipping',()=>{
  // y=x at 45 and 225 degrees, and y=1/2 at 30 and 150 degrees.
  check(unit,[-1,-1,0,1,1],[radical(-1n,1n,2n),radical(-1n,-1n,2n)])
  check(unit,[1,0.5,0,0,0.5],[radical(2n,-1n,3n)],-1)
  check(unit,[-1,0.5,0,0,0.5],[radical(2n,1n,3n)],-1)
})

test('native circles and ARCs ignore both trims and skip coincident supports',()=>{
  const narrow=arc(0,1,1)
  for (const other of [circle(0,1,1),narrow,{...narrow,clockwise:true}])
    check(unit,other,[radical(2n,-1n,3n),radical(2n,1n,3n)])
  for (const other of [unit,circle(0,0,1),{...unit,startAngle:-1,clockwise:true},
    circle(0,0,2),circle(0,3,1)]) check(unit,other,[])
  // Radii 2 and 1 at distance 2 give (7/4,+/-sqrt(15)/4).
  check(arc(0,0,2),circle(2,0,1),[radical(0n,1n,15n,15n),radical(0n,-1n,15n,15n)])
  check(five,circle(0,-10,5),[rational(-1n)])
  check(five,circle(0,3,2),[rational(1n)])
  for (const x of [-5,5]) {
    check(five,arc(x,5,5),[rational(1n)])
    check(five,circle(2*x,0,5),[])
  }
})

test('same-support bulges contribute just their nonhorizontal endpoints',()=>{
  for (const k of [2,-0.5]) {
    const tips=[rational(3n),rational(1n,3n)]
    check(five,[-4,3,k,4,3],tips)
    check(five,[4,3,-k,-4,3],tips)
  }
  check(five,[3,4,1,-3,-4],[rational(1n,2n),rational(-2n)])
  check(five,[5,0,-1,-5,0],[])
  check(arc(0,0,13),[-12,5,1.5,12,5],[rational(5n),rational(1n,5n)])
  check(arc(0,0,25),[25,0,0.5,-7,24],[rational(4n,3n)])
  check(arc(0,0,25),[-25,0,0.5,7,-24],[rational(-3n,4n)])
})

test('major and minor bulges select opposite caps and include their shared ends',()=>{
  // Both supports have center (0,-3) and radius 5. The circle at
  // (6,-3) intersects them at (3,1) and (3,-7), on opposite caps.
  for (const [k,t] of [[2,-2n],[-0.5,2n]]) {
    for (const other of [[-4,0,k,4,0],[4,0,-k,-4,0]]) {
      check(arc(6,-3,5),other,[rational(t)])
      check(arc(0,3,5),other,[rational(-3n),rational(-1n,3n)])
      check(arc(0,7,5),other,k===2?[]:[rational(-1n)])
    }
    // Rotate and scale by the complex factor (4+3i)/8.
    check(arc(33/8,6/8,25/8),[-2,-1.5,k,2,1.5],[rational(k===2?-1n:7n)],-3)
  }
})

test('semicircles can retain zero, one or two irrational cuts',()=>{
  const upper=radical(0n,1n,3n,3n),lower=radical(0n,-1n,3n,3n)
  check(unit,[1,-1,1,1,1],[])
  check(unit,[1,-1,-1,1,1],[upper,lower])
  check(unit,[0,0,1,2,0],[lower])
  check(unit,[0,0,-1,2,0],[upper])
})

test('translation and exact grid refinement leave the half-angles unchanged',()=>{
  const target=arc(-28,4,20),line=[-16,-16,0,-16,24]
  for (const base of [2,0,-1074]) {
    check(target,line,[rational(1n,2n),rational(-1n,2n)],base)
    check(target,[-44,16,2,-12,16],[rational(3n),rational(1n,3n)],base)
  }
  assert.throws(()=>orderEvents(unit,[0,0.5,0,1,0.5],0),/grid/)
})

test('one subnormal separates near-axis roots and both sides of tangency',()=>{
  const e=Number.MIN_VALUE,h=1n<<1074n
  // At y=1/h, the half-angles are h +/- sqrt(h²-1).
  check(unit,[0,e,0,1,e],[radical(h,-1n,h*h-1n)],-1074)
  check(unit,[-1,e,0,0,e],[radical(h,1n,h*h-1n)],-1074)
  const line=[-1,1,0,1,1]
  check(arc(0,-e,1),line,[],-1074)
  check(unit,line,[rational(1n)],-1074)
  check(arc(0,e,1),line,[radical(h,-1n,2n*h-1n,h-1n),radical(h,1n,2n*h-1n,h-1n)],-1074)
})

test('a subnormal bulge on an integer grid separates a miss from two roots',()=>{
  const target=arc(0,1,1),e=Number.MIN_VALUE,h=1n<<1074n
  check(target,[-1,0,e,1,0],[])
  // The opposite cap rises to 1/h. Its circle has x²+y²+(h-1/h)y=1.
  // With x²+y²=2y on the target, y=h/L, hence sin(theta)=-M/L.
  const L=h*h+2n*h-1n,M=L-h,q=L*L-M*M
  check(target,[-1,0,-e,1,0],[radical(-L,-1n,q,M),radical(-L,1n,q,M)])
})
