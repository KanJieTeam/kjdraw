// Certify a two-sided Hausdorff upper bound on two verified binary64 traces.
// An interval of a source atom may be covered by ANY target atom. Lift the
// source to (x,y,x²+y²). The parts of a disk, strip or annular sector used
// below have linear inequalities in these three coordinates. A rational
// quadratic with positive weights stays in its lifted control triangle.
import assert from 'node:assert/strict'
import {binary} from './algebraic-audit-geometry.mjs'
import {segmentTrial,verifySegmentPieces} from './algebraic-audit-sweep-segment-cover.mjs'
import {concentricTrial,verifyConcentric} from './algebraic-audit-sweep-concentric.mjs'
import {arcTrial,verifyArcBands} from './algebraic-audit-sweep-arc-cover.mjs'

function grid(graph,images,unit) {
  assert.ok(graph.edges.length,'empty trace')
  return images.map(({points,bulges})=>{
    assert.equal(bulges.length,graph.edges.length)
    const pos=points.map(pair=>{
      assert.equal(pair.length,2)
      return pair.map(v=>{
        const [m,e]=binary(v)
        assert.ok(e>=unit,'inexact trace grid')
        return m<<BigInt(e-unit)
      })
    })
    return graph.edges.map(({from,to},i)=>{
      const [a,b]=pos[from],[c,d]=pos[to],dx=c-a,dy=d-b
      const [m,e]=binary(bulges[i])
      const p=m<<BigInt(Math.max(0,e)),q=1n<<BigInt(Math.max(0,-e))
      const row={a,b,c,d,dx,dy,p,q}
      if (!p || (!dx && !dy)) return row
      const v=2n*p*q,h=q*q-p*p,s=p>0n?1n:-1n
      const w=2n*v*s,x=(v*(a+c)-h*dy)*s,y=(v*(b+d)+h*dx)*s
      const ax=w*a-x,ay=w*b-y,bx=w*c-x,by=w*d-y
      const rr=ax*ax+ay*ay
      assert.equal(rr,bx*bx+by*by)
      return {...row,circle:{w,x,y,rr,ax,ay,bx,by,s,major:h<0n}}
    })
  })
}

// Every control must satisfy the SAME convex piece. For a circular
// target with center (x,y)/w, projection to the support circle works
// in its angular sector. The squared distance to the center must be
// between max(0,R-r)² and (R+r)², where R=sqrt(rr)/w.
// For a major arc the sector is a union of two half-planes.
function contains({a,b,c,d,dx,dy,circle},controls,r) {
  const r2=r*r
  const cap=(u,v)=>controls.every(([X,Y,Z,W])=>
    Z-2n*(u*X+v*Y)+(u*u+v*v-r2)*W<=0n)
  if (cap(a,b) || cap(c,d)) return true
  if (!circle) {
    const length=dx*dx+dy*dy
    return !!length && controls.every(([X,Y,,W])=>{
      const u=X-a*W,v=Y-b*W,t=u*dx+v*dy
      return t>=0n && t<=length*W && (u*dy-v*dx)**2n<=r2*length*W*W
    })
  }
  const {x,y,w,rr,ax,ay,bx,by,s,major}=circle
  const h=r2*w*w
  let start=true,end=true
  for (const [X,Y,Z,W] of controls) {
    const u=w*X-x*W,v=w*Y-y*W
    start=start && s*(ax*v-ay*u)>=0n
    end=end && s*(u*by-v*bx)>=0n
    if (!(major?start||end:start&&end)) return false
    const z=w*w*Z-2n*w*(x*X+y*Y)+(x*x+y*y-rr-h)*W
    if ((z>0n || rr>h) && z*z>4n*h*rr*W*W) return false
  }
  return true
}

const add=(u,v)=>u.map((x,i)=>x+v[i])
const scale=(u,k)=>u.map(x=>x*k)
const sub=(u,v)=>u.map((x,i)=>x-v[i])
function triangle({a,b,c,d,dx,dy,p,q}) {
  const l=[a,b,a*a+b*b,1n],h=[c,d,c*c+d*d,1n],w=p*p+q*q
  // Through the endpoints at t=±1 and the apex at t=0. Each lifted
  // coordinate times q²+p²t² has degree <=2, including x²+y² by
  // the circle equation (or directly for a segment).
  const x=q*(a+c)+p*dy,y=q*(b+d)-p*dx
  const middle=sub([2n*q*x,2n*q*y,x*x+y*y,4n*q*q],scale(add(l,h),w))
  return [scale(l,2n*w),middle,scale(h,2n*w)]
}

function split([a,b,c]) {
  const l=add(a,b),h=add(b,c),m=add(l,h)
  return [[scale(a,4n),scale(l,2n),m],[m,scale(h,2n),scale(c,4n)]]
}

const maxDepth=32
function model(graph,images,radius) {
  const {mantissa,exponent}=radius
  assert.ok(typeof mantissa==='string' && /^(0|[1-9][0-9]{0,4095})$/.test(mantissa) &&
    Number.isSafeInteger(exponent) && Math.abs(exponent)<=8192,'invalid trace radius')
  assert.deepEqual(radius,{mantissa,exponent})
  const n=BigInt(mantissa)
  assert.ok(n?n%2n:exponent===0,'noncanonical trace radius')
  let unit=Math.min(0,exponent)
  for (const {points} of images) for (const pair of points)
    for (const x of pair) unit=Math.min(unit,binary(x)[1])
  return {curves:grid(graph,images,unit),r:n<<BigInt(exponent-unit)}
}

