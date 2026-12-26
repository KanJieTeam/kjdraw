import assert from 'node:assert/strict'
import test from 'node:test'
import {classifyContact} from './algebraic-audit-round-contact.mjs'

const point=(x,y,w=1,u=0,v=0,r=0,exponent=0)=>({
  x:String(x),y:String(y),u:String(u),v:String(v),r:String(r),w:String(w),exponent,
})
const reverse=([x,y,k,u,v])=>[u,v,k?-k:0,x,y]
const upper=[-1,0,-1,1,0],tiny=Number.MIN_VALUE

// Reversing either atom preserves its span. Swapping them swaps only the flags.
function check(a,b,p,interior,kind) {
  for (const s of [a,reverse(a)]) for (const t of [b,reverse(b)]) {
    assert.deepEqual(classifyContact(s,t,p),{interior,kind})
    assert.deepEqual(classifyContact(t,s,p),{interior:[interior[1],interior[0]],kind})
  }
}

function reject(a,b,p) {
  assert.throws(()=>classifyContact(a,b,p))
  assert.throws(()=>classifyContact(b,a,p))
}

test('finite segments distinguish a proper cut, a T and a shared vertex',()=>{
  const diagonal=[0,0,0,1,1]
  check(diagonal,[0,1,0,1,-1],point(1,1,3),[true,true],'crossing')
  check(diagonal,[0,2,0,2,0],point(1,1),[false,true],'crossing')
  reject(diagonal,[1,1,0,2,0],point(1,1))
  reject(diagonal,[0,4,0,4,0],point(2,2)) // beyond the diagonal
  reject(diagonal,[0,1,0,1,-1],point(1,1,2)) // in both boxes, off the second line

  // Both coordinates of the strict interior cut would round to zero.
  check([0,0,0,tiny,tiny],[0,tiny,0,tiny,0],point(1,1,1,0,0,0,-1075),[true,true],'crossing')
})

test('a shared endpoint and a second cut on the same secant are decided separately',()=>{
  // x²+y²=25 and 2y=x+5 give (-5,0) and (3,4).
  const arc=[-5,0,-1,5,0],line=[-5,0,0,7,6],p=point(3,4)
  reject(arc,line,point(-5,0))
  check(arc,line,p,[true,true],'crossing')
  check(arc,[-5,0,0,3,4],p,[true,false],'crossing')
  reject(arc,line,point(1,3))
  reject(arc,line,point(-3,4))
  // 3x+4y=25 is tangent. The second encoding is (9-2√9,-5+3√9).
  for (const q of [p,point(9,-5,1,-2,3,9)])
    check(arc,[-1,7,0,7,1],q,[true,true],'tangent')
})

test('tangency and transversality are independent of which atom ends',()=>{
  check(upper,[1,-1,0,1,1],point(1,0),[false,true],'tangent')
  check(upper,[-2,0,0,2,0],point(-1,0),[false,true],'crossing')
  const p=point(0,1)
  check(upper,[0,1,0,2,1],p,[true,false],'tangent')
  check(upper,[0,1,1,0,3],p,[true,false],'tangent')
  check(upper,[0,1,1,2,1],p,[true,false],'crossing')
  // External and internal circle tangencies at the same north pole.
  check(upper,[-1,2,1,1,2],p,[true,true],'tangent')
  check(upper,[-2,-1,-1,2,-1],p,[true,true],'tangent')
})

test('only one conjugate on x+y=1 belongs to the upper radius-two semicircle',()=>{
  const arc=[-2,0,-1,2,0],line=[-2,3,0,3,-2]
  // ((1-√7)/2,(1+√7)/2), with square factors moved into the radical.
  const p=point(1,1,2,-1,1,7),h=1n<<1100n
  for (const q of [p,point(3,3,12,-1,1,63,1),point(h,h,2n*h,-1,1,7n*h*h)])
    check(arc,line,q,[true,true],'crossing')
  reject(arc,line,point(1,1,2,1,-1,7))
  reject(arc,[1,0,0,3,-2],p)
  reject(arc,line,point(h,h,2n*h,-1,1,7n*h*h+1n)) // still on the line
})

test('unequal circles admit both roots on their facing halves',()=>{
  // x²+y²=4 and (x-2)²+y²=1 give x=7/4, y=±√15/4.
  const right=[0,-2,1,0,2],left=[2,-1,-1,2,1]
  for (const sign of [-1,1]) {
    check(right,left,point(7,0,4,0,sign,15),[true,true],'crossing')
    check(right,left,point(21,0,3,0,sign,135,-2),[true,true],'crossing')
  }
  reject(right,left,point(7,0,4,0,1,14))
})

test('complementary minor and major sweeps select opposite roots on the same support',()=>{
  // Center (0,-3), radius 5. At x=1 the two heights are -3±2√6.
  const minor=[-4,0,-0.5,4,0],major=[-4,0,2,4,0],line=[1,-9,0,1,3]
  for (const [arc,other,sign] of [[minor,major,1],[major,minor,-1]]) {
    const p=point(1,-3,1,0,2*sign,6)
    check(arc,line,p,[true,true],'crossing')
    reject(other,line,p)
  }
  check(major,[5,-4,0,5,-2],point(5,-3),[true,true],'tangent')
  reject(minor,[5,-4,0,5,-2],point(5,-3))
})

