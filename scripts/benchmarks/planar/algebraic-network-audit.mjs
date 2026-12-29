import { auditRadians } from './algebraic-audit-degrees.mjs'
// Supplemental verifier for JSON kjdraw.algebraic-network.v1.
// Reconstruct all expected cuts and directed uses before reading edges.
// Production code and the frozen verifier are not dependencies.
import {axis,binary,chord,circle,covers,ensure,intersections,latitude,lex,
  onCircle,order,point,sign} from './algebraic-audit-geometry.mjs'
import {certifyAngle,checkAngleGrid} from './algebraic-audit-angle.mjs'
import {auditTopology} from './algebraic-audit-topology.mjs'
import {auditFaces} from './algebraic-audit-faces.mjs'

const precision=n=>[96,192,384,768,1536,3072,6144,12288,24576].includes(n)
const array=(a,n)=>Array.isArray(a) && a.length<=n
const validId=(i,a)=>Number.isSafeInteger(i) && i>=0 && i<a.length
function integer(s) {
  ensure(typeof s==='string' && s.length<=16384 && /^-?\d+$/.test(s),'invalid integer')
  return BigInt(s)
}
function scaled(value,base) {
  const [m,e]=binary(value)
  return m<<BigInt(e-base)
}
const radiansTurn=scaled(2*Math.PI,-1074),degreesTurn=scaled(360,-1074)
// Never infer degrees from radians. Compare mixed sources as fractions
// even if their rounded radian fields are bit-for-bit identical.
function phase(row,name) {
  const degrees=row[name+'AngleDegrees']
  const d=degrees===undefined?radiansTurn:degreesTurn
  const a=scaled(degrees??row[name+'Angle'],-1074)
  return {n:(a%d+d)%d,d}
}
const phaseOrder=(a,b)=>sign(a.n*b.d-b.n*a.d)

function read(raw,g,closed,degreeMode,sparse) {
  const limit=sparse ? 4096 : 512
  ensure(g?.schema==='kjdraw.algebraic-network.v1' && Number.isInteger(g.exponent) &&
    Math.abs(g.exponent)<=4096,'network schema or exponent')
  ensure(array(raw,limit) && Array.isArray(g.sources) && raw.length===g.sources.length &&
    array(g.points,16384) && array(g.edges,16384) && array(g.walks,g.edges.length*2) &&
    array(g.faces,g.edges.length+1) && g.faces.length,'network shape or size')
  let base=g.exponent, arcs=0, spans=0
  const coord=x=>{
    ensure(Number.isFinite(x) && Math.abs(x)<=1e9,'invalid coordinate')
    base=Math.min(base,binary(x)[1])
  }
  const xyz=(a,x,y)=>Array.isArray(a) && a.length===3 && a[0]===x && a[1]===y && a[2]===0
  for (const [i,row] of raw.entries()) {
    const t=g.sources[i]
    if (Array.isArray(row)) {
      const [x,y,k,u,v]=row
      ensure(row.length===5 && Number.isFinite(k) && Math.abs(k)<=1e6 &&
        Object.keys(t).length===3 && xyz(t.start,x,y) && xyz(t.end,u,v) && t.bulge===k,
        'segment source mismatch')
      for (const z of [x,y,u,v]) coord(z)
      if (closed && !k && x===u && y===v) continue
      spans++
    } else {
      const {center:c,radius,clockwise}=row
      const arc='startAngle' in row || 'endAngle' in row
      let fields=arc?5:3
      for (const name of ['startAngle','endAngle']) {
        const field=name+'Degrees'
        ensure(Object.hasOwn(row,field)===Object.hasOwn(t,field),'degree source mismatch')
        if (!Object.hasOwn(row,field)) continue
        const value=row[field]
        ensure(arc && Number.isFinite(value) && value===t[field],'degree source mismatch')
        ensure(auditRadians(value,degreeMode)===row[name],'degree/radian mismatch')
        fields++
      }
      ensure(Object.keys(row).length===fields && Object.keys(t).length===fields &&
        xyz(c,c[0],c[1]) && xyz(t.center,c[0],c[1]) && radius>0 && t.radius===radius &&
        typeof clockwise==='boolean' && t.clockwise===clockwise,'circle source mismatch')
      if (arc) {
        ensure(Number.isFinite(row.startAngle) && Number.isFinite(row.endAngle) &&
          row.startAngle===t.startAngle && row.endAngle===t.endAngle,'arc source mismatch')
        arcs++
      }
      for (const z of [c[0],c[1],radius]) coord(z)
      spans+=2
    }
  }
  ensure(spans<=limit && spans*g.points.length<=3_000_000 && spans*arcs<=3_000_000,'incidence budget')
  ensure(arcs?Array.isArray(g.angleBounds) && g.angleBounds.length===arcs:
    g.angleBounds===undefined || array(g.angleBounds,0),'angle bounds count')
  const lift=s=>integer(s)<<BigInt(g.exponent-base)
  const points=Array.from(g.points,({x,y,w,u,v,r})=>{
    const p=point(lift(x),lift(y),integer(w),lift(u),lift(v),integer(r))
    ensure(p.w>0n && p.r>=0n,'invalid point')
    return p
  })
  return {base,points}
}

