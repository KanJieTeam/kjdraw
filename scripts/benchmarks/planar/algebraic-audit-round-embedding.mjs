// Check the embedding induced by binary64 vertices and signed bulges.
// The original walks and face owners must still work without any edits.
// All sources using a given atom share the same new geometry.
import {axis,binary,chord,covers,ensure,intersections,lex,point} from './algebraic-audit-geometry.mjs'
import {auditTopology} from './algebraic-audit-topology.mjs'
import {auditFaces} from './algebraic-audit-faces.mjs'
import {verifyRotation} from './algebraic-audit-rotation-proof.mjs'
import {verifySections} from './algebraic-audit-section-proof.mjs'

// Include exactly the cardinal extrema on each directed span. A full
// support box would be especially loose for a nearly straight arc.
function box(ref) {
  const {lo,hi,s}=ref
  let xmin=lo,xmax=hi,ymin=lo,ymax=hi
  if (axis(lo,hi)>0) [xmin,xmax]=[hi,lo]
  if (axis(lo,hi,true)>0) [ymin,ymax]=[hi,lo]
  if (s.d) {
    const at=(x,y)=>point(s.cx,s.cy,s.d,x,y,s.rr)
    const left=at(-1n,0n),right=at(1n,0n),bottom=at(0n,-1n),top=at(0n,1n)
    if (covers(s,ref,left)) xmin=left
    if (covers(s,ref,right)) xmax=right
    if (covers(s,ref,bottom)) ymin=bottom
    if (covers(s,ref,top)) ymax=top
  }
  return {ref,xmin,xmax,ymin,ymax}
}

function checkPair(a,b,base) {
  function refuse(reason,p) {
    const witness={edges:[a.index,b.index]}
    if (p) {
      witness.point={x:String(p.x),y:String(p.y),u:String(p.u),v:String(p.v),
        w:String(p.w),r:String(p.r),exponent:base}
      witness.atoms=[a.atom,b.atom]
    }
    throw Object.assign(new Error(reason),{witness})
  }
  const end=(span,p)=>!lex(span.lo,p) || !lex(span.hi,p)
  if (a.s.key===b.s.key) {
    // For different end sets an overlap contains an endpoint in the
    // relative interior of the other span. Complementary arcs are legal.
    const inside=(span,p)=>!end(span,p) && covers(span.s,span,p)
    if (!lex(a.lo,b.lo) && !lex(a.hi,b.hi) ||
      inside(a,b.lo) || inside(a,b.hi) || inside(b,a.lo) || inside(b,a.hi))
      refuse('rounded edge overlap')
    return
  }
  // The unique intersection of two different lines is already known
  // when they share an endpoint. A circle can have a second root.
  if (!a.s.d && !b.s.d && (end(a,b.lo) || end(a,b.hi))) return
  for (const p of intersections(a.s,b.s)) {
    if (covers(a.s,a,p) && covers(b.s,b,p) && (!end(a,p) || !end(b,p)))
      refuse('rounded non-vertex contact',p)
  }
}

function scan(refs,base) {
  const sorted=refs.map(box).sort((a,b)=>axis(a.xmin,b.xmin))
  const active=[]
  let candidates=0,visited=0
  for (const current of sorted) {
    let n=0
    for (const prev of active) {
      ensure(++visited<=32_000_000,'inconclusive: rounded box sweep budget')
      if (axis(prev.xmax,current.xmin)<0) continue
      active[n++]=prev
      if (axis(prev.ymax,current.ymin,true)<0 || axis(current.ymax,prev.ymin,true)<0) continue
      ensure(++candidates<=4_000_000,'inconclusive: rounded pair budget')
      checkPair(prev.ref,current.ref,base)
    }
    active.length=n
    active.push(current)
  }
  return candidates
}

export function auditRoundedEmbedding(graph,{points,bulges}) {
  ensure(Array.isArray(points) && points.length===graph.points.length &&
    Array.isArray(bulges) && bulges.length===graph.edges.length,'rounded geometry shape')
  let base=0
  const keys=new Map()
  for (const [id,pair] of points.entries()) {
    ensure(Array.isArray(pair) && pair.length===2,'rounded coordinate pair')
    for (const value of pair) base=Math.min(base,binary(value)[1])
    const key=pair.join('/')
    if (keys.has(key)) throw Object.assign(new Error('rounded vertex collision'),
      {witness:{vertices:[keys.get(key),id],point:pair}})
    keys.set(key,id)
  }
  const lift=value=>{
    const [m,e]=binary(value)
    return m<<BigInt(e-base)
  }
  const nodes=points.map(([x,y])=>point(lift(x),lift(y)))
  const refs=[],curves=[],raw=[]
  for (const [i,{from,to}] of graph.edges.entries()) {
    const a=nodes[from],b=nodes[to],k=bulges[i]
    ensure(a && b && from!==to && Number.isFinite(k),'invalid rounded atom')
    const s=chord(a,b,k),dir=k?Math.sign(k):-lex(a,b)
    const atom=[...points[from],k,...points[to]]
    refs.push({index:i,atom,s,dir,lo:dir>0?a:b,hi:dir>0?b:a})
    curves.push(s.d?{cx:s.cx,cy:s.cy,d:s.d,turn:dir}:{dx:b.x-a.x,dy:b.y-a.y})
    raw.push(atom)
  }
  const candidates=scan(refs,base)
  const topology=auditTopology(graph,nodes,curves)
  const sections=auditFaces(graph,nodes,refs,refs.map(ref=>ref.s))
  // Reuse only the original connectivity. Each rounded edge is now a
  // single directed chord or bulge, independent of its previous support.
  const shadow={exponent:base,walks:graph.walks,faces:graph.faces,
    points:nodes.map(p=>({x:String(p.x),y:String(p.y),u:'0',v:'0',r:'0',w:'1'})),
    edges:graph.edges.map(({from,to},source)=>({from,to,uses:[{source,reverse:false}]}))}
  verifyRotation(raw,shadow,{gridExponent:base})
  verifySections(raw,shadow,{gridExponent:base,sections})
  return {gridExponent:base,topology,sections,candidates}
}
