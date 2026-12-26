// Independent check of the emitted, oriented bulge arcs. No SDK or WASM
// imports. Coordinates and bulges are the original binary64 values.
// Scope: small simple all-arc rings. A common endpoint of two rings is
// allowed here. Its location, multiplicity and topology need separate tests.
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
  if (!m || (x === X && y === Y)) throw new Error('expected nondegenerate arcs')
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

function extra(a, b) {
  const u = a.u*b.w, v = a.v*b.w, R = a.r*b.w*b.w
  const dx = b.u*a.w-u, dy = b.v*a.w-v, S = b.r*a.w*a.w
  const D = dx*dx + dy*dy
  if (!D) {
    if (R !== S) return false
    // Same support. A strict interior endpoint, or identical spans,
    // certifies a nontrivial common arc.
    return side(a,b.x,b.y) < 0n || side(a,b.X,b.Y) < 0n ||
      side(b,a.x,a.y) < 0n || side(b,a.X,a.Y) < 0n ||
      (a.x === b.x && a.y === b.y && a.X === b.X && a.Y === b.Y && a.s === b.s) ||
      (a.x === b.X && a.y === b.Y && a.X === b.x && a.Y === b.y && a.s !== b.s)
  }
  // Circle intersections are ((x,y) ± (-dy,dx) sqrt(h)) / w.
  const t = R-S+D, h = 4n*D*R - t*t
  if (h < 0n) return false
  const x = 2n*D*u + t*dx, y = 2n*D*v + t*dy, w = 2n*D*a.w*b.w
  for (const k of [1n,-1n]) {
    const i = -k*dy, j = k*dx
    const l = side(a,x,y,w,i,j,h), r = side(b,x,y,w,i,j,h)
    if (l <= 0n && r <= 0n && (l < 0n || r < 0n)) return true
    if (!h) break
  }
  return false
}

export function extraArcContacts(contours) {
  let scale = 0
  for (const {closed,vertices} of contours) {
    if (!closed || vertices.length < 2) throw new Error('expected closed arc rings')
    const seen = new Set()
    for (const {point:[x,y,z]} of vertices) {
      if (z !== 0 || seen.has(x+','+y)) throw new Error('expected distinct XY vertices')
      seen.add(x+','+y)
      scale = Math.min(scale, dyadic(x)[1], dyadic(y)[1])
    }
  }
  const lift = x => { const [m,k] = dyadic(x); return m << BigInt(k-scale) }
  const edges = []
  for (const [ring,{vertices}] of contours.entries()) {
    const p = vertices.map(({point:[x,y],bulge}) => [lift(x),lift(y),bulge])
    for (let i=0;i<p.length;i++) edges.push({id:[ring,i],arc:support(p[i],p[(i+1)%p.length])})
  }
  const hits = []
  for (let i=0;i<edges.length;i++) for (let j=0;j<i;j++) {
    if (extra(edges[j].arc, edges[i].arc)) hits.push([edges[j].id,edges[i].id])
  }
  return hits
}
