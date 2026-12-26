// All sources, cuts, left walks and expected projections are constructed here.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditRoundedEmbedding,auditRounding} from './algebraic-audit-round.mjs'

// Local units are one binary64 step at 3 * 2^28. Only x is translated.
// Never add a fractional offset to the large origin in floating point.
const origin=3n<<51n, unit=2**-23
const X=i=>Number(origin+BigInt(i))*unit
function drawing() {
  const raw=[],g={schema:'kjdraw.algebraic-network.v1',exponent:-23,sources:[],
    points:[],edges:[],walks:[],faces:[{shell:null,holes:[]}]}
  const projection={points:[],bulges:[]},exterior=[]
  // Exact local x = x + u sqrt(3). Check the supplied nearest integer
  // before translating. All squares below are small exact dyadics.
  function point(x,y,rounded=x,u=0) {
    const delta=Math.abs(rounded-x)
    if (u) {
      assert.equal(Math.sign(rounded-x),Math.sign(u))
      assert.ok(delta>=1 && (delta-.5)**2<3*u*u && 3*u*u<(delta+.5)**2)
    } else assert.ok(delta<.5 || delta===.5 && rounded%2===0)
    projection.points.push([X(rounded),y*unit])
    return g.points.push({x:String(8n*origin+BigInt(8*x)),y:String(8*y),
      u:String(8*u),v:'0',r:u?'3':'0',w:'8'})-1
  }
  function segment(x,y,a,b,bulge=0) {
    raw.push([X(x),y*unit,bulge,X(a),b*unit])
    return g.sources.push({start:[X(x),y*unit,0],end:[X(a),b*unit,0],bulge})-1
  }
  function circle(x,r) {
    const row={center:[X(x),0,0],radius:r*unit,clockwise:false}
    raw.push(row)
    return g.sources.push(structuredClone(row))-1
  }
  // Return the half-edge in construction order even for reversed storage.
  function edge(source,a,b,k=0,half,reverse=false) {
    const use={source,reverse}
    if (half!==undefined) use.half=half
    projection.bulges.push(reverse?-k:k)
    const id=g.edges.push({from:reverse?b:a,to:reverse?a:b,uses:[use]})-1
    return 2*id+Number(reverse)
  }
  const walk=path=>g.walks.push(path)-1
  const face=(...path)=>g.faces.push({shell:walk(path),holes:[]})-1
  function hole(owner,...path) {
    const id=walk(path)
    g.faces[owner].holes.push(id)
    exterior.push(id) // in order of first vertex of each component
  }
  return {raw,g,projection,exterior,point,segment,circle,edge,face,hole}
}

function check({raw,g,projection,exterior},contacts,reason) {
  const original=auditNetwork(raw,g)
  assert.equal(original.contacts,contacts)
  assert.deepEqual(original.sections.exterior,exterior)
  if (reason) {
    // Require the same geometric failure on the hand-computed projection.
    assert.throws(()=>auditRoundedEmbedding(g,projection),reason)
    assert.throws(()=>auditRounding(raw,g),reason)
  } else {
    const result=auditRounding(raw,g)
    assert.deepEqual(result.projection,projection)
    assert.deepEqual(result.topology,original.topology)
    assert.deepEqual(result.sections.exterior,exterior)
  }
}

// The diagonal meets y=0 at a+1/2. Shifting everything by one step
// changes which end of that rounding cell is even. With a spur, the
// west tip is farther away and D->cut overlaps D->tip instead.
function nearTip(a,spur) {
  const mesh=drawing(),{point,segment,edge,hole}=mesh
  const west=spur?a-1:a
  const line=segment(west,0,a+3,0),diagonal=segment(a,-1,a+1,1)
  const w=point(west,0),e=point(a+3,0),d=point(a,-1),t=point(a+1,1)
  const cut=point(a+.5,0,a===0?0:2)
  const left=edge(line,w,cut),right=edge(line,cut,e)
  const down=edge(diagonal,d,cut),up=edge(diagonal,cut,t)
  const path=[left,up,up^1,right,right^1,down^1]
  if (spur) {
    const twig=edge(segment(a,-1,a,-.5),d,point(a,-.5))
    path.push(twig,twig^1)
  }
  hole(0,...path,down,left^1)
  return mesh
}

