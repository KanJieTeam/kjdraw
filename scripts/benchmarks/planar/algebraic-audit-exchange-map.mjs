// Inputs are two independently certified networks on the same exact
// supports, in handle order. Only the ARC trim parameters may differ.
import {binary,ensure,lex,point} from './algebraic-audit-geometry.mjs'

function pairMap(a,b) {
  ensure(a.length===b.length,'DXF subdivision size changed')
  const image=new Array(a.length).fill(-1),used=new Set()
  function pair(i,j) {
    if (image[i]===j) return
    ensure(image[i]===-1 && !used.has(j),'DXF incidence changed')
    image[i]=j
    used.add(j)
  }
  function finish() {
    ensure(used.size===b.length,'DXF incomplete correspondence')
    return image
  }
  return {pair,finish}
}

function routeMap(rows,g,h,a,b) {
  // Every edge has a use. The j-th step of any given source fixes the
  // map on both orientations. A second use must induce exactly that map.
  const edges=pairMap(g.edges,h.edges),vertices=pairMap(g.points,h.points)
  const image=[]
  for (const {source,path} of a.correspondence.routes) {
    const next=b.correspondence.routes[source]
    ensure(next?.source===source && path.length===next.path.length,'DXF source cuts changed')
    const reverse=rows[source].raw.clockwise
    for (const [k,p] of path.entries()) {
      const q=reverse?next.path.at(-1-k)^1:next.path[k],i=p>>1,j=q>>1
      edges.pair(i,j)
      const f=g.edges[i],t=h.edges[j],flip=(p^q)&1
      vertices.pair(f.from,flip?t.to:t.from)
      vertices.pair(f.to,flip?t.from:t.to)
      image[p]=q
      image[p^1]=q^1
    }
  }
  edges.finish()
  return {vertices:vertices.finish(),halfEdges:image}
}

function faceMap(g,h,image) {
  const walks=pairMap(g.walks,h.walks),faces=pairMap(g.faces,h.faces)
  const where=[]
  h.walks.forEach((walk,j)=>walk.forEach((p,k)=>where[p]=[j,k]))
  for (const [i,walk] of g.walks.entries()) {
    const [j,start]=where[image[walk[0]]],target=h.walks[j]
    ensure(walk.length===target.length &&
      walk.every((p,k)=>image[p]===target[(start+k)%walk.length]),'DXF rotation changed')
    walks.pair(i,j)
  }
  const cycles=walks.finish(),owners=new Map()
  h.faces.forEach(({shell},j)=>owners.set(shell,j))
  for (const [i,{shell,holes}] of g.faces.entries()) {
    const j=owners.get(shell===null?null:cycles[shell])
    ensure(j!==undefined,'DXF shell changed')
    faces.pair(i,j)
    const target=new Set(h.faces[j].holes)
    ensure(holes.length===target.size && holes.every(w=>target.has(cycles[w])),'DXF nesting changed')
  }
  return {walks:cycles,faces:faces.finish()}
}

function coordinate(g,i,base) {
  const p=g.points[i],lift=n=>BigInt(n)<<BigInt(g.exponent-base)
  return point(lift(p.x),lift(p.y),BigInt(p.w),lift(p.u),lift(p.v),BigInt(p.r))
}
const abs=x=>x<0n?-x:x
function fraction(n,d) {
  let a=abs(n),b=d
  while (b) [a,b]=[b,a%b]
  return [String(n/a),String(d/a)]
}
const half=(n,d)=>!n?0:2n*n<d?1:2n*n===d?2:3

function motion(rows,g,h,a,b,vertices) {
  const base=Math.min(g.exponent,h.exponent)
  const moved=new Map(),tips=[]
  let upper=0n,den=1n
  for (const [k,tip] of a.angles.entries()) {
    const {id,source,endpoint}=tip,{raw,handle}=rows[source]
    const next=b.angles[raw.clockwise?k^1:k]
    ensure(next.source===source && (next.endpoint!==endpoint)===raw.clockwise && vertices[id]===next.id,
      'DXF tip correspondence')
    const [n,d]=tip.evidence.turn.map(BigInt),[p,q]=next.evidence.turn.map(BigInt)
    ensure(half(n,d)===half(p,q),'DXF tip crossed a seam')
    const delta=p*d-n*q,divisor=d*q
    if (!delta) continue
    const support=[...raw.center,raw.radius].join('/')
    ensure(!moved.has(id) || moved.get(id)===support,'DXF displaced support contact')
    moved.set(id,support)
    // The matched arc atoms run within the same horizontal half. At
    // equal sweep fractions the signed turn differences interpolate
    // linearly. Chord <= arc length < 7 R |delta turn| for a nonzero
    // angle. The bound covers both directed distances on the true
    // curves, with no binary64 conversion of the error.
    const [m,e]=binary(raw.radius)
    const u=(7n*m*abs(delta))<<BigInt(Math.max(0,e))
    const v=divisor<<BigInt(Math.max(0,-e))
    if (u*den>upper*v) { upper=u; den=v }
    tips.push({handle,endpoint,id,deltaTurns:fraction(delta,divisor)})
  }
  for (const {from,to,uses} of g.edges) for (const id of [from,to]) {
    if (!moved.has(id)) continue
    for (const {source} of uses) {
      const {type,raw}=rows[source]
      ensure(type!=='LINE' && [...raw.center,raw.radius].join('/')===moved.get(id),
        'DXF displaced support contact')
    }
  }
  // Even if counts, uses and walks agree, an intersection could have
  // switched to the other root. Every non-tip must stay fixed exactly.
  // An unchanged non-exact phase can have a different proxy precision.
  const angular=new Set(a.angles.map(t=>t.id))
  for (const [i,j] of vertices.entries()) if (!angular.has(i))
    ensure(!lex(coordinate(g,i,base),coordinate(h,j,base)),'DXF fixed cut changed')
  return {tips,upper:fraction(upper,den)}
}

export function matchSubdivision(rows,g,h,a,b) {
  const route=routeMap(rows,g,h,a,b)
  const faces=faceMap(g,h,route.halfEdges)
  return {...route,...faces,...motion(rows,g,h,a,b,route.vertices)}
}
