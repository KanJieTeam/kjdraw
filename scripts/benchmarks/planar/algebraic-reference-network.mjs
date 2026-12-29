// Exhaustive reference construction on normalized, valid SDK XY sources.
// No production builder, index, tangent evaluator or preexisting graph.
// Keep all full-support contacts until placement has been certified.
import {axis,binary,chord,circle,covers,ensure,intersections,latitude,lex,order,point} from './algebraic-audit-geometry.mjs'
import {placeTerminals,referencePhase} from './algebraic-reference-placement.mjs'
import {referenceEmbedding} from './algebraic-reference-embedding.mjs'

const wire=p=>Object.fromEntries(Object.entries(p).map(([k,v])=>[k,String(v)]))

function liftSources(sources) {
  let exponent=0
  function coordinate(x) {
    ensure(Number.isFinite(x) && Math.abs(x)<=1e9,'invalid reference ordinate')
    exponent=Math.min(exponent,binary(x)[1])
  }
  function xy(p) {
    ensure(Array.isArray(p) && p.length===3 && p[2]===0,'non-XY source')
    coordinate(p[0])
    coordinate(p[1])
  }
  for(const row of sources) {
    if('center' in row) {
      xy(row.center)
      coordinate(row.radius)
      ensure(row.radius>0 && typeof row.clockwise==='boolean','invalid circle')
    } else {
      xy(row.start)
      xy(row.end)
      ensure(Number.isFinite(row.bulge) && Math.abs(row.bulge)<=1e6,'invalid bulge')
    }
  }
  function lift(x) {
    const [n,e]=binary(x)
    return n<<BigInt(e-exponent)
  }
  const at=p=>point(lift(p[0]),lift(p[1]))
  const groups=new Map()
  function support(carrier) {
    if(!groups.has(carrier.key)) groups.set(carrier.key,
      {...carrier,parts:[],fixed:[],tips:new Map(),cuts:[]})
    return groups.get(carrier.key)
  }
  const bounds=[]
  for(const [source,row] of sources.entries()) {
    if(!('center' in row)) {
      const a=at(row.start),b=at(row.end),s=support(chord(a,b,row.bulge))
      const reverse=row.bulge?row.bulge<0:lex(a,b)>0
      s.parts.push({source,reverse,lo:reverse?b:a,hi:reverse?a:b})
      s.cuts.push(a,b)
      if(row.bulge) s.fixed.push(a,b)
      continue
    }
    const x=lift(row.center[0]),y=lift(row.center[1]),r=lift(row.radius)
    const s=support(circle(x,y,1n,r*r))
    const part={source,reverse:row.clockwise,native:true}
    s.parts.push(part)
    s.radius=r
    if(!('startAngle' in row || 'endAngle' in row)) {
      part.full=true
      continue
    }
    function tip(name) {
      const phase=referencePhase(row,name)
      if(!s.tips.has(phase)) s.tips.set(phase,{})
      return s.tips.get(phase)
    }
    const start=tip('start'),end=tip('end')
    ensure(start!==end,'zero angular sweep')
    Object.assign(part,{start,end})
    bounds.push(part)
  }
  return {exponent,groups:[...groups.values()],bounds}
}

function collect(groups,stats,minimum) {
  const roots=[]
  for(const [i,s] of groups.entries()) for(let j=0;j<i;j++) {
    const t=groups[j]
    for(const p of intersections(s,t)) {
      roots.push({s,t,p})
      if(s.tips.size) s.fixed.push(p)
      if(t.tips.size) t.fixed.push(p)
    }
  }
  stats.fullRoots=roots.length
  const contains=(s,p)=>s.parts.some(part=>part.full||covers(s,part,p))
  for(const s of groups) if(s.radius) {
    if(s.tips.size) placeTerminals(s,stats,minimum)
    for(const part of s.parts) if(part.start) {
      const {start:{p:a},end:{p:b},reverse}=part
      part.lo=reverse?b:a
      part.hi=reverse?a:b
      s.cuts.push(a,b)
    }
    // A coincident bulge on its own must not acquire a seam.
    for(const x of [s.cx-s.radius,s.cx+s.radius]) {
      const p=point(x,s.cy)
      if(s.parts.some(part=>part.native && (part.full||covers(s,part,p)))) s.cuts.push(p)
    }
  }
  for(const {s,t,p} of roots) if(contains(s,p)&&contains(t,p)) {
    s.cuts.push(p)
    t.cuts.push(p)
    stats.occupiedRoots++
  }
}

function partition(groups) {
  const points=[],ids=new Map()
  for(const p of groups.flatMap(s=>s.cuts).sort(lex)) {
    if(!points.length || lex(points.at(-1),p)) points.push(p)
    ids.set(p,points.length-1)
  }
  const edges=[],supports=[]
  for(const s of groups) {
    const cuts=[...new Set(s.cuts.map(p=>ids.get(p)))].sort((a,b)=>order(s,points[a],points[b]))
    const n=cuts.length,index=new Map(cuts.map((id,i)=>[id,i]))
    ensure(n>=2,'empty carrier')
    const slots=cuts.map(()=>[])
    for(const part of s.parts) {
      const {source,reverse,full}=part
      const left=full?0:index.get(ids.get(part.lo)),right=full?n:index.get(ids.get(part.hi))
      const length=right>left?right-left:right+n-left
      ensure(full || (length>0 && length<n && (s.d || right>left)),'invalid span')
      for(let k=0;k<length;k++) {
        const i=(left+k)%n,use={source,reverse}
        if(part.native) {
          const p=points[cuts[i]],y=latitude(s,p)
          // The right seam leaves CCW into the upper half, the left
          // seam into the lower. Half IDs follow source direction.
          const upper=y?y>0:axis(p,point(s.cx,s.cy))>0
          use.half=Number(upper!==reverse)
        }
        slots[i].push(use)
      }
    }
    for(const [i,uses] of slots.entries()) if(uses.length) {
      edges.push({from:cuts[i],to:cuts[(i+1)%n],uses})
      supports.push(s)
    }
  }
  return {points,ids,edges,supports}
}

export function referenceNetwork(sources,{minimum=96}={}) {
  const {exponent,groups,bounds}=liftSources(sources)
  const stats={fullRoots:0,occupiedRoots:0,exact:0,moving:0,upper:0,retries:0,decisions:0,maxBits:0}
  collect(groups,stats,minimum)
  const {points,ids,edges,supports}=partition(groups)
  const angleBounds=bounds.map(({source,start:a,end:b})=>{
    const bits=a.bits && b.bits?Math.min(a.bits,b.bits):a.bits??b.bits??96
    return {source,start:ids.get(a.p),end:ids.get(b.p),startExact:a.exact,endExact:b.exact,bits,
      ...(a.bits && b.bits && a.bits!==b.bits?{startBits:a.bits,endBits:b.bits}:{})}
  })
  // Paired darts use signed JS bitwise indices. Do not wrap silently.
  ensure(edges.length<=2**30 && points.length<2**31,'reference index capacity')
  const {walks,faces}=referenceEmbedding(points,edges,supports)
  const network={schema:'kjdraw.algebraic-network.v1',sources:structuredClone(sources),
    exponent,...(bounds.length?{angleBounds}:{}),points:points.map(wire),edges,walks,faces}
  return {network,stats}
}