function lookup(points) {
  const ids=points.map((_,i)=>i).sort((i,j)=>lex(points[i],points[j]))
  for (let i=1;i<ids.length;i++)
    ensure(lex(points[ids[i-1]],points[ids[i]]),'duplicate vertex')
  return (p,why)=>{
    let a=0,b=ids.length
    while (a<b) {
      const m=(a+b)>>1,c=lex(p,points[ids[m]])
      if (!c) return ids[m]
      if (c<0) b=m
      else a=m+1
    }
    throw new Error(why)
  }
}

// The phase order must agree with the proxy order on each horizontal
// half, including against cuts which the proxy could have excluded.
function stableCut(s,p) {
  return s.tips.every(t=>latitude(s,p)!==latitude(s,t.p) || axis(t.p,p)===t.proof.compareCut(p))
}
function checkCut(s,p) {
  ensure(stableCut(s,p),'angular endpoint crossed a cut')
}

// Only the source data determines these intervals. For a line the
// original rational endpoints enclose all occupied intervals. A circle
// uses C +/- sqrt(rr)/d, even for a tiny trim: another angular endpoint
// must be checked against the entire opposing circular support.
function supportIntervals(s,y) {
  if (s.d) return [point(s.cx,s.cy,s.d,-1n,-1n,s.rr),point(s.cx,s.cy,s.d,1n,1n,s.rr)]
  let low=s.parts[0].lo,high=low
  for (const part of s.parts) for (const p of [part.lo,part.hi]) {
    if (axis(p,low,y)<0) low=p
    if (axis(p,high,y)>0) high=p
  }
  return [low,high]
}

// Count one-dimensional overlaps first. The cheaper axis limits the
// sweep to the old 512-source all-pairs budget. Open the interval
// before closing an equal endpoint so tangencies always survive.
function sparsePairs(supports) {
  function plan(y) {
    const spans=supports.map((s,id)=>({id,range:supportIntervals(s,y)}))
    const ends=spans.map(s=>s.range[1]).sort((a,b)=>axis(a,b,y))
    spans.sort((a,b)=>axis(a.range[0],b.range[0],y))
    let closed=0,count=0
    for (const [i,{range}] of spans.entries()) {
      while (closed<i && axis(ends[closed],range[0],y)<0) closed++
      count+=i-closed
    }
    return {y,spans,count}
  }
  const xPlan=plan(false),yPlan=plan(true)
  const {y,spans,count}=xPlan.count<=yPlan.count?xPlan:yPlan
  ensure(count<=512*511/2,'inconclusive: sparse sweep budget')
  const other=(y?xPlan:yPlan).spans
  const ranges=[]
  for (const {id,range} of other) ranges[id]=range
  const peers=supports.map(()=>[]),active=[]
  let work=0,candidates=0
  for (const {fixed,tips} of supports) work+=fixed.length*tips.length
  ensure(work<=3_000_000,'inconclusive: sparse cut budget')
  for (const current of spans) {
    const i=current.id,[lo,hi]=ranges[i]
    let alive=0
    for (const prev of active) {
      if (axis(prev.range[1],current.range[0],y)<0) continue
      active[alive++]=prev
      const j=prev.id,[a,b]=ranges[j]
      if (axis(hi,a,!y)<0 || axis(b,lo,!y)<0) continue
      const s=supports[i],t=supports[j]
      work+=2*(s.parts.length+t.parts.length+s.tips.length+t.tips.length)
      ensure(work<=3_000_000,'inconclusive: sparse cut budget')
      peers[Math.max(i,j)].push(Math.min(i,j))
      candidates++
    }
    active.length=alive
    active.push(current)
  }
  // Keep the original root order so that the angular disks selected
  // during refinement agree with the exhaustive proof.
  for (const list of peers) list.sort((a,b)=>a-b)
  return {peers,stats:{axis:y?'y':'x',overlaps:count,candidates}}
}

