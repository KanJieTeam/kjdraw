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

// Mixed rings also need an independent check where a line turns back
// along its incident arc. If the shared tip is b and the vector to the
// other line endpoint is v, the other support intersection is b+t*v,
// t = 2 v·(center-b) / |v|². Keep t rational until arc membership is known.
// Nonincident lines and line-line contacts are outside this check.
export function extraJoinContacts(contours) {
  return contacts(contours, true)
}

export function extraArcContacts(contours) {
  return contacts(contours, false)
}


// Test all finite line/arc and line/line pairs in addition to arc/arc.
// Ignore a shared endpoint only. Its location is checked by the fixture.
export function extraMixedContacts(contours) {
  return contacts(contours, true, true)
}

function lineArc(a, b) {
  const dx = a.X-a.x, dy = a.Y-a.y
  const x = b.w*a.x-b.u, y = b.w*a.y-b.v
  const u = b.w*dx, v = b.w*dy
  // Segment parameter t = (-B +/- sqrt(H)) / A.
  const A = u*u+v*v, B = x*u+y*v
  const H = B*B - A*(x*x+y*y-b.r)
  if (H < 0n) return false
  for (const s of [1n,-1n]) {
    const start = radical(-B,s,H), end = radical(A+B,-s,H)
    if (start < 0n || end < 0n) continue
    const where = side(b,A*a.x-B*dx,A*a.y-B*dy,A,s*dx,s*dy,H)
    if (where < 0n || (where === 0n && start > 0n && end > 0n)) return true
    if (!H) break
  }
  return false
}

function lineLine(a,b) {
  const dx = a.X-a.x, dy = a.Y-a.y
  const ux = b.X-b.x, uy = b.Y-b.y
  const x = b.x-a.x, y = b.y-a.y
  const den = dx*uy-dy*ux
  const first = x*uy-y*ux, second = x*dy-y*dx
  if (den) {
    const inside = n => sign(den)*n >= 0n && abs(n) <= abs(den)
    const endpoint = n => !n || n === den
    return inside(first) && inside(second) && (!endpoint(first) || !endpoint(second))
  }
  if (second) return false
  const length = dx*dx+dy*dy
  const p = dx*x+dy*y, q = p+dx*ux+dy*uy
  return (p < q ? q > 0n && p < length : p > 0n && q < length)
}

function intersects(a,b) {
  if (a.arc && b.arc) return extra(a.arc,b.arc)
  if (a.arc) return lineArc(b.line,a.arc)
  if (b.arc) return lineArc(a.line,b.arc)
  return lineLine(a.line,b.line)
}

function contacts(contours, mixed, all = false) {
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
  const edges = [], hits = []
  for (const [ring,{vertices}] of contours.entries()) {
    const p = vertices.map(({point:[x,y],bulge}) => [lift(x),lift(y),bulge])
    for (let i=0;i<p.length;i++) {
      const a = p.at(i-1), b = p[i], c = p[(i+1)%p.length]
      if (!mixed || b[2]) edges.push({id:[ring,i],arc:support(b,c)})
      if (all) {
        if (!b[2]) edges.push({id:[ring,i],line:{x:b[0],y:b[1],X:c[0],Y:c[1]}})
        continue
      }
      if (!mixed || Boolean(a[2]) === Boolean(b[2])) continue
      const arc = a[2] ? support(a,b) : support(b,c)
      const lineEnd = a[2] ? c : a
      const x = lineEnd[0]-b[0], y = lineEnd[1]-b[1]
      const num = 2n*(x*(arc.u-b[0]*arc.w)+y*(arc.v-b[1]*arc.w))
      const den = arc.w*(x*x+y*y)
      if (num>0n && num<=den && side(arc,b[0]*den+num*x,b[1]*den+num*y,den)<=0n) {
        hits.push([[ring,(i+p.length-1)%p.length],[ring,i]])
      }
    }
  }
  for (let i=0;i<edges.length;i++) for (let j=0;j<i;j++) {
    if (intersects(edges[j], edges[i])) hits.push([edges[j].id,edges[i].id])
  }
  return hits
}
