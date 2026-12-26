// Independent exact oracle for high winding in Region and Sequence.
// Every retained interval in these fixtures is a complete horizontal
// diameter or a semicircle. The only contacts are original endpoints.
import assert from 'node:assert/strict'
const circle=(x=0,radius=1,clockwise=false)=>({center:[x,0,0],radius,clockwise})
const point=(x,bulge)=>({point:[x,0,0],bulge})
const path=vertices=>({closed:true,vertices})
const copies=(n,source)=>Array(n).fill(source)
const op=(contours,fillRule='nonzero')=>({fillRule,contours})
const step=(operation,left,right)=>({operation,left,right})
const A=circle(), B=circle(2), outer=circle(0,2,true), cw=circle(0,1,true)
const top=path([point(1,1),point(-1,0)])
const bottom=path([point(-1,1),point(1,0)])
const arcRing=path([point(-1,-1),point(1,-1)])
// Each tuple is [origin x, target x, signed bulge]. All ordinates are 0.
const disk=(x=0,r=1,d=1)=>[[x-r,x+r,d],[x+r,x-r,d]]
const whole=[disk()], pair=[disk(),disk(2)], annulus=[disk(0,2),disk(0,1,-1)]
const upper=[[[1,-1,1],[-1,1,0]]]
const seqUnion=[step('union',0,1),step('intersection',2,2)]
const seqDiff=[step('xor',0,1),step('intersection',2,0)]
const region=(id,first,second,expected,operation='union')=>({
  id,request:{operation,operands:[first,second]},expected,
})
const sequence=(id,first,second,expected,steps=seqUnion)=>({
  id,request:{operands:[first,second],steps},expected,
})

// A full circle costs two spans. The small version preserves parity
// and signed cancellation while avoiding large allocations in CI.
export function* largeWindingCases(full=false) {
  const m=full?32768:8, n=2*m, empty=op([])
  // On a clockwise circle the nonzero side is the stored right side.
  // -65536 becomes zero in Int16. -32769 becomes +32767.
  yield region('negative-limit',op(copies(n,cw)),empty,whole)
  yield sequence('negative-limit-sequence',op(copies(n,cw)),empty,whole)
  yield region('negative-past-min',op(copies(m+1,cw)),empty,whole)
  // First curve clockwise, then 32769 counterclockwise copies, so
  // the representative's right side contains +32768, not exterior 0.
  yield sequence('positive-past-max',op([cw,...copies(m+1,A)]),empty,whole)
  yield region('negative-min',op(copies(m,cw)),empty,whole)
  yield region('even-limit',op(copies(n,cw),'evenodd'),empty,[])
  yield sequence('odd-limit',op(copies(n-1,cw),'evenodd'),empty,whole)
  yield region('coincident-cancel',op([...copies(m,cw),...copies(m,A)]),empty,[])
  yield sequence('coincident-imbalance',op([...copies(m+1,cw),...copies(m-1,A)]),empty,whole)
  // Each operand has its own winding even when the directed sum vanishes.
  yield region('independent-signs',op(copies(m,cw)),op(copies(m,A)),whole,'intersection')
  // Tangent full disks share exactly one endpoint. They must remain
  // two simple, individually counterclockwise loops.
  yield sequence('external-contact',op(copies(m+1,cw)),op(copies(m-1,B)),pair)
  // The center winding is zero only in the balanced nested case.
  yield region('nested-cancel',op([...copies(m,outer),...copies(m,A)]),empty,annulus)
  yield region('nested-imbalance',op([...copies(m+1,outer),...copies(m-1,A)]),empty,[disk(0,2)])
  yield sequence('nested-difference',op(copies(m+1,outer)),op(copies(m-1,A)),annulus,seqDiff)
  // Two semicircular caps have opposite directed diameters. Only the
  // two circular sides remain after union. Difference keeps the diameter.
  yield region('shared-chord',op(copies(m+1,top)),op(copies(m-1,bottom)),whole)
  yield sequence('retained-chord',op(copies(m+1,top),'evenodd'),op(copies(m-1,bottom)),upper,seqDiff)
  // The same winding using both native circles and explicit bulges.
  yield region('mixed-circle',op([...copies(m,cw),...copies(m,arcRing)]),empty,whole)
  yield sequence('mixed-cancel',op([...copies(m,A),...copies(m,arcRing)]),empty,[])
  // One contour walks the same circle 65536 times.
  yield sequence('single-walk',op([path(Array.from({length:2*n},(_,i)=>point(i%2?1:-1,-1)))]),empty,whole)
  // A surviving source ID near 65535 and an edge index beyond 65535.
  yield region('late-ring',op([...copies(m-1,cw),...copies(m-1,A),B]),empty,[disk(2)])
  const v=Array.from({length:2*(n-1)},(_,i)=>point(i%2?-1:1,i%4<2?-1:1))
  v.push(point(1,1),point(3,1))
  yield sequence('late-edge',op([path(v)]),empty,pair)
}

