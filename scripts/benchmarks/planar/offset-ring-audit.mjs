// Offline, exact binary64 incidence audit for small closed line/bulge rings.
// Enumerate every edge pair. No SDK imports, sampling or epsilon.
// This checks incidences, not nesting, winding, distance or area.
const sign = x => x < 0n ? -1n : x > 0n ? 1n : 0n
const abs = x => x < 0n ? -x : x
const view = new DataView(new ArrayBuffer(8))
function dyadic(x) {
  if (!Number.isFinite(x)) throw new Error('non-finite arc data')
  if (!x) return [0n, 0]
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0), e = Number(bits >> 52n)
  let n = (bits & ((1n << 52n) - 1n)) | (e ? 1n << 52n : 0n)
  let k = (e || 1) - 1075
  while (!(n & 1n)) { n >>= 1n; k++ }
  return [x < 0 ? -n : n, k]
}

// Sign of a + b sqrt(h) without rounding the root.
function radical(a, b, h) {
  if (!b || !h) return sign(a)
  if (!a || sign(a) === sign(b)) return sign(b)
  return sign(a) * sign(a*a - h*b*b)
}

// All endpoints are integers on one common grid. A support has center
// (u/w,v/w) and squared radius r/w². The signed bulge is n/d.
function support(p, q) {
  const [x,y,b] = p, [X,Y] = q
  const [m,k] = dyadic(b)
  if (x === X && y === Y) throw new Error('zero length edge')
  if (!m) return {x,y,X,Y,s:0n}
  const n = m << BigInt(Math.max(0,k)), d = 1n << BigInt(Math.max(0,-k))
  const w = 4n * abs(n) * d, t = sign(n) * (d*d - n*n)
  const u = (x+X)*(w/2n) - (Y-y)*t, v = (y+Y)*(w/2n) + (X-x)*t
  const r = (x*w-u)**2n + (y*w-v)**2n
  return {x,y,X,Y,s:sign(n),u,v,w,r}
}

// The arc is the portion of its support on the indicated side of
// the chord. Zero means one of its two endpoints, including major arcs.
function side(a, x, y, w=1n, i=0n, j=0n, h=0n) {
  const dx = a.X-a.x, dy = a.Y-a.y
  return a.s * radical(dx*(y-w*a.y) - dy*(x-w*a.x), dx*j - dy*i, h)
}

function arcArc(a, b, emit) {
  const u = a.u*b.w, v = a.v*b.w, R = a.r*b.w*b.w
  const dx = b.u*a.w-u, dy = b.v*a.w-v, S = b.r*a.w*a.w
  const D = dx*dx + dy*dy
  if (!D) {
    if (R !== S) return
    // Same support. A strict interior endpoint, or identical spans,
    // certifies a nontrivial common arc.
    if (side(a,b.x,b.y) < 0n || side(a,b.X,b.Y) < 0n ||
      side(b,a.x,a.y) < 0n || side(b,a.X,a.Y) < 0n ||
      (a.x === b.x && a.y === b.y && a.X === b.X && a.Y === b.Y && a.s === b.s) ||
      (a.x === b.X && a.y === b.Y && a.X === b.x && a.Y === b.y && a.s !== b.s)) emit('overlap')
    return
  }
  // Circle intersections are ((x,y) ± (-dy,dx) sqrt(h)) / w.
  const t = R-S+D, h = 4n*D*R - t*t
  if (h < 0n) return
  const x = 2n*D*u + t*dx, y = 2n*D*v + t*dy, w = 2n*D*a.w*b.w
  for (const k of [1n,-1n]) {
    const i = -k*dy, j = k*dx
    const l = side(a,x,y,w,i,j,h), r = side(b,x,y,w,i,j,h)
    if (l < 0n && r < 0n) emit(h ? 'crossing' : 'tangent')
    if (!h) break
  }
}

// For a line parameter t the roots are (z ± sqrt(h))/w.
// Endpoint events are classified separately using both incident branches.
function lineArc(l, a, emit) {
  const dx = l.X-l.x, dy = l.Y-l.y, len = dx*dx+dy*dy
  const u = l.x*a.w-a.u, v = l.y*a.w-a.v
  const z = -u*dx-v*dy, h = z*z-len*(u*u+v*v-a.r), w = a.w*len
  if (h < 0n) return
  for (const k of [1n,-1n]) {
    if (radical(z,k,h) > 0n && radical(z-w,k,h) < 0n &&
        side(a,l.x*w+dx*z,l.y*w+dy*z,w,k*dx,k*dy,h) < 0n) {
      emit(h ? 'crossing' : 'tangent')
    }
    if (!h) break
  }
}

const orient = (a,x,y) => (a.X-a.x)*(y-a.y) - (a.Y-a.y)*(x-a.x)
const min = (x,y) => x < y ? x : y
const max = (x,y) => x > y ? x : y
function lineLine(a,b,emit) {
  const p = orient(a,b.x,b.y), q = orient(a,b.X,b.Y)
  if (!p && !q) {
    const [i,j,k,l] = a.x === a.X ? [a.y,a.Y,b.y,b.Y] : [a.x,a.X,b.x,b.X]
    if (max(min(i,j),min(k,l)) < min(max(i,j),max(k,l))) emit('overlap')
  } else if (p*q < 0n && orient(b,a.x,a.y)*orient(b,a.X,a.Y) < 0n) emit('crossing')
}

