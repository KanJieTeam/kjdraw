// Local obstruction for *all* sign-preserving adjacent bulge choices
// on a pair at fixed rounded vertices. Each combination can have a
// different root. Replay uses substitution only, not a root finder.
import {binary,chord,covers,ensure,intersections,lex,point} from './algebraic-audit-geometry.mjs'
import {classifyContact} from './algebraic-audit-round-contact.mjs'

export function neighbor(x,dir) {
  if (x===0) return dir*Number.MIN_VALUE
  const view=new DataView(new ArrayBuffer(8))
  view.setFloat64(0,x)
  view.setBigUint64(0,view.getBigUint64(0)+BigInt(dir*Math.sign(x)))
  return view.getFloat64(0) || 0
}

export function choices(k) {
  if (!k) return [0]
  return [k,neighbor(k,-1),neighbor(k,1)].filter(x=>x && Number.isFinite(x))
}

function atom(graph,base,i,k) {
  const {from,to}=graph.edges[i]
  return [...base.points[from],k,...base.points[to]]
}

// A common endpoint is legal. An interior hit by either atom is not.
// Coincident supports here make no claim (a different witness is needed).
function contact(a,b) {
  let exponent=0
  for (const row of [a,b]) for (const i of [0,1,3,4])
    exponent=Math.min(exponent,binary(row[i])[1])
  const unit=x=>{
    const [m,e]=binary(x)
    return m<<BigInt(e-exponent)
  }
  function span([x,y,k,u,v]) {
    const p=point(unit(x),unit(y)),q=point(unit(u),unit(v))
    const s=chord(p,q,k)
    return {s,...((k? k>0:lex(p,q)<0)?{lo:p,hi:q}:{lo:q,hi:p})}
  }
  const A=span(a),B=span(b)
  if (A.s.key===B.s.key) return null
  for (const p of intersections(A.s,B.s)) {
    if (!covers(A.s,A,p) || !covers(B.s,B,p)) continue
    if ((!lex(p,A.lo) || !lex(p,A.hi)) && (!lex(p,B.lo) || !lex(p,B.hi))) continue
    const {x,y,u,v,r,w}=p
    return {x:String(x),y:String(y),u:String(u),v:String(v),r:String(r),w:String(w),exponent}
  }
  return null
}

// The pair indices come from a verified nearest-projection contact,
// hence both base bulges are representable and every arc is nonzero.
export function contactGrid(graph,base,[i,j]) {
  const rows=[]
  for (const k of choices(base.bulges[i])) for (const l of choices(base.bulges[j])) {
    const root=contact(atom(graph,base,i,k),atom(graph,base,j,l))
    if (!root) return null
    rows.push({bulges:[k,l],point:root})
  }
  return rows
}

function magnitude(k) {
  const n=new Float64Array([Math.abs(k)])
  return new BigUint64Array(n.buffer)[0]
}

export function adjacentBulge(k,value) {
  ensure(Number.isFinite(value) && Math.sign(k)===Math.sign(value),'changed arc sign or type')
  const difference=magnitude(k)-magnitude(value)
  ensure(difference>=-1n && difference<=1n,'non-adjacent bulge')
}

export function verifyContactGrid(graph,base,[i,j],rows) {
  const a=base.bulges[i],b=base.bulges[j]
  const count=k=>!k?1:Math.abs(k)===Number.MIN_VALUE || Math.abs(k)===Number.MAX_VALUE?2:3
  ensure(Array.isArray(rows) && rows.length===count(a)*count(b),'incomplete contact grid')
  const seen=new Set()
  for (const row of rows) {
    ensure(Object.keys(row).length===2 && Array.isArray(row.bulges) &&
      row.bulges.length===2,'invalid contact grid row')
    const [k,l]=row.bulges
    adjacentBulge(a,k)
    adjacentBulge(b,l)
    const key=magnitude(k)+'/'+magnitude(l)
    ensure(!seen.has(key),'duplicate contact grid row')
    seen.add(key)
    classifyContact(atom(graph,base,i,k),atom(graph,base,j,l),row.point)
  }
  return true
}