function rebuild(raw,g,points,base,closed,degreeMode,sparse,occupied,published) {
  const find=lookup(points), lift=x=>scaled(x,base)
  const groups=new Map(), sources=[], angles=[]
  const register=(source,s)=>{
    if (!groups.has(s.key)) groups.set(s.key,{...s,ids:new Set(),parts:[],tips:[],fixed:[]})
    return sources[source]=groups.get(s.key)
  }
  function add(s,source,a,b,dir,half) {
    const from=find(a,'missing endpoint'),to=find(b,'missing endpoint')
    ensure(from!==to,'collapsed interval')
    s.ids.add(from)
    s.ids.add(to)
    const [lo,hi]=dir>0?[a,b]:[b,a]
    s.parts.push({source,from,to,lo,hi,dir,half})
  }
  let boundId=0
  for (const [i,row] of raw.entries()) {
    if (Array.isArray(row)) {
      const [x,y,k,u,v]=row
      if (closed && !k && x===u && y===v) continue
      const a=point(lift(x),lift(y)), b=point(lift(u),lift(v))
      const s=register(i,chord(a,b,k))
      if (k) s.fixed.push(a,b)
      add(s,i,a,b,k?Math.sign(k):-lex(a,b))
      continue
    }
    const x=lift(row.center[0]),y=lift(row.center[1]),r=lift(row.radius)
    const s=register(i,circle(x,y,1n,r*r)), dir=row.clockwise?-1:1
    const left=point(x-r,y),right=point(x+r,y)
    if (!('startAngle' in row)) {
      add(s,i,left,right,dir,0)
      add(s,i,right,left,dir,1)
      continue
    }
    // The certificate asks for order against both horizontal halves of
    // another angle source, even when its trim misses the candidate.
    // Only trimmed intersections are required as graph vertices. This
    // stronger condition can reject a geometrically disjoint proxy.
    s.angular=true
    const bound=g.angleBounds[boundId++]
    ensure(bound.source===i && precision(bound.bits),'invalid angle bound')
    if ('startBits' in bound || 'endBits' in bound) {
      ensure(!bound.startExact && !bound.endExact && precision(bound.startBits) &&
        precision(bound.endBits) && bound.startBits!==bound.endBits &&
        Math.min(bound.startBits,bound.endBits)===bound.bits,'endpoint precisions')
    }
    const start=phase(row,'start'),end=phase(row,'end')
    ensure(phaseOrder(start,end),'zero angular span')
    function endpoint(name,f) {
      const angle=row[name+'Angle'], id=bound[name], exact=bound[name+'Exact']
      const degrees=row[name+'AngleDegrees']
      ensure(validId(id,points) && exact===(8n*f.n%f.d===0n || 12n*f.n%f.d===0n),
        'angle id or exactness')
      const p=points[id]
      ensure(onCircle(s,p) && latitude(s,p)===(f.n?sign(f.d-2n*f.n):0),'wrong angular half')
      const proof=certifyAngle(angle,x,y,r,p,bound[name+'Bits']??bound.bits,exact,degrees,degreeMode)
      const [n,d]=proof.evidence.turn.map(BigInt)
      ensure(n*f.d===d*f.n,'inconsistent angle phase')
      angles.push({source:i,endpoint:name,id,evidence:proof.evidence})
      if (exact) s.fixed.push(p)
      else s.tips.push({p,f,proof,radius:r})
      return p
    }
    const a=endpoint('start',start), b=endpoint('end',end)
    ensure(lex(a,b),'zero angular span')
    const span=dir>0?{lo:a,hi:b}:{lo:b,hi:a}
    const seams=[left,right].filter(p=>lex(a,p) && lex(b,p) && covers(s,span,p))
    // In directed cyclic order, points before the start wrap once.
    const wraps=p=>Number(dir*order(s,p,a)<0)
    seams.sort((p,q)=>wraps(p)-wraps(q)||dir*order(s,p,q))
    let prev=a
    for (const next of [...seams,b]) {
      const side=latitude(s,prev)
      const half=side ? Number(side===dir) : Number(!lex(prev,right))
      add(s,i,prev,next,dir,half)
      prev=next
    }
  }
  const supports=[...groups.values()]
  const sweep=sparse?sparsePairs(supports):undefined
  let pairs=0,contacts=0,tangencies=0
  for (const [i,s] of supports.entries()) {
    for (const p of s.fixed) checkCut(s,p)
    s.tips.sort((a,b)=>phaseOrder(a.f,b.f))
    for (let j=1;j<s.tips.length;j++) {
      const a=s.tips[j-1],b=s.tips[j]
      ensure(order(s,a.p,b.p)===phaseOrder(a.f,b.f),'same-circle angular order')
    }
    pairs+=i
    const peers=sweep?.peers[i]
    for (let k=0;k<(peers?.length??i);k++) {
      const t=supports[peers?peers[k]:k], roots=intersections(s,t)
      for (const p of roots) {
        const insideS=s.parts.some(a=>covers(s,a,p)), insideT=t.parts.some(a=>covers(t,a,p))
        if (occupied && s.angular && t.angular) {
          // Aggregate all originals by support, including fixed copies.
          // A root swept by either set of tips requires a permanently
          // empty opposing support at that location.
          const movingS=!stableCut(s,p),movingT=!stableCut(t,p)
          ensure(!(movingS && (insideT || movingT) || movingT && insideS),'occupied cut changed sides')
        } else {
          if (insideT || t.angular) checkCut(s,p)
          if (insideS || s.angular) checkCut(t,p)
        }
        if (!insideS || !insideT) continue
        const id=find(p,'missing cross-support contact')
        s.ids.add(id)
        t.ids.add(id)
        contacts++
        if (roots.length===1 && (s.d || t.d)) tangencies++
      }
    }
  }
  if (published) for (const s of supports) for (const tip of s.tips)
    checkAngleGrid(tip.p,s.cx,s.cy,tip.radius,tip.proof.evidence)
  return {supports,sources,angles,pairs,contacts,tangencies,sweep:sweep?.stats}
}

