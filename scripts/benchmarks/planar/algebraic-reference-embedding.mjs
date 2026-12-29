// Offline reference for a finite, already noded planar graph. One edge per
// geometric interval, oriented lex-forward on a line and CCW on a circle.
// All incident supports at a vertex use that vertex's one quadratic field.
import {axis, covers, ensure, point, sign, surd} from './algebraic-audit-geometry.mjs'

function ray(p,s,h) {
  const f=h%2?-1n:1n
  // Positive factors (the homogeneous denominator and the radius) do not
  // affect angular order. Curvature is zero or f*d/sqrt(rr).
  const [x,y,u,v,k,r]=s.d
    ? [f*(s.cy*p.w-s.d*p.y), f*(s.d*p.x-s.cx*p.w), -f*s.d*p.v, f*s.d*p.u, f*s.d,s.rr]
    : [f*s.B,-f*s.A,0n,0n,0n,1n]
  const sy=surd(y,v,p.r)
  const half=Number(sy<0 || (!sy && surd(x,u,p.r)<0))
  return {h,x,y,u,v,k,r,half}
}

function angular(a,b,r) {
  if (a.half!==b.half) return a.half-b.half
  const cross=surd(a.x*b.y-a.y*b.x+r*(a.u*b.v-a.v*b.u),
    a.x*b.v+a.u*b.y-a.y*b.u-a.v*b.x,r)
  if (cross) return -cross
  // At equal tangent angle a radius-epsilon disk cuts the outgoing
  // germs in increasing signed curvature order. Equal signed curvatures
  // here would mean a duplicate local edge on the very same support.
  return sign(a.k)-sign(b.k) || sign(a.k)*sign(a.k*a.k*b.r-b.k*b.k*a.r)
}

function isqrt(n) {
  if (n<2n) return n
  let a=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  for (;;) {
    const b=(a+n/a)>>1n
    if (b>=a) return a
    a=b
  }
}

// A dyadic strictly between two distinct algebraic numbers. Integer
// division of the rounded-down numerator is exact for floor, including
// irrational *negative* radical terms. Distinct reals have a dyadic
// separator, so doubling fractional precision has no fixed cutoff.
function between(a,b) {
  for (let scale=1n;;scale=scale===1n?2n:scale*scale) {
    const rad=a.u*a.u*a.r*scale*scale
    let root=isqrt(rad)
    if (a.u<0n) root=-root-BigInt(root*root<rad)
    const n=a.x*scale+root
    const m=n/a.w-BigInt(n%a.w<0n)+1n
    if (axis(point(m,0n,scale),b)<0) return [m,scale]
  }
}

function projection(points,supports,horizontal) {
  const projected=horizontal ? points.map(p=>point(p.y,0n,p.w,p.v,0n,p.r)) : points
  // Avoid all ends and all supporting-circle extrema, even ones outside
  // their edge. At such a cut there can be no ties or tangent hits.
  const barriers=[...projected]
  for (const s of supports) if (s.d) {
    const c=horizontal?s.cy:s.cx
    barriers.push(point(c,0n,s.d,1n,0n,s.rr),point(c,0n,s.d,-1n,0n,s.rr))
  }
  barriers.sort((a,b)=>axis(a,b))
  return {projected,barriers}
}

// Pick a regular cut through one edge of the target component. Any
// intermediate projection between the ends occurs on the edge, even
// across the circular seam. A one-vertex circle uses its entire diameter.
function section(edge,s,{projected,barriers}) {
  const a=projected[edge.from],b=projected[edge.to]
  const low=edge.from===edge.to ? point(s.cx,0n,s.d,-1n,0n,s.rr) : axis(a,b)<0?a:b
  let i=0,j=barriers.length
  while (i<j) {
    const mid=Math.floor((i+j)/2)
    if (axis(barriers[mid],low)<=0) i=mid+1
    else j=mid
  }
  ensure(i<barriers.length,'missing reference cut interval')
  return between(low,barriers[i])
}

// Travel from -infinity along x=m/n (or y=m/n for a vertical chord).
// At each transversal hit record the dart whose left side is entered.
// The sign of B for x cuts, A for y cuts, or minus the varying radial
// coordinate for a circle determines whether that dart is forward.
function crossings(points,edges,supports,horizontal,[m,n]) {
  const hits=[]
  for (let i=0;i<edges.length;i++) {
    const s=supports[i],e=edges[i],lo=points[e.from],hi=points[e.to]
    const add=(p,forward)=>{
      if (covers(s,{lo,hi},p)) hits.push({p,h:2*i+Number(!forward)})
    }
    if (s.d) {
      const diff=s.d*m-n*(horizontal?s.cy:s.cx)
      const rad=s.rr*n*n-diff*diff
      if (rad<0n) continue
      ensure(rad>0n,'reference cut touched a pole')
      for (const q of [-1n,1n]) {
        add(horizontal ? point(s.cx*n,s.d*m,s.d*n,q,0n,rad)
          : point(s.d*m,s.cy*n,s.d*n,0n,q,rad),q<0n)
      }
    } else {
      const divisor=horizontal?s.A:s.B
      if (!divisor) continue
      const k=divisor<0n?-1n:1n
      const fixed=m*divisor*k,other=(s.C*n-(horizontal?s.B:s.A)*m)*k,w=divisor*n*k
      add(horizontal?point(other,fixed,w):point(fixed,other,w),k>0n)
    }
  }
  hits.sort((a,b)=>axis(a.p,b.p,!horizontal))
  for (let i=1;i<hits.length;i++)
    ensure(axis(hits[i-1].p,hits[i].p,!horizontal)<0,'non-regular reference cut')
  return hits
}