// A failed interval test can be caused by a control point off the
// source, or by subdivision limits. Only report a separation candidate
// when an actual point of the source missed every target.
export function traceTrial(graph,base,candidate,radius) {
  const {curves,r}=model(graph,[base,candidate],radius)
  const sides=[[],[]]
  let work=0,witness
  for (const side of [0,1]) {
    const targets=curves[1-side]
    for (const [i,row] of curves[side].entries()) {
      const leaves=[]
      function visit(points,depth,cell) {
        if (points[1][3]>0n) {
          for (let j=0;j<targets.length;j++) {
            if (++work>250000) return false
            const index=(i+j)%targets.length
            if (contains(targets[index],points,r)) {
              leaves.push([depth,index])
              return true
            }
          }
          // The first and last control points are on the actual trace.
          // A failed test on an interior control alone is inconclusive.
          for (const end of [0,1]) {
            if (targets.some(t=>contains(t,[points[2*end]],r))) continue
            const denominator=2**depth
            const numerator=2*(cell+end)-denominator
            witness={side,edge:i,numerator,denominator}
            return false
          }
        }
        return depth<maxDepth && split(points).every((child,j)=>visit(child,depth+1,2*cell+j))
      }
      if (visit(triangle(row),0,0)) {
        sides[side].push(leaves)
        continue
      }
      if (witness) return {status:'point',witness}
      if (work>250000) return {status:'inconclusive'}
      if (row.circle) {
        const record=concentricTrial(row.circle,targets,r)
        if (record) {
          sides[side].push(record)
          continue
        }
      }
      // A straight source can require a non-dyadic handoff between
      // two target capsules or sectors. Any gap still needs a point
      // outside all targets, including arcs with irrational radii.
      const result=row.circle?arcTrial(row,targets,r,triangle,split):segmentTrial(row,targets,r)
      if (result.pieces || result.bands) {
        sides[side].push(result)
        continue
      }
      if (result.point) {
        const {numerator,denominator}=result.point
        const p=direct(row,BigInt(numerator),BigInt(denominator))
        if (!targets.some(t=>contains(t,[p],r)))
          return {status:'point',witness:{side,edge:i,numerator,denominator}}
      }
      return {status:'inconclusive'}
    }
  }
  return {status:'covered',proof:{radius,sides}}
}

export function traceCover(graph,base,candidate,radius) {
  return traceTrial(graph,base,candidate,radius).proof??null
}

// Rebuild each claimed interval independently from the complex parameter
// (qt-ip)/(q-ipt), t=m/n. No subdivision or coverage search is repeated.
function direct({a,b,c,d,dx,dy,p,q},m,n) {
  const w=q*q*n*n+p*p*m*m,u=(q*q+p*p)*m*n,v=p*q*(m*m-n*n)
  const x=(a+c)*w+dx*u-dy*v,y=(b+d)*w+dy*u+dx*v
  const z=x*x+y*y
  assert.equal(z%w,0n)
  return [2n*x,2n*y,z/w,4n*w]
}

export function verifyTraceCover(graph,base,candidate,proof) {
  const {radius,sides}=proof
  assert.deepEqual(proof,{radius,sides})
  const {curves,r}=model(graph,[base,candidate],radius)
  assert.ok(Array.isArray(sides) && sides.length===2,'missing trace direction')
  const total=2**maxDepth
  for (const side of [0,1]) {
    assert.ok(Array.isArray(sides[side]) && sides[side].length===graph.edges.length,'missing trace atom')
    for (const [i,row] of curves[side].entries()) {
      const leaves=sides[side][i]
      if (leaves && Object.hasOwn(leaves,'bands')) {
        verifyArcBands(row,curves[1-side],r,leaves,direct)
        continue
      }
      if (leaves && Object.hasOwn(leaves,'chain')) {
        verifyConcentric(row.circle,curves[1-side],r,leaves)
        continue
      }
      if (leaves && Object.hasOwn(leaves,'pieces')) {
        verifySegmentPieces(row,curves[1-side],r,leaves)
        continue
      }
      assert.ok(Array.isArray(leaves),'invalid trace list')
      let next=0
      for (const leaf of leaves) {
        assert.ok(Array.isArray(leaf) && leaf.length===2,'invalid trace leaf')
        const [depth,index]=leaf
        assert.ok(Number.isInteger(depth) && depth>=0 && depth<=maxDepth &&
          Number.isSafeInteger(index) && index>=0 && index<graph.edges.length,'invalid trace index')
        const step=total/2**depth
        assert.ok(next%step===0 && next+step<=total,'misaligned trace cover')
        const n=1n<<BigInt(depth),m=2n*BigInt(next/step)-n
        const l=direct(row,m,n),h=direct(row,m+2n,n)
        const mid=sub(scale(direct(row,m+1n,n),4n),add(l,h))
        assert.ok(mid[3]>0n && contains(curves[1-side][index],
          [scale(l,2n),mid,scale(h,2n)],r),'unproved trace interval')
        next+=step
      }
      assert.equal(next,total,'incomplete trace cover')
    }
  }
  return radius
}