// A slot starts at one vertex in ascending support order and ends at
// its immediate successor. Complementary arcs have different slots even
// when the support has just two vertices.
function verifyEdges(g,points,{supports,sources}) {
  const reached=new Set(),curves=[],refs=[],paths=[]
  let uses=0,atoms=0
  for (const s of supports) {
    const ids=[...s.ids].sort((a,b)=>order(s,points[a],points[b]))
    const pos=new Map(ids.map((id,i)=>[id,i]))
    s.slots=new Map()
    for (const id of ids) reached.add(id)
    for (const {source,from,to,dir,half} of s.parts) {
      const [lo,hi]=dir>0?[from,to]:[to,from]
      const span=[]
      for (let j=pos.get(lo);ids[j]!==hi;j=(j+1)%ids.length) {
        ensure(++uses<=100000,'use budget')
        const start=ids[j],end=ids[(j+1)%ids.length]
        if (!s.slots.has(start)) {
          s.slots.set(start,{end,expected:new Map()})
          atoms++
        }
        const slot=s.slots.get(start),{expected}=slot
        ensure(!expected.has(source),'repeated coverage')
        expected.set(source,{dir,half})
        span.push(slot)
      }
      // Enumerate in input order before consulting any supplied edge.
      // Only the slots within one clockwise span are reversed.
      const route=paths[source]??={dir,slots:[]}
      for (const slot of dir<0?span.reverse():span) route.slots.push(slot)
    }
  }
  ensure(reached.size===points.length,'extraneous vertex')
  ensure(g.edges.length===atoms,'incorrect atomic edge count')
  for (const [i,{from,to,uses:list}] of g.edges.entries()) {
    ensure(validId(from,points) && validId(to,points) && from!==to &&
      array(list,sources.length) && list.length,'invalid edge')
    const first=list[0]
    ensure(validId(first.source,sources) && sources[first.source],'unknown source')
    const s=sources[first.source]
    const part=s.parts.find(p=>p.source===first.source)
    const dir=first.reverse?-part.dir:part.dir
    const [lo,hi]=dir>0?[from,to]:[to,from]
    const slot=s.slots.get(lo)
    ensure(slot?.end===hi && slot.edge===undefined,'nonconsecutive or duplicate edge')
    ensure(list.length===slot.expected.size,'missing or extra coincident use')
    for (const use of list) {
      const want=slot.expected.get(use.source)
      ensure(want && use.reverse===(dir!==want.dir) && use.half===want.half &&
        Object.hasOwn(use,'half')===(want.half!==undefined),'wrong source, direction or half')
      slot.expected.delete(use.source)
    }
    slot.edge=i
    slot.dir=dir
    const f=BigInt(dir)
    curves.push(s.d?{cx:s.cx,cy:s.cy,d:s.d,turn:dir}:{dx:f*s.B,dy:-f*s.A})
    refs.push({s,dir,lo:points[lo],hi:points[hi]})
  }
  const routes=[]
  paths.forEach(({dir,slots},source)=>{
    const path=slots.map(slot=>2*slot.edge+Number(slot.dir!==dir))
    routes.push({source,path})
  })
  return {curves,refs,uses,routes}
}