// In a connected plane graph each face is represented by one successor
// orbit (including both sides of a bridge). In a disconnected graph each
// component contributes its local bounded faces as shells and exactly one
// exterior orbit as a hole of its immediate host, possibly infinity.
//
// A regular cut first encounters each component from its local exterior.
// Immediately before the target's first hit, any component whose current
// orbit differs from its exterior encloses the entire connected target.
// Such enclosing faces form a chain: disjoint connected drawings cannot
// enter and leave one another's open bounded faces without meeting a
// boundary. The most recent crossing among these enclosing components
// belongs to the innermost one, since an ancestor cannot occur inside
// the descendant face. Components already exited do not participate.
function host(hits,target,component,orbit) {
  const active=new Map()
  for (let i=0;i<hits.length;i++) {
    const {h}=hits[i],id=component[Math.floor(h/2)]
    const before=orbit[h^1],after=orbit[h]
    if (id===target) {
      let shell=null,last=-1
      for (const state of active.values()) if (state.current!==state.exterior && state.i>last) {
        last=state.i
        shell=state.current
      }
      return {shell,hole:before}
    }
    const prev=active.get(id)
    if (prev) ensure(prev.current===before,'inconsistent reference section')
    active.set(id,{exterior:prev?.exterior??before,current:after,i})
  }
  throw new Error('reference component missed')
}

export function referenceEmbedding(points,edges,supports) {
  ensure(edges.length===supports.length,'reference support count')
  const stars=points.map(()=>[]),next=[],walks=[],orbit=[]
  for (let i=0;i<edges.length;i++) {
    const {from,to}=edges[i]
    stars[from].push(ray(points[from],supports[i],2*i))
    stars[to].push(ray(points[to],supports[i],2*i+1))
  }
  for (const [i,star] of stars.entries()) {
    const compare=(a,b)=>angular(a,b,points[i].r)
    star.sort(compare)
    for (let j=0;j<star.length;j++) {
      if (j) ensure(compare(star[j-1],star[j])<0,'duplicate reference germ')
      next[star[j].h^1]=star.at(j-1).h
    }
  }
  for (let start=0;start<2*edges.length;start++) {
    if (orbit[start]!==undefined) continue
    const walk=[]
    let h=start
    do {
      ensure(orbit[h]===undefined,'reference orbit merged')
      walk.push(h)
      orbit[h]=walks.length
      h=next[h]
    } while (h!==start)
    walks.push(walk)
  }
  const component=[],seeds=[],visited=new Set()
  for (let i=0;i<edges.length;i++) {
    if (component[i]!==undefined) continue
    const id=seeds.length,stack=[i]
    seeds.push(i)
    component[i]=id
    while (stack.length) {
      const e=edges[stack.pop()]
      for (const p of [e.from,e.to]) {
        if (visited.has(p)) continue
        visited.add(p)
        for (const {h} of stars[p]) {
          const k=Math.floor(h/2)
          if (component[k]===undefined) {
            stack.push(k)
            component[k]=id
          }
        }
      }
    }
  }
  const projections=[],holes=new Map(),outside=new Set()
  for (const [id,i] of seeds.entries()) {
    const e=edges[i]
    const horizontal=e.from!==e.to && !axis(points[e.from],points[e.to])
    const map=projections[Number(horizontal)]??=projection(points,supports,horizontal)
    const cut=section(e,supports[i],map)
    const {hole,shell}=host(crossings(points,edges,supports,horizontal,cut),id,component,orbit)
    outside.add(hole)
    if (!holes.has(shell)) holes.set(shell,[])
    holes.get(shell).push(hole)
  }
  const faces=[{shell:null,holes:holes.get(null)??[]}]
  for (let shell=0;shell<walks.length;shell++) {
    if (!outside.has(shell)) faces.push({shell,holes:holes.get(shell)??[]})
    else ensure(!holes.has(shell),'reference exterior cannot host another component')
  }
  ensure(visited.size-edges.length+faces.length===1+seeds.length,'reference Euler mismatch')
  return {walks,faces}
}
