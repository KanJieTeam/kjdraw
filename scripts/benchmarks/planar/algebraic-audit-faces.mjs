// Once the embedding and all left-turn cycles have been verified, each
// connected component has exactly one local exterior walk. Every other
// walk is a shell. One transverse section hitting each component suffices:
// its first hit identifies that walk and the face that contains it.
// This includes detached trees, vertical segments and nested components.
import {axis,covers,ensure,intersections,point,sign,surd} from './algebraic-audit-geometry.mjs'

function sqrtFloor(n) {
  if (!n) return 0n
  let a=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  for (;;) {
    const b=(a+n/a)>>1n
    if (b>=a) return a
    a=b
  }
}

// Approximate from below and then verify the strict inequalities using
// exact signs. A failed isolation is inconclusive, never a valid section.
function between(a,b,y) {
  const k=y?'y':'x',t=y?'v':'u'
  for (let bits=0n;bits<=32768n;bits=bits?2n*bits:16n) {
    const w=1n<<bits, coeff=w*a[t]
    const n=coeff*coeff*a.r, r=sqrtFloor(n)
    const lower=w*a[k]+(coeff<0n?-(r+BigInt(r*r!==n)):r)
    // BigInt division truncates toward zero, so correct negative
    // nonintegral values before taking the next lattice point.
    const value=lower/a.w+1n-BigInt(lower%a.w<0n)
    const p=point(value,value,w)
    if (axis(a,p,y)<0 && axis(p,b,y)<0) return {value,w}
  }
  // Two proxies can be closer than the finest dyadic grid. For
  // rational bounds, their mediant is a strict convex combination
  // with positive weights given by the two point denominators.
  function numerator(p) {
    if (!p[t] || !p.r) return p[k]
    const r=sqrtFloor(p.r)
    if (r*r===p.r) return p[k]+p[t]*r
  }
  const l=numerator(a),h=numerator(b)
  if (l!==undefined && h!==undefined) {
    const value=l+h,w=a.w+b.w,p=point(value,value,w)
    ensure(axis(a,p,y)<0 && axis(p,b,y)<0,'invalid rational separator')
    return {value,w}
  }
  throw new Error('inconclusive: face section isolation budget')
}

function components(g) {
  const adj=g.points.map(()=>[])
  for (const {from,to} of g.edges) {
    adj[from].push(to)
    adj[to].push(from)
  }
  const label=adj.map(()=>-1),seeds=[]
  for (const [v,list] of adj.entries()) {
    if (label[v]>=0) continue
    ensure(list.length,'isolated component')
    const id=seeds.length,stack=[v]
    seeds.push([v,list[0]])
    label[v]=id
    while (stack.length) {
      for (const u of adj[stack.pop()]) if (label[u]<0) {
        label[u]=id
        stack.push(u)
      }
    }
  }
  return {label,seeds}
}

function witnesses(points,supports,seeds,y) {
  const todo=seeds.filter(([a,b])=>(axis(points[a],points[b])===0)===y)
  if (!todo.length) return []
  const cuts=points.slice()
  for (const {cx,cy,d,rr} of supports) if (d) {
    for (const z of [-1n,1n]) cuts.push(point(cx,cy,d,z,z,rr))
  }
  cuts.sort((p,q)=>axis(p,q,y))
  const rank=new Map(),levels=[]
  for (const p of cuts) {
    if (!levels.length || axis(levels.at(-1),p,y)) levels.push(p)
    rank.set(p,levels.length-1)
  }
  // An edge connects its two endpoints continuously. All intervening
  // slabs hit the component. Greedily share witnesses across components.
  const intervals=todo.map(pair=>pair.map(i=>rank.get(points[i])).sort((a,b)=>a-b))
  intervals.sort((a,b)=>a[1]-b[1])
  const sections=[]
  let last=-1
  for (const [lo,hi] of intervals) if (lo>=last) {
    ensure(hi>lo,'empty section interval')
    sections.push({y,...between(levels[hi-1],levels[hi],y)})
    last=hi
  }
  return sections
}

export function auditFaces(g,points,refs,supports) {
  const {label,seeds}=components(g)
  const sections=[...witnesses(points,supports,seeds,false),...witnesses(points,supports,seeds,true)]
  ensure(sections.length*refs.length<=4_000_000,'inconclusive: face section work budget')
  const walk=[],owner=[],holes=new Set(),outside=new Map()
  g.walks.forEach((cycle,i)=>{ for (const h of cycle) walk[h]=i })
  for (const [f,{shell,holes:list}] of g.faces.entries()) {
    if (f) owner[shell]=f
    for (const id of list) {
      holes.add(id)
      owner[id]=f
    }
  }
  const evidence=[]
  for (const {y,value,w} of sections) {
    const section={A:y?0n:w,B:y?w:0n,C:value}
    const hits=[],cache=new Map()
    for (const [i,ref] of refs.entries()) {
      const {s,dir}=ref
      if (!cache.has(s)) cache.set(s,intersections(s,section))
      for (const p of cache.get(s)) {
        if (!covers(s,ref,p)) continue
        // Sign of the determinant of the directed tangent and the
        // direction of travel along the section (+y or +x).
        const sense=dir*(s.d?
          -surd(s.d*(y?p.x:p.y)-(y?s.cx:s.cy)*p.w,s.d*(y?p.u:p.v),p.r):
          sign(y?s.A:s.B))
        ensure(sense,'section tangency')
        hits.push({p,h:2*i+Number(sense>0),component:label[g.edges[i].from]})
      }
    }
    hits.sort((a,b)=>axis(a.p,b.p,!y))
    const seen=new Set()
    let face=0
    for (const [i,{p,h,component}] of hits.entries()) {
      if (i) ensure(axis(hits[i-1].p,p,!y)<0,'tied section events')
      if (!seen.has(component)) {
        ensure(!outside.has(component) || outside.get(component)===walk[h],'exterior inconsistency')
        outside.set(component,walk[h])
        seen.add(component)
      }
      ensure(owner[walk[h]]===face,'incorrect face ownership')
      face=owner[walk[h^1]]
    }
    ensure(face===0,'section ends in a bounded face')
    evidence.push({axis:y?'y':'x',numerator:String(value),denominator:String(w),before:hits.map(t=>t.h)})
  }
  ensure(holes.size===seeds.length && outside.size===seeds.length &&
    [...outside.values()].every(id=>holes.has(id)),'exterior walk misclassified')
  return {exterior:seeds.map((_,i)=>outside.get(i)),witnesses:evidence}
}