const zero=()=>({mantissa:'0',exponent:0})
function maximum(a,b) {
  const e=Math.min(a.exponent,b.exponent)
  return (BigInt(a.mantissa)<<BigInt(a.exponent-e)) >=
    (BigInt(b.mantissa)<<BigInt(b.exponent-e)) ? a:b
}
function limit(raw,{source,evidence:{bits,exact}}) {
  const [r,e]=binary(raw[source].radius)
  return exact?zero():{mantissa:String(r),exponent:e+3-bits}
}

// Bound in original coordinate units, as an exact binary rational even
// below 2^-1074. Only angle tips move. On each oriented arc, unwrap both
// endpoint angles consistently using the certified cut and seam order.
// Matching equal fractions of angular sweep interpolates the two signed
// angle errors linearly. Both errors lie in [-pi,pi] (unchanged half),
// where chord length increases with absolute angle. Thus the greater
// endpoint bound also bounds both directed Hausdorff distances on the
// arc. Taking the maximum covers the union. No statement about rounding,
// downstream exports, face areas or arbitrary input perturbations.
function displacement(raw,angles) {
  const arcs=new Map()
  for (const tip of angles) {
    const {source}=tip
    arcs.set(source,maximum(arcs.get(source)??zero(),limit(raw,tip)))
  }
  return {arcs:Array.from(arcs,([source,upper])=>({source,upper})),
    unionUpper:[...arcs.values()].reduce(maximum,zero())}
}

// Index a bound by the entry in angles that proves it. A shared vertex
// has one target phase on one support, so its strongest proof applies
// to every incident edge, even to interior cuts of other sources.
// Edges with two fixed ends and vertices omitted here move by zero.
function correspondence(raw,g,{angles,sources},refs,routes) {
  const tips=[],vertices=[],edges=[]
  const bits=i=>angles[i].evidence.bits
  angles.forEach(({id,evidence},i)=>{
    if (evidence.exact) return
    const j=tips[id]
    if (j!==undefined) {
      const a=angles[i],b=angles[j]
      ensure(sources[a.source]===sources[b.source] &&
        a.evidence.turn.join('/')===b.evidence.turn.join('/'),'incompatible moving tips')
    }
    if (j===undefined || bits(i)>bits(j)) tips[id]=i
  })
  let upper=zero()
  tips.forEach((tip,id)=>{
    vertices.push({id,tip})
    upper=maximum(upper,limit(raw,angles[tip]))
  })
  if (vertices.length) g.edges.forEach(({from,to},edge)=>{
    let tip
    for (const i of [tips[from],tips[to]]) {
      if (i===undefined) continue
      ensure(refs[edge].s===sources[angles[i].source],'moving contact')
      if (tip===undefined || bits(i)<bits(tip) || bits(i)===bits(tip) && i<tip) tip=i
    }
    if (tip!==undefined) edges.push({edge,tip})
  })
  return {routes,vertices,edges,upper}
}

// Opt-in sparse mode admits more source spans without raising the
// incidence, output, face-section or pair-comparison budgets.
// Synthetic disk and contact fixtures can intentionally use finer
// rational points than the output grid. Keep that geometric claim
// separate from the stricter claim about a published SDK witness.
export function auditNetwork(raw,g,options={}) {
  return audit(raw,g,false,options)
}

export function auditPublishedNetwork(raw,g,options={}) {
  return audit(raw,g,true,options)
}

function audit(raw,g,published,{closed=false,degreeMode,sparse=false,angularContacts='support'}) {
  ensure(typeof sparse==='boolean','invalid sparse mode')
  const {points,base}=read(raw,g,closed,degreeMode,sparse)
  ensure(angularContacts==='support' || angularContacts==='occupied','invalid angularContacts')
  ensure(g.angularContacts===(angularContacts==='occupied' && g.angleBounds ? 'occupied' : undefined),
    'angular contact policy mismatch')
  const result=rebuild(raw,g,points,base,closed,degreeMode,sparse,angularContacts==='occupied',published)
  const {curves,refs,uses,routes}=verifyEdges(g,points,result)
  const topology=auditTopology(g,points,curves)
  const sections=auditFaces(g,points,refs,result.supports)
  const {angles,pairs,contacts,tangencies}=result
  return {gridExponent:base,vertices:points.length,edges:refs.length,uses,
    supports:result.supports.length,pairs,contacts,tangencies,angles,topology,sections,
    ...(sparse?{sweep:result.sweep}:{}),
    displacement:displacement(raw,angles),
    correspondence:correspondence(raw,g,result,refs,routes)}
}