test('near-endpoint ties select a vertex collision or a partial overlap without a collision',()=>{
  for (const spur of [false,true]) {
    const contacts=spur?2:1
    check(nearTip(1,spur),contacts)
    check(nearTip(0,spur),contacts,spur?/rounded edge overlap/:/rounded vertex collision/)
  }
})

// Binary64 candidates for tan(sweep/4). Bracket each exact root between
// adjacent rounding midpoints using integer polynomials, without trig.
const k30=0.13165249758739586,k90=0.41421356237309503
const k120=0.5773502691896257,k150=0.7673269879789604
test('independent nearest cells for the four circular sweeps',()=>{
  // 2 sin(sweep) - 1 changes sign in opposite directions at 30 and 150.
  const sine=(n,d)=>8n*n*d*(d*d-n*n)-(d*d+n*n)**2n
  const quarter=(n,d)=>(n+d)**2n-2n*d*d
  const third=(n,d)=>3n*n*n-d*d
  for (const [k,bits,f] of [[k30,55,sine],[k90,54,quarter],[k120,53,third],
    [k150,53,(n,d)=>-sine(n,d)]]) {
    const n=BigInt(k*2**bits),d=1n<<BigInt(bits+1)
    assert.ok(n>2n**52n && n<2n**53n)
    assert.ok(f(2n*n-1n,d)<0n && f(2n*n+1n,d)>0n)
    if (k===k90) assert.ok(quarter(2n*n,d)<0n,'the quarter turn rounds down')
  }
})

// A diameter seam R has a vertical twig on the exterior. The positive
// cut at height h is (h sqrt(3),h). For h=1 it rounds to (2,1) directly
// above R. The CCW arc bows right of the twig, moving it into the disk.
// For h=2 the cut rounds to (3,2) and the arc stays left of x=4.
function radicalFan(h) {
  const mesh=drawing(),{circle,point,edge,segment,face,hole}=mesh
  const r=2*h,c=circle(0,r)
  const l=point(-r,0),right=point(r,0),q=point(0,h,h===1?2:3,h)
  const low=edge(c,l,right,1,0),small=edge(c,right,q,k30,1),large=edge(c,q,l,k150,1)
  const line=segment(0,h,r+1,h)
  const inside=edge(line,point(0,h),q),outside=edge(line,q,point(r+1,h))
  const twig=edge(segment(r,0,r,.5),right,point(r,.5))
  face(low,small,inside^1,inside,large)
  hole(0,large^1,outside,outside^1,small^1,twig,twig^1,low^1)
  return mesh
}

test('quadratic line-circle cut swaps the seam fan without any extra intersection',()=>{
  check(radicalFan(2),2)
  check(radicalFan(1),2,/invalid left turn/)
})

// Two internally tangent upper semicircles start at (0,0). Only the
// split one has k90 instead of k=1. Since k90 rounds down, its initial
// tangent tilts left, towards the disk interior. Splitting the outer arc
// sends it inside the inner disk before it exits on the way to (-4,4).
// All vertices, including the contact and both twig ends, are exact.
function tangent(split) {
  const mesh=drawing(),{point,edge,segment,hole}=mesh
  const start=point(0,0),path=[]
  for (const r of [1,4]) {
    const arc=segment(0,0,-2*r,0,1),end=point(-2*r,0)
    if (r!==split) {
      const h=edge(arc,start,end,1)
      path.push(h,h^1)
    } else {
      const top=point(-r,r),first=edge(arc,start,top,k90),last=edge(arc,top,end,k90)
      const twig=edge(segment(-r,r,-r,r+1),top,point(-r,r+1))
      path.push(first,last,last^1,twig,twig^1,first^1)
    }
  }
  hole(0,...path)
  return mesh
}

