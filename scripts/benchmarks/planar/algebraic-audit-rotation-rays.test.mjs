import assert from 'node:assert/strict'
import {test} from 'node:test'
import {rotationRays} from './algebraic-audit-rotation-rays.mjs'

const point=(x,y,w=1,u=0,v=0,r=0)=>({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})
const circle=(x,y,radius,clockwise=false)=>({center:[x,y,0],radius,clockwise})
const use=(source,reverse=false)=>({source,reverse})
const edge=(from,to,...uses)=>({from,to,uses})

// The expected coefficients below allow any common positive rational scale.
function check(ray,r,[x,y,u=0,v=0],k=0,n=0n,d=1n) {
  assert.equal(ray.r,BigInt(r))
  const actual=[ray.x,ray.y,ray.u,ray.v],want=[x,y,u,v].map(BigInt)
  const i=want.findIndex(z=>z!==0n)
  assert.ok(actual[i]*want[i]>0n)
  for (let j=0;j<4;j++) assert.equal(actual[j]*want[i],want[j]*actual[i])
  assert.equal(ray.k,k)
  assert.ok(ray.d>0n)
  assert.equal(ray.n*d,n*ray.d)
  if (!k) assert.equal(ray.d,1n)
}

test('line uses agree up to scale and retain each endpoint field in half-edge order',()=>{
  const raw=[[4,8,0,-4,-8],[0,0,0,2,4]]
  const points=[point(0,0),point(0,0,2,1,2,2),point(0,0,1,1,2,3)]
  const edges=[edge(0,1,use(0,true),use(1)),edge(2,1,use(1,true),use(0))]
  const rays=rotationRays(raw,{points,edges,exponent:0},0)
  assert.equal(rays.length,4)
  check(rays[0],0,[1,2])
  check(rays[1],2,[-1,-2])
  check(rays[2],3,[-1,-2])
  check(rays[3],2,[1,2])
  assert.deepEqual(rotationRays([[1,1,0,1,1]],{points:[],edges:[],exponent:0},0),[])
})

test('a clockwise angular arc shares a reversed circle and semicircle on a finer grid',()=>{
  const arc={...circle(.5,-.25,1.25,true),startAngle:Math.PI/4,endAngle:0}
  const raw=[arc,circle(.5,-.25,1.25),[1.75,-.25,1,-.75,-.25]]
  const points=[point(7,-1,4),point(4,-2,8,5,5,2)]
  const edges=[edge(1,0,{...use(0),half:0},{...use(1,true),half:1},use(2,true))]
  const [a,b]=rotationRays(raw,{points,edges,exponent:0},-2)
  check(a,2,[0,0,1,-1],-1,1n,25n)
  check(b,0,[0,1],1,1n,25n)
})

test('oblique minor and major bulges have the same radius but different endpoint tangents',()=>{
  // The two possible centers are (1, 8.25) and (7, 3.75), radius 25/4.
  const points=[point(1,2),point(7,10)],edges=[edge(0,1,use(0),use(1,true))]
  for (const [t,start,end] of [
    [.5,[1,0],[7,-24]], [2,[7,-24],[1,0]],
    [-.5,[-7,24],[-1,0]], [-2,[-1,0],[-7,24]],
  ]) {
    const raw=[[1,2,t,7,10],[7,10,-t,1,2]]
    const [a,b]=rotationRays(raw,{points,edges,exponent:0},0)
    check(a,0,start,Math.sign(t),16n,625n)
    check(b,0,end,-Math.sign(t),16n,625n)
  }
})

test('a split major bulge uses both algebraic cuts, independently of its original tips',()=>{
  const raw=[[-2,0,2,2,0],circle(0,-1.5,2.5,true),[2,0,-2,-2,0]]
  const points=[point(0,-5,2,-1,0,21),point(0,-7,4,3,0,11)]
  const edges=[edge(0,1,use(0),use(1,true),use(2,true))]
  const [a,b]=rotationRays(raw,{points,edges,exponent:0},-1)
  check(a,21,[2,0,0,-1],1,1n,25n)
  check(b,11,[-1,0,0,-3],-1,1n,25n)
})

test('subnormal bulge and radius survive their distinct scalings',()=>{
  const t=Number.MIN_VALUE,q=1n<<1074n,edges=[edge(0,1,use(0))]
  const [a,b]=rotationRays([[-1,0,t,1,0]],{points:[point(-1,0),point(1,0)],edges,exponent:0},0)
  check(a,0,[q*q-1n,-2n*q],1,4n*q*q,(q*q+1n)**2n)
  check(b,0,[1n-q*q,-2n*q],-1,4n*q*q,(q*q+1n)**2n)
  const graph={points:[point(0,0),point(1,0)],edges,exponent:-1073}
  const [c,d]=rotationRays([circle(t,0,t,true)],graph,-1074)
  check(c,0,[0,1],-1,1n,1n)
  check(d,0,[0,1],1,1n,1n)
})

test('square radicands allow exact cancellation without erasing the vertex field',()=>{
  const m=1n<<300n,raw=[circle(0,0,1),[1,0,1,-1,0]]
  const points=[point(1n-m,0,1,1,0,m*m),point(-1,0)]
  const graph={points,edges:[edge(0,1,use(0),use(1))],exponent:0}
  const [a]=rotationRays(raw,graph,0)
  assert.equal(a.r,m*m)
  assert.equal(a.x+a.u*m,0n)
  assert.ok(a.y+a.v*m>0n)
  points[0]=point(-m,0,1,1,0,m*m)
  assert.throws(()=>rotationRays(raw,graph,0),/degenerate/)
})

test('reject an opposite or barely nonparallel third use',()=>{
  const points=[point(0,0),point(1,0)],raw=[[0,0,0,1,0],[0,0,0,2,0],[0,0,0,3,Number.MIN_VALUE]]
  const graph={points,edges:[edge(0,1,use(0),use(1),use(2))],exponent:0}
  assert.throws(()=>rotationRays(raw,graph,-1074),/direction/)
  raw[2]=[3,0,0,0,0]
  assert.throws(()=>rotationRays(raw,graph,-1074),/direction/)
})

test('two unit circles meet with positive tangent dot product but irrational determinant',()=>{
  const raw=[circle(0,0,1),circle(1,0,1)]
  const points=[point(1,0,2,0,1,3),point(1,0,2,0,-1,3)]
  const edges=[edge(0,1,use(0),use(1))]
  assert.throws(()=>rotationRays(raw,{points,edges,exponent:0},0),/direction/)
})

test('reject a common tangent with different signed curvature and check the far end too',()=>{
  const graph={points:[point(0,0),point(1,1)],edges:[edge(0,1,use(0),use(1))],exponent:0}
  const run=other=>rotationRays([circle(0,1,1),other],graph,-52)
  const r=1+Number.EPSILON
  for (const other of [circle(0,-1,1,true),circle(0,r,r),[0,0,0,1,0]])
    assert.throws(()=>run(other),/curvature/)
  // This forged use agrees in direction and curvature at the first point only.
  assert.throws(()=>run(circle(0,2,1)),/direction/)
})

test('reject incomplete use information and lossy grids',()=>{
  const raw=[[0,0,0,.5,0]],graph={points:[point(0,0),point(1,0,2)],exponent:0}
  for (const uses of [[],[use(1)],[{source:0}]])
    assert.throws(()=>rotationRays(raw,{...graph,edges:[edge(0,1,...uses)]},-1),/use/)
  const line={...graph,edges:[edge(0,1,use(0))]}
  for (const base of [0,1]) assert.throws(()=>rotationRays(raw,line,base),/grid/)
})