// The first input has exactly 131073 vertices. The second has 65538
// input spans, but both transverse contacts split every circle into four
// arcs, for 131076 expanded spans. Neither refusal is a successful solve.
export function* largeWindingLimits() {
  const triangle=path([point(3,0),point(4,0),{point:[3,1,0],bulge:0}])
  yield region('input-budget',op([...copies(65535,cw),triangle]),op([]),[])
  yield sequence('expanded-budget',op(copies(32768,cw)),op([circle(1)]),[])
}

function verifyPoint(p,x,exponent) {
  const {x:a,y:b,u,v,r,w}=p
  for (const k of [a,b,u,v,r,w]) assert.ok(typeof k==='string' && /^-?\d+$/.test(k) && k.length<=1024)
  const d=BigInt(w), rad=BigInt(r)
  assert.ok(rad>=0n && d>0n)
  const scale=1n<<BigInt(Math.max(0,exponent)),den=1n<<BigInt(Math.max(0,-exponent))
  function axis(c,q,value) {
    const h=BigInt(value)*d*den-BigInt(c)*scale, j=BigInt(q)*scale
    assert.equal(h*h,j*j*rad,'coordinate does not match expected endpoint')
    assert.ok(!h || (h>0n)===(j>0n),'wrong radical branch')
  }
  axis(a,u,x)
  axis(b,v,0)
}

function directedSpan(source,e) {
  assert.equal(typeof e.reverse,'boolean')
  assert.ok(Number.isSafeInteger(e.index) && e.index>=0)
  let a,b,k
  if ('center' in source) {
    assert.ok(e.index<2)
    const x=source.center[0],r=source.radius
    a=e.index?x+r:x-r
    b=e.index?x-r:x+r
    k=source.clockwise?-1:1
  } else {
    const vs=source.vertices
    assert.ok(e.index<vs.length)
    a=vs[e.index].point[0]
    b=vs[(e.index+1)%vs.length].point[0]
    k=vs[e.index].bulge
  }
  return e.reverse?[b,a,-k]:[a,b,k]
}

export function checkLargeWinding({request,expected},g) {
  const seq='steps' in request
  assert.equal(g.schema,seq?'kjdraw.algebraic-sequence.v1':'kjdraw.algebraic-region.v1')
  if (seq) assert.deepEqual(g.steps,request.steps)
  else assert.equal(g.operation,request.operation)
  assert.deepEqual(g.operands,request.operands.map(({fillRule,contours})=>({fillRule,count:contours.length})))
  const raw=request.operands.flatMap(o=>o.contours)
  assert.equal(g.sources.length,raw.length)
  for (let i=0;i<raw.length;i++) assert.deepEqual(g.sources[i],raw[i])
  const ids=new Set(),points=new Map(),loops=new Set()
  assert.ok(Number.isInteger(g.exponent) && Math.abs(g.exponent)<=1074)
  assert.equal(g.loops.length,expected.length)
  assert.equal(g.holes.length,expected.length)
  assert.equal(g.edges.length,2*expected.length)
  const valid=(n,a)=>Number.isSafeInteger(n) && n>=0 && n<a.length
  for (const [i,loop] of g.loops.entries()) {
    assert.equal(loop.length,2)
    const spans=loop.map((id,j)=>{
      assert.ok(valid(id,g.edges) && !ids.has(id))
      ids.add(id)
      const e=g.edges[id]
      assert.ok(valid(e.ring,raw) && valid(e.from,g.points) && valid(e.to,g.points))
      assert.ok(e.from!==e.to && e.to===g.edges[loop[1-j]].from)
      const span=directedSpan(raw[e.ring],e)
      verifyPoint(g.points[e.from],span[0],g.exponent)
      assert.ok(!points.has(span[0]) || points.get(span[0])===e.from,'duplicated contact')
      points.set(span[0],e.from)
      return span
    })
    const which=expected.findIndex(row=>row.every(want=>spans.some(got=>want.every((v,j)=>v===got[j]))))
    assert.ok(which>=0 && !loops.has(which),'wrong support, orientation or loop')
    loops.add(which)
    assert.equal(g.holes[i],expected[which].some(s=>s[2]<0))
  }
  assert.equal(ids.size,g.edges.length)
  assert.equal(points.size,g.points.length)
}