test('bulge rounding alone introduces a second contact between tangent arcs',()=>{
  check(tangent(1),2)
  check(tangent(4),2,/rounded non-vertex contact/)
})

// A radius of 1.5 rounds to 2 or 1 via the two ties at its seams.
// A detached vertical segment can change owner with both ends still
// strictly separated from the new rim. No walk or fan has changed.
function ownership(a,lo) {
  const mesh=drawing(),{circle,point,edge,segment,face,hole}=mesh
  const r=a===0?2:1,c=circle(a,1.5)
  const left=point(a-1.5,0,a-r),right=point(a+1.5,0,a+r)
  const low=edge(c,left,right,1,0),high=edge(c,right,left,1,1)
  const disk=face(low,high)
  hole(0,high^1,low^1)
  const hi=lo+.25
  const twig=edge(segment(a,lo,a,hi),point(a,lo),point(a,hi))
  hole(hi<1.5?disk:0,twig,twig^1)
  return mesh
}

test('even ties expand and contract a rim across a disjoint component',()=>{
  check(ownership(0,17/8),0)
  check(ownership(1,5/8),0)
  check(ownership(0,13/8),0,/incorrect face ownership/)
  check(ownership(1,9/8),0,/incorrect face ownership/)
})

// Tangent radius-4 disks. Each rail cuts every disk at c +/- 2 sqrt(3).
// Both cuts move inward (3 < 2 sqrt(3) < 3.5). The short arcs stay
// between seam and cut since atan(1/2) > 15 degrees. The 120 degree
// middle arcs stay beyond the rails. Each disk retains three cells and
// each tangency retains two more, one above and one below the seam.
function chain(n) {
  const mesh=drawing(),{point,circle,segment,edge,face,hole}=mesh
  const end=8*n+1,bottom=segment(-1,-2,end,-2),top=segment(-1,2,end,2)
  let left=point(0,0),lower=point(-1,-2),upper=point(-1,2)
  let prevLow,prevHigh
  const south=[],north=[]
  for (let i=0;i<n;i++) {
    const x=8*i+4,c=circle(x,4),right=point(x+4,0)
    const sw=point(x,-2,x-3,-2),se=point(x,-2,x+3,2)
    const nw=point(x,2,x-3,-2),ne=point(x,2,x+3,2)
    // Store alternate half-circles backwards, including their signed k.
    const low=(a,b,k)=>edge(c,a,b,k,0,i%2===0)
    const high=(a,b,k)=>edge(c,a,b,k,1,i%2===1)
    const swArc=low(left,sw,k30),bottomArc=low(sw,se,k120),seArc=low(se,right,k30)
    const neArc=high(right,ne,k30),topArc=high(ne,nw,k120),nwArc=high(nw,left,k30)
    const below=edge(bottom,lower,sw),above=edge(top,upper,nw)
    const floor=edge(bottom,sw,se),roof=edge(top,nw,ne)
    face(bottomArc,floor^1)
    face(swArc,floor,seArc,neArc,roof^1,nwArc)
    face(roof,topArc)
    if (i) {
      face(below,swArc^1,prevLow^1)
      face(prevHigh^1,nwArc^1,above^1)
    } else {
      south.push(swArc,below^1)
      north.push(nwArc^1,above^1)
    }
    south.push(below,bottomArc)
    north.push(above,topArc^1)
    prevLow=seArc
    prevHigh=neArc
    left=right
    lower=se
    upper=ne
  }
  const lastLow=edge(bottom,lower,point(end,-2)),lastHigh=edge(top,upper,point(end,2))
  south.push(lastLow,lastLow^1,prevLow)
  north.push(lastHigh,lastHigh^1,prevHigh^1)
  hole(0,...north,...south.reverse().map(h=>h^1))
  return mesh
}

test('128 tangent disks and two secants preserve 638 bounded cells and four tails',()=>{
  const n=128,mesh=chain(n),{g}=mesh
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
    [5*n+5,10*n+2,5*n-1,5*n-1])
  check(mesh,4*n+n-1)
})
