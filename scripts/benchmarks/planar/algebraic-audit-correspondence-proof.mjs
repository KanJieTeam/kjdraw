// Joint replay, after displacement, phase order, rotation and incidence
// have been checked. Replace each proxy by its true tip along the same
// horizontal half of its supporting circle. At time t interpolate the
// unwrapped angles. All inequalities between neighboring tips, fixed
// contacts, trim ends and seams are preserved by convexity. No mobile
// vertex can be a junction of distinct supports.
//
// On an atomic circular edge use equal fractions of the oriented sweep.
// The angular displacement of each interior point is a convex combination
// of the endpoint displacements in (-pi,pi). Chord length increases with
// |angle| there. Thus the larger endpoint bound holds at every time and
// every fraction, also under reversal. Fixed atoms use the identity.
// Routes glue the maps along each source, including at cuts introduced by
// other sources. This proves a correspondence on the embedded network.
// It gives no displacement bound for points in the interiors of faces.
import {isDeepStrictEqual} from 'node:util'
import {verifyRoutes} from './algebraic-audit-route-proof.mjs'

function check(ok,reason) {
  if (!ok) throw new Error('correspondence: '+reason)
}

// Exact binary64 integer in units of 2^-1074, independently of the graph.
function ticks(value) {
  check(Number.isFinite(value),'nonfinite scalar')
  let exponent=1074
  while (!Number.isInteger(value)) {
    value*=2**52
    exponent-=52
  }
  return BigInt(value)<<BigInt(exponent)
}

// A nonzero bulge k=p/q has the requested support precisely when the
// first end lies on the circle and 2C-A-B = (q²-p²) J(B-A)/(2pq).
// In particular testing just the two chord ends would admit both arcs
// of other circles through those same ends.
function sharesCircle(row,circle) {
  if (!Array.isArray(row)) return row.radius===circle.radius &&
    row.center[0]===circle.center[0] && row.center[1]===circle.center[1]
  if (!row[2]) return false
  const [x,y,p,u,v]=row.map(ticks),q=1n<<1074n
  const a=ticks(circle.center[0])-x,b=ticks(circle.center[1])-y
  const dx=u-x,dy=v-y,m=2n*p*q,z=q*q-p*p
  return (dx || dy) && a*a+b*b===ticks(circle.radius)**2n &&
    m*(2n*a-dx)===-z*dy && m*(2n*b-dy)===z*dx
}

// Physical bounds share a denominator of 2^(1074+6144-3). Compare
// integers, including when the physical bound underflows binary64.
function bounds(raw,graph,angles) {
  const mobile=new Map(),fixed=new Set(),phases=new Map()
  const entries=graph.angleBounds??[]
  check(angles.length===2*entries.length,'missing angular endpoint')
  for (const [tip,{id,source,endpoint,evidence:proof}] of angles.entries()) {
    const bound=entries[tip>>1]
    check(source===bound.source && endpoint===(tip%2?'end':'start') &&
      id===bound[endpoint] && proof.exact===bound[endpoint+'Exact'] &&
      proof.bits===(bound[endpoint+'Bits']??bound.bits),'endpoint reference')
    if (proof.exact) {
      fixed.add(id)
      continue
    }
    const circle=raw[source],key=[...circle.center,circle.radius,...proof.turn].join('/')
    check(!phases.has(key) || phases.get(key)===id,'split true endpoint')
    phases.set(key,id)
    const previous=mobile.get(id)
    check(!previous || previous.key===key,'merged true endpoints')
    check(Number.isInteger(proof.bits) && proof.bits>=96 && proof.bits<=6144,'precision')
    const units=ticks(circle.radius)<<BigInt(6144-proof.bits)
    if (!previous || units<previous.units)
      mobile.set(id,{key,tip,units,circle,branches:new Set()})
  }
  for (const id of fixed) check(!mobile.has(id),'exact tip cannot move')
  return mobile
}

function checkUpper(upper,total) {
  if (!total) {
    check(isDeepStrictEqual(upper,{mantissa:'0',exponent:0}),'nonzero fixed bound')
    return
  }
  const low=total & -total
  const exponent=low.toString(2).length-1-(1074+6144-3)
  check(isDeepStrictEqual(upper,{mantissa:String(total/low),exponent}),'network bound')
}

export function verifyCorrespondence(raw,graph,evidence) {
  verifyRoutes(raw,graph,evidence)
  const {routes,vertices,edges,upper}=evidence.correspondence
  const mobile=bounds(raw,graph,evidence.angles)
  const ordered=[...mobile.keys()].sort((a,b)=>a-b)
  check(isDeepStrictEqual(vertices,ordered.map(id=>({id,tip:mobile.get(id).tip}))),
    'moving vertex bounds')

  // Endpoints of fixed sources and the seam of a full circle stay fixed.
  // Interior subdivision vertices on those same sources may still move.
  let steps=0
  for (const {source,path} of routes) {
    steps+=path.length
    if ('startAngle' in raw[source]) continue
    const a=path[0],b=path.at(-1),p=graph.edges[a>>1],q=graph.edges[b>>1]
    check(!mobile.has(a&1?p.to:p.from) && !mobile.has(b&1?q.from:q.to),'moving fixed end')
  }
  check(steps===evidence.uses,'source step count')

  const carriers=new Map()
  function branch(vertex,uses,side) {
    let turn
    for (const {source,reverse} of uses) {
      const row=raw[source]
      if (!carriers.has(source)) {
        check(sharesCircle(row,vertex.circle),'moving contact on another support')
        carriers.set(source,vertex.circle)
      } else check(sharesCircle(carriers.get(source),vertex.circle),'changing support')
      const sense=Array.isArray(row)?Math.sign(row[2]):row.clockwise?-1:1
      const outgoing=sense*(reverse?-side:side)
      check(turn===undefined || turn===outgoing,'conflicting motion direction')
      turn=outgoing
    }
    check(turn && !vertex.branches.has(turn),'duplicate moving branch')
    vertex.branches.add(turn)
  }

  let total=0n
  const expected=[]
  for (const [edge,{from,to,uses}] of graph.edges.entries()) {
    const p=mobile.get(from),q=mobile.get(to)
    if (!p && !q) continue
    if (p) branch(p,uses,1)
    if (q) branch(q,uses,-1)
    let max=p??q
    if (p && q && (q.units>p.units || q.units===p.units && q.tip<p.tip)) max=q
    if (max.units>total) total=max.units
    expected.push({edge,tip:max.tip})
  }
  for (const vertex of mobile.values()) check(vertex.branches.size,'detached moving tip')
  check(isDeepStrictEqual(edges,expected),'atomic edge bounds')
  checkUpper(upper,total)
  return {routes:routes.length,steps,mobileVertices:vertices.length,mobileEdges:edges.length}
}
