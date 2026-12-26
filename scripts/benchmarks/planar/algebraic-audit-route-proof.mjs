// Replay source paths after support incidence and angular order have been
// certified. Only the graph and the raw coordinates determine the grid.
import {axis,binary,ensure,sign,surd} from './algebraic-audit-geometry.mjs'

const valid=(i,n)=>Number.isSafeInteger(i) && i>=0 && i<n
const at=(p,x,y)=>!surd(p.x-x*p.w,p.u,p.r) && !surd(p.y-y*p.w,p.v,p.r)

function grid(raw,{points,exponent}) {
  ensure(Number.isInteger(exponent) && Math.abs(exponent)<=4096,'route grid')
  let base=exponent
  for (const row of raw) {
    const coords=Array.isArray(row)?[row[0],row[1],row[3],row[4]]:[...row.center,row.radius]
    for (const x of coords) base=Math.min(base,binary(x)[1])
  }
  const lift=x=>{
    const [m,e]=binary(x)
    return m<<BigInt(e-base)
  }
  const shift=BigInt(exponent-base),scale=x=>BigInt(x)<<shift
  const nodes=points.map(p=>({x:scale(p.x),y:scale(p.y),u:scale(p.u),v:scale(p.v),
    w:BigInt(p.w),r:BigInt(p.r)}))
  return {nodes,lift}
}

// Each (source, edge) can be spent once. Index even coincident sources
// in a single pass so looking up a step never scans an edge's use list.
function indexUses(raw,{edges,points}) {
  const index=raw.map(()=>new Map())
  for (const [i,{from,to,uses}] of edges.entries()) {
    ensure(valid(from,points.length) && valid(to,points.length) && from!==to &&
      Array.isArray(uses) && uses.length,'invalid route edge')
    for (const use of uses) {
      const {source}=use
      ensure(valid(source,raw.length) && !index[source].has(i),'invalid or repeated route use')
      ensure(Object.hasOwn(use,'half')===!Array.isArray(raw[source]),'route half field')
      index[source].set(i,use)
    }
  }
  return index
}

function trace(path,uses,edges) {
  ensure(Array.isArray(path) && path.length && path.length===uses.size,'route use count')
  const ids=[],halves=[]
  for (const h of path) {
    ensure(valid(h,2*edges.length),'invalid route half-edge')
    const i=Math.floor(h/2),reverse=h%2===1,use=uses.get(i)
    ensure(use && use.reverse===reverse,'missing, repeated or reversed route step')
    uses.delete(i)
    const {from,to}=edges[i],a=reverse?to:from,b=reverse?from:to
    if (!ids.length) ids.push(a)
    ensure(ids.at(-1)===a,'disconnected route')
    ids.push(b)
    halves.push(use.half)
  }
  return {ids,halves}
}

function segment([x,y,bulge,u,v],{ids},{nodes,lift}) {
  const X=lift(x),Y=lift(y),U=lift(u),V=lift(v),dx=U-X,dy=V-Y
  ensure(at(nodes[ids[0]],X,Y) && at(nodes[ids.at(-1)],U,V),'route segment endpoints')
  if (!bulge) {
    const order=-sign(dx||dy)
    for (let i=1;i<ids.length;i++)
      ensure(axis(nodes[ids[i-1]],nodes[ids[i]],!dx)===order,'route line order')
    return
  }
  // In the chord frame the signed perpendicular offset decreases then
  // increases for a positive bulge (opposite for negative). The bisector
  // separates the two legs even on a major arc, where x can turn twice.
  const dir=Math.sign(bulge),length2=dx*dx+dy*dy
  let prev
  for (const id of ids) {
    const p=nodes[id],a=p.x-X*p.w,b=p.y-Y*p.w
    const right=surd(2n*(dx*a+dy*b)-length2*p.w,2n*(dx*p.u+dy*p.v),p.r)>=0
    const offset={x:dx*b-dy*a,u:dx*p.v-dy*p.u,r:p.r,w:p.w,right}
    if (prev) ensure(prev.right===right ? axis(prev,offset)===(right?-dir:dir) : right,
      'route bulge order')
    prev=offset
  }
}

function circular(row,bound,{ids,halves},{nodes,lift}) {
  const cx=lift(row.center[0]),cy=lift(row.center[1]),r=lift(row.radius)
  const dir=row.clockwise?-1:1
  function position(p) {
    const side=surd(p.y-cy*p.w,p.v,p.r)
    if (side) return {p,half:Number(side===dir),seam:false}
    const right=at(p,cx+r,cy)
    ensure(right || at(p,cx-r,cy),'route circle seam')
    return {p,half:Number(right),seam:true}
  }
  const first=position(nodes[ids[0]])
  let prev=first,wraps=0
  for (const [i,half] of halves.entries()) {
    const next=position(nodes[ids[i+1]])
    // A seam belongs to its outgoing half. Exactly the arriving step
    // changes halves there, regardless of the edge's storage direction.
    ensure(half===prev.half && next.seam===(half!==next.half),'route half or seam')
    ensure(axis(prev.p,next.p)===2*half-1,'route half direction')
    if (next.seam && !next.half) wraps++
    prev=next
  }
  if (!bound) {
    ensure(first.seam && !first.half && ids.at(-1)===ids[0] && wraps===1,'route full circle')
    return
  }
  ensure(ids[0]===bound.start && ids.at(-1)===bound.end,'route ARC endpoints')
  if (!wraps) return
  // In cyclic order starting at the left seam, half 0 increases in x
  // and half 1 decreases. After a wrap the end must precede the start.
  const before=prev.half!==first.half ? prev.half<first.half :
    axis(prev.p,first.p)===2*prev.half-1
  ensure(wraps===1 && before,'route ARC winding')
}

export function verifyRoutes(raw,graph,evidence) {
  const routes=evidence?.correspondence?.routes,{edges,angleBounds=[]}=graph
  ensure(Array.isArray(routes) && Array.isArray(angleBounds),'invalid routes or angle bounds')
  const index=indexUses(raw,graph),geometry=grid(raw,graph)
  let routeId=0,arcId=0
  for (const [source,row] of raw.entries()) {
    const uses=index[source]
    if (Array.isArray(row) && !row[2] && row[0]===row[3] && row[1]===row[4]) {
      ensure(!uses.size,'route use on ignored zero line')
      continue
    }
    const route=routes[routeId++]
    ensure(route?.source===source && Object.keys(route).length===2,'route source or shape')
    const chain=trace(route.path,uses,edges)
    if (Array.isArray(row)) segment(row,chain,geometry)
    else if ('startAngle' in row) {
      const bound=angleBounds[arcId++]
      ensure(bound?.source===source,'route ARC source')
      circular(row,bound,chain,geometry)
    } else circular(row,null,chain,geometry)
  }
  ensure(routeId===routes.length && arcId===angleBounds.length,'route or angle count')
}