function contains(a,[x,y]) {
  if (!a.s) return !orient(a,x,y) && (x-a.x)*(x-a.X)+(y-a.y)*(y-a.Y) <= 0n
  return (x*a.w-a.u)**2n + (y*a.w-a.v)**2n === a.r && side(a,x,y) <= 0n
}

// Equal outgoing tangent directions are ordered by signed curvature.
// Along a small circle about the point the angular correction has the
// same order as kappa. Compare squared radii only after checking signs.
function branch(a,[x,y],dir) {
  let u = a.X-a.x, v = a.Y-a.y
  if (a.s) {
    u = a.s*(a.v-y*a.w)
    v = a.s*(x*a.w-a.u)
  }
  return {x:u*dir,y:v*dir,k:a.s*dir,a}
}
function angularOrder(p,q) {
  const half = r => r.y < 0n || (!r.y && r.x < 0n) ? 1 : 0
  const order = half(p)-half(q) || Number(sign(p.y*q.x-p.x*q.y)) || Number(p.k-q.k)
  if (order || !p.k) return order
  const a = p.a, b = q.a
  return Number(p.k*sign(b.r*a.w*a.w-a.r*b.w*b.w))
}
function rays(edges,hit,p) {
  const e = edges[hit]
  if (e.x === p[0] && e.y === p[1]) {
    return [branch(edges[(hit+edges.length-1)%edges.length],p,-1n),branch(e,p,1n)]
  }
  if (e.X === p[0] && e.Y === p[1]) {
    return [branch(e,p,-1n),branch(edges[(hit+1)%edges.length],p,1n)]
  }
  return [branch(e,p,-1n),branch(e,p,1n)]
}

// Shared vertices and isolated contacts in edge interiors are listed
// independently. Neither permission allows crossing or retracing.
export function auditRingContacts(contours, {allowSharedVertices=false,allowInteriorTouches=false}={}) {
  let scale = 0
  for (const {closed,vertices} of contours) {
    if (!closed || vertices.length < 2) throw new Error('expected closed rings')
    for (const {point:[x,y,z]} of vertices) {
      if (z !== 0) throw new Error('expected XY geometry')
      scale = Math.min(scale, dyadic(x)[1], dyadic(y)[1])
    }
  }
  const lift = x => { const [m,k] = dyadic(x); return m << BigInt(k-scale) }
  const all = []
  const groups = contours.map(({vertices},ring) => {
    const points = vertices.map(({point:[x,y],bulge})=>[lift(x),lift(y),bulge??0,[x,y]])
    return points.map((p,i)=>{
      const q = points[(i+1)%points.length]
      const e = {...support(p,q),p,q,ring,i,id:[ring,i]}
      all.push(e)
      return e
    })
  })
  const violations = [], sharedVertices = [], interiorTouches = []
  const known = new Set()
  function atEndpoint(a,b,p) {
    const common = (a.p === p || a.q === p) && (b.p === p || b.q === p)
    if (a.ring === b.ring && common) return
    const key = [a.ring,b.ring,p[0],p[1]].join(',')
    if (known.has(key)) return
    known.add(key)
    const hit = {edges:[a.id,b.id],point:p[3]}
    if (a.ring === b.ring) {
      violations.push({...hit,kind:'self-contact'})
      return
    }
    const fan = [...rays(groups[a.ring],a.i,p),...rays(groups[b.ring],b.i,p)].sort(angularOrder)
    if (fan.every((r,i)=>r.a.ring !== fan[(i+1)%4].a.ring)) {
      violations.push({...hit,kind:'vertex-crossing'})
      return
    }
    const endpoint = e => (e.x===p[0] && e.y===p[1]) || (e.X===p[0] && e.Y===p[1])
    if (endpoint(a) && endpoint(b)) sharedVertices.push(hit)
    else interiorTouches.push({...hit,kind:'vertex-on-edge'})
  }
  for (let i=0;i<all.length;i++) for (let j=0;j<i;j++) {
    const a = all[j], b = all[i]
    const emit = kind => {
      const record = {edges:[a.id,b.id],kind}
      if (kind === 'tangent' && a.ring !== b.ring) interiorTouches.push(record)
      else violations.push(record)
    }
    if (a.s && b.s) arcArc(a,b,emit)
    else if (a.s || b.s) lineArc(a.s ? b : a,a.s ? a : b,emit)
    else lineLine(a,b,emit)
    for (const p of [a.p,a.q]) if (contains(b,p)) atEndpoint(a,b,p)
    for (const p of [b.p,b.q]) if (contains(a,p)) atEndpoint(a,b,p)
  }
  const ok = !violations.length && (allowSharedVertices || !sharedVertices.length) &&
    (allowInteriorTouches || !interiorTouches.length)
  return {ok,violations,sharedVertices,interiorTouches}
}
