// Verify an arbitrary family of transverse witness lines, after the edge
// geometry, walks and their one-to-one ownership have been checked. No
// slab construction, support intersection solver, point-on-arc predicate,
// fan sorting or traversal from the section generator is used here.
import {axis,binary,ensure,point,sign,surd} from './algebraic-audit-geometry.mjs'

function supports(raw,base) {
  function lift(value) {
    const [n,k]=binary(value)
    ensure(!n || k>=base,'inexact section grid')
    return n<<BigInt(k-base)
  }
  return raw.map(row=>{
    if (!Array.isArray(row)) {
      const [x,y]=row.center
      return {x:lift(x),y:lift(y),d:1n,r2:lift(row.radius)**2n,turn:row.clockwise?-1:1}
    }
    const [x,y,a,b]=[row[0],row[1],row[3],row[4]].map(lift)
    const dx=a-x,dy=b-y
    if (!row[2]) return {x,y,dx,dy}
    // Signed normal offset / chord = (1/k-k)/4. Radius / chord
    // = (1/|k|+|k|)/4. Keep one positive scale for both quantities.
    const [m,k]=binary(Math.abs(row[2]))
    const h=m<<BigInt(Math.max(0,k)),w=1n<<BigInt(Math.max(0,-k))
    const turn=Math.sign(row[2]),d=4n*h*w,z=BigInt(turn)*(w*w-h*h)
    return {x:d*(x+a)/2n-z*dy,y:d*(y+b)/2n+z*dx,d,turn,
      r2:(dx*dx+dy*dy)*(w*w+h*h)**2n}
  })
}

function partition(graph) {
  const parent=graph.points.map((_,i)=>i)
  function root(i) {
    while (parent[i]!==i) {
      parent[i]=parent[parent[i]]
      i=parent[i]
    }
    return i
  }
  for (const {from,to} of graph.edges) parent[root(from)]=root(to)
  const groups=new Map()
  const labels=parent.map((_,i)=>{
    const j=root(i)
    if (!groups.has(j)) groups.set(j,groups.size)
    return groups.get(j)
  })
  return {labels,count:groups.size}
}

// Coordinates (u,v) are (x,y) on a vertical section and (y,x) on
// a horizontal one. If endpoints lie on the same side, the arc has
// either zero or two hits. Rotate both by pi if needed so they are
// to the right of the section. Two hits iff the CCW interval crosses
// the negative u axis at the leftmost point. Use angles in (-pi,pi].
function crossesTwice(a,b,s,y,side,orientation) {
  const lower=p=>side*surd(s.d*(y?p.x:p.y)-(y?s.x:s.y)*p.w,s.d*(y?p.u:p.v),p.r)<0
  const l=lower(a),r=lower(b)
  const order=l!==r ? (l?-1:1) : (l?1:-1)*side*axis(a,b,y)
  ensure(order,'coincident arc endpoints')
  return order*orientation>0
}

function events({axis:coordinate,numerator,denominator},edges,nodes,curves) {
  ensure(coordinate==='x' || coordinate==='y','invalid section axis')
  const integer=s=>typeof s==='string' && s.length<=20000 && /^-?\d+$/.test(s)
  ensure(integer(numerator) && integer(denominator),'invalid section fraction')
  const n=BigInt(numerator),w=BigInt(denominator),y=coordinate==='y'
  ensure(w>0n,'invalid section denominator')
  const sides=nodes.map(p=>axis(p,point(n,n,w),y))
  ensure(!sides.includes(0),'section through vertex')
  const hits=new Map()
  for (const [i,{from,to,uses}] of edges.entries()) {
    const {source,reverse}=uses[0],s=curves[source]
    const u=y?s.y:s.x,v=y?s.x:s.y
    const left=sides[from],right=sides[to]
    if (!s.d) {
      if (left===right) continue
      // Linear interpolation on the original rational source.
      const du=y?s.dy:s.dx,dv=y?s.dx:s.dy
      const den=w*du,num=v*den+(n-u*w)*dv
      ensure(den,'parallel line hit')
      const h=2*i+Number((right>0)!==y)
      hits.set(h,den>0n?point(num,0n,den):point(-num,0n,-den))
      continue
    }
    const gap=s.r2*w*w-(n*s.d-w*u)**2n
    ensure(gap,'section through circular extremum')
    if (gap<0n) continue
    const turn=reverse?-s.turn:s.turn,orientation=y?-turn:turn
    function hit(branch) {
      // An upper (+v) hit on a CCW circle has its left face on
      // the incoming side of the section. The lower hit is opposite.
      const h=2*i+Number(branch!==turn)
      hits.set(h,point(v*w,0n,w*s.d,BigInt(branch),0n,gap))
    }
    if (left!==right) hit(left*orientation)
    else if (crossesTwice(nodes[from],nodes[to],s,y,left,orientation)) {
      hit(-1)
      hit(1)
    }
  }
  return hits
}

export function verifySections(raw,graph,{gridExponent:base,sections}) {
  const {edges,walks,faces}=graph
  const {exterior,witnesses}=sections
  const {labels,count}=partition(graph)
  ensure(Number.isInteger(base) && Math.abs(base)<=4096 && graph.exponent>=base,'section grid')
  ensure(Array.isArray(exterior) && exterior.length===count && Array.isArray(witnesses) &&
    witnesses.length<=count && witnesses.length*edges.length<=4_000_000,'section proof size')
  const curves=supports(raw,base)
  const lift=x=>BigInt(x)<<BigInt(graph.exponent-base)
  const nodes=graph.points.map(p=>point(lift(p.x),lift(p.y),BigInt(p.w),lift(p.u),lift(p.v),BigInt(p.r)))
  const owner=[],walk=[],holes=new Set()
  walks.forEach((cycle,i)=>{ for (const h of cycle) walk[h]=i })
  for (const [i,face] of faces.entries()) {
    if (i) owner[face.shell]=i
    for (const hole of face.holes) { holes.add(hole); owner[hole]=i }
  }
  const covered=new Set()
  for (const witness of witnesses) {
    const hits=events(witness,edges,nodes,curves),{before}=witness
    ensure(Array.isArray(before) && before.length && before.length===hits.size,'section event count')
    const seen=new Set()
    let face=0,previous
    // Traverse backwards from +infinity. In particular, the LAST hit
    // of each component must exit through its claimed exterior walk.
    for (let i=before.length-1;i>=0;i--) {
      const h=before[i],position=hits.get(h)
      ensure(position && hits.delete(h),'wrong section event or direction')
      ensure(!previous || axis(position,previous)<0,'section events out of order')
      previous=position
      const component=labels[edges[h>>1].from],far=walk[h^1]
      if (!seen.has(component)) {
        ensure(exterior[component]===far && holes.has(far),'wrong exterior walk')
        seen.add(component)
        covered.add(component)
      }
      ensure(owner[far]===face,'section face ownership')
      face=owner[walk[h]]
    }
    ensure(face===0,'section never returned to infinity')
  }
  ensure(covered.size===count && holes.size===count,'incomplete component witnesses')
}
