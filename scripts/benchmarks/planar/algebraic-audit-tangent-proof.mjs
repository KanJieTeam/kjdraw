// Replay after incidence and rounding have been certified. Reconstruct the
// original supports from their sources and the new ones from individual atoms.
import {binary,chord,circle,ensure,lex,point,surd} from './algebraic-audit-geometry.mjs'

function units(value,base) {
  const [m,e]=binary(value)
  ensure(!m || e>=base,'inexact tangent proof grid')
  return m<<BigInt(e-base)
}

function segment(a,b,k) {
  ensure(Number.isFinite(k),'invalid tangent bulge')
  // The primitive line direction (B,-A) is lexicographically increasing.
  return {s:chord(a,b,k),dir:k?Math.sign(k):-lex(a,b)}
}

function original(row,base) {
  const lift=x=>units(x,base)
  if (Array.isArray(row)) {
    const [x,y,k,u,v]=row
    return segment(point(lift(x),lift(y)),point(lift(u),lift(v)),k)
  }
  const [x,y]=row.center
  return {s:circle(lift(x),lift(y),1n,lift(row.radius)**2n),dir:row.clockwise?-1:1}
}

// Up to reversal a tangent T is determined by sign(Tx Ty) and Tx² / |T|².
// The latter distinguishes the two axes too. Its denominator is rational
// even at a radical cut: rotating the radius preserves its squared length.
function tangent(p,s,dir,h,rounded) {
  let x,y,u=0n,v=0n,d
  if (s.d) {
    x=s.cy*p.w-s.d*p.y
    u=-s.d*p.v
    y=s.d*p.x-s.cx*p.w
    v=s.d*p.u
    d=s.rr*p.w*p.w
  } else {
    x=s.B
    y=-s.A
    d=x*x+y*y
  }
  const r=p.r,sx=surd(x,u,r),sy=surd(y,v,r)
  ensure(d>0n && (sx || sy),'zero tangent')
  if (rounded) {
    ensure(!r && !u && !v,'expected rational projection')
    rounded[h]={x:BigInt(dir)*x,y:BigInt(dir)*y}
  }
  return {h,side:sx*sy,sense:dir*(sx||sy),a:x*x+u*u*r,b:2n*x*u,d,r}
}

// Every entry in a fan uses the same vertex and hence the same radicand.
function compare(p,q) {
  return p.side-q.side || surd(p.a*q.d-q.a*p.d,p.b*q.d-q.b*p.d,p.r)
}

function check(edges,nodes,carrier,labels,phase,rounded) {
  const fans=nodes.map(()=>[])
  for (const [i,edge] of edges.entries()) {
    const {from,to}=edge,{s,dir}=carrier(edge,i)
    fans[from].push(tangent(nodes[from],s,dir,2*i,rounded))
    fans[to].push(tangent(nodes[to],s,-dir,2*i+1,rounded))
  }
  for (const fan of fans) {
    // Sorting by geometry first exposes both split and merged classes.
    // Within each run the least half-edge is the positive representative.
    fan.sort((p,q)=>compare(p,q)||p.h-q.h)
    let first
    for (const t of fan) {
      if (!first || compare(first,t)) first=t
      const expected=(first.h+1)*first.sense*t.sense
      ensure(labels[t.h]===expected,'tangent label mismatch '+phase+' at half-edge '+t.h)
    }
  }
}

const sized=(a,n)=>Array.isArray(a) && a.length===n

export function verifyTangentLabels(raw,graph,network,projection,labels) {
  const {edges}=graph
  ensure(sized(labels?.before,2*edges.length) && sized(labels?.after,2*edges.length) &&
    Object.keys(labels).length===2,'invalid tangent labels')
  verifyOriginalLabels(raw,graph,network,labels.before)
  return verifyProjectedLabels(graph,projection,labels.after)
}

export function verifyOriginalLabels(raw,graph,network,before) {
  const {edges,points,exponent}=graph,base=network.gridExponent
  ensure(sized(before,2*edges.length),'invalid original labels')
  const shift=BigInt(exponent-base),lift=x=>BigInt(x)<<shift
  ensure(shift>=0n && shift<=8192n,'invalid tangent proof grid')
  const nodes=points.map(({x,y,w,u,v,r})=>
    point(lift(x),lift(y),BigInt(w),lift(u),lift(v),BigInt(r)))
  // auditNetwork has checked coincidence and direction of all uses. Build
  // only referenced supports so ignored zero-length lines need no chord.
  const sources=[]
  check(edges,nodes,({uses:[{source,reverse}]})=>{
    const {s,dir}=sources[source]??=original(raw[source],base)
    return {s,dir:reverse?-dir:dir}
  },before,'before')
}

export function verifyProjectedLabels({edges,points},projection,after) {
  ensure(sized(projection.points,points.length) && sized(projection.bulges,edges.length) &&
    sized(after,2*edges.length),'invalid tangent projection')
  let grid=0
  for (const pair of projection.points) {
    ensure(sized(pair,2),'invalid tangent coordinate pair')
    for (const value of pair) grid=Math.min(grid,binary(value)[1])
  }
  const rounded=projection.points.map(([x,y])=>point(units(x,grid),units(y,grid)))
  const directions=[]
  check(edges,rounded,({from,to},i)=>segment(rounded[from],rounded[to],projection.bulges[i]),
    after,'after',directions)
  return directions
}