test('oblique tangency survives cancellation of square radicals in both coordinates',()=>{
  // The centers (12,-9), (-12,9) and radii 25, 5 put the contact
  // five sixths of the way from the first center to the second.
  const minor=[-12,-16,-0.5,12,16],lower=[-17,9,1,-7,9]
  const h=1n<<1100n
  check(minor,lower,point(-8,6),[true,true],'tangent')
  check(minor,lower,point(h-8n,6n-h,1,-1,1,h*h),[true,true],'tangent')
  reject(minor,lower,point(h-8n,6n-h,1,-1,1,h*h+1n))
})

test('one subnormal step separates a tangent, two crossings and a miss',()=>{
  const arc=[-1,-1,-1,1,-1],line=y=>[-1,y,0,1,y],d=1n<<1074n
  check(arc,line(0),point(0,0),[true,true],'tangent')
  // x²+(1-1/d)²=1 gives d²x²=2d-1. Dropping the last unit forges a root.
  for (const sign of [-1,1])
    check(arc,line(-tiny),point(0,-1,1,sign,0,2n*d-1n,-1074),[true,true],'crossing')
  reject(arc,line(-tiny),point(0,-1,1,1,0,2n*d,-1074))
  reject(arc,line(tiny),point(0,1,1,0,0,0,-1074))
})

test('one subnormal step splits an endpoint tangent into roots on opposite sides of the end',()=>{
  const arc=[0,-1,-1,2,-1],line=y=>[1,y,0,2,y],d=1n<<1074n
  check(arc,line(0),point(1,0),[true,false],'tangent')
  // d²(x-1)²=2d-1 at y=-1/d. Both roots round to the left endpoint.
  const left=point(d,-1,1,-1,0,2n*d-1n,-1074),right=point(d,-1,1,1,0,2n*d-1n,-1074)
  for (const p of [left,right])
    check(arc,[0,-tiny,0,2,-tiny],p,[true,true],'crossing')
  check(arc,line(-tiny),right,[true,true],'crossing')
  reject(arc,line(-tiny),left)
  reject(arc,line(-tiny),point(d,-1,1,1,0,2n*d,-1074))
  reject(arc,line(tiny),point(d,1,1,0,0,0,-1074))
})

test('near-tangent unit circles cross even when their center separation rounds to two',()=>{
  // Centers (0,-1) and (0,1-1/d) put the radical axis at y=-1/(2d).
  const a=[-1,-1,-1,1,-1],y=1-2**-53,b=[-1,y,1,1,y],d=1n<<53n
  for (const sign of [-1,1])
    check(a,b,point(0,-1,1,sign,0,4n*d-1n,-54),[true,true],'crossing')
  reject(a,b,point(0,0))
})

test('extreme finite bulges retain the midpoint tangent and cross the chord at its ends',()=>{
  for (const exponent of [-1074,600]) {
    const k=2**exponent,arc=[-1,0,k,1,0],axis=[-2,0,0,2,0]
    check(arc,[-1,-k,0,1,-k],point(0,-1,1,0,0,0,exponent),[true,true],'tangent')
    check(arc,axis,point(1,0),[false,true],'crossing')
    reject(arc,axis,point(0,0))
  }
})

test('the point grid is independent of both projected atoms',()=>{
  // Top of the circle centered at (1/4,-1/8) with radius 1/2.
  const a=[-1/4,-1/8,-1,3/4,-1/8],b=[tiny,3/8,0,2**900,3/8]
  for (const p of [point(2,3,8),point(2,3,1n<<4099n,0,0,0,4096),
    point(2n<<4093n,3n<<4093n,1,0,0,0,-4096)])
    check(a,b,p,[true,true],'tangent')
  reject(a,b,point(2,3,1,0,0,0,-2))
})

test('overlap on a common support supplies no isolated contact',()=>{
  reject([-2,-2,0,2,2],[1,1,0,0,0],point(0,0))
  reject(upper,reverse(upper),point(0,1))
  // Different chords and sweeps, same circle centered at (0,-3).
  reject([-4,0,2,4,0],[-5,-3,1,5,-3],point(0,-8))
})

test('degenerate atoms and malformed point fields cannot certify a valid crossing',()=>{
  const a=[-1,0,0,1,0],b=[0,-1,0,0,1],p=point(0,0)
  check(a,b,p,[true,true],'crossing')
  for (const bad of [[0,0,0,0,0],[0,0,1,0,0],[-1,0,0,1],[...a,0],
    [-1,0,NaN,1,0],[-1,0,0,Infinity,0],[-1,0,'0',1,0]])
    reject(bad,b,p)
  for (const change of [{x:0},{y:'0.0'},{u:' '},{v:'0x0'},{r:'-1'},{w:'0'},{w:'-1'},
    {exponent:'0'},{exponent:0.5},{exponent:4097},{x:'0'.repeat(16385)}])
    reject(a,b,{...p,...change})
  const {exponent,...missing}=p
  reject(a,b,missing)
})
