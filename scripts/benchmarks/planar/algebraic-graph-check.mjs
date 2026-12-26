// Independent offline checks of a directed algebraic boundary graph.
// checkGraph verifies source simplicity, incidence, direction and loop
// integrity. checkCells also certifies output simplicity and cell winding.
function requireThat(ok, why) {
  if (!ok) throw new Error(why)
}

function dyadic(value) {
  requireThat(Number.isFinite(value), 'non-finite input')
  if (value === 0) return [0n, 0]
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, Math.abs(value))
  const bits = view.getBigUint64(0)
  const e = Number(bits >> 52n)
  const mantissa = (bits & ((1n << 52n) - 1n)) + (e ? 1n << 52n : 0n)
  return [value < 0 ? -mantissa : mantissa, Math.max(1, e) - 1075]
}

// Native full circles are split at the exact horizontal extrema. For
// example, 1e9 +/- 2^-30 would be indistinguishable in binary64.
function circleRows(value) {
  requireThat(value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length===3 && Object.hasOwn(value,'center') &&
    Object.hasOwn(value,'radius') && Object.hasOwn(value,'clockwise'),'invalid circle')
  const {center,radius,clockwise}=value
  requireThat(Array.isArray(center) && center.length===3 && center[2]===0 &&
    Number.isFinite(center[0]) && Math.abs(center[0])<=1e9 &&
    Number.isFinite(center[1]) && Math.abs(center[1])<=1e9 &&
    Number.isFinite(radius) && radius>0 && radius<=1e9 &&
    typeof clockwise==='boolean','invalid circle')
  const [a,i]=dyadic(center[0]), [b,j]=dyadic(radius)
  const e=Math.min(i,j), x=a<<BigInt(i-e), r=b<<BigInt(j-e)
  const y=dyadic(center[1]), k=[clockwise?-1n:1n,0]
  return [{x:[x-r,e],y,k},{x:[x+r,e],y,k}]
}

function circleMatches(value,listed) {
  circleRows(listed)
  return listed.center[0]===value.center[0] && listed.center[1]===value.center[1] &&
    listed.radius===value.radius && listed.clockwise===value.clockwise
}

function integer(text) {
  requireThat(typeof text === 'string' && text.length <= 16384 && /^-?\d+$/.test(text), 'invalid integer')
  return BigInt(text)
}

const sign = x => x === 0n ? 0 : x > 0n ? 1 : -1
const square = x => x * x
const zero = ([a, b], r) => sign1(a, b, r) === 0

// Sign in Q(sqrt(r)), including perfect squares and r = 0.
function sign1(a, b, r) {
  if (!b || !r) return sign(a)
  if (!a || sign(a) === sign(b)) return sign(b)
  return sign(a) * sign(square(a) - square(b) * r)
}

// Sign of (a+b sqrt(r)) + (c+d sqrt(r)) sqrt(s). Squaring is
// performed only after resolving signs, even when the fields coincide.
function sign2(a, b, c, d, r, s) {
  const u = sign1(a, b, r)
  const v = s ? sign1(c, d, r) : 0
  if (!v || u === v) return u
  if (!u) return v
  return u * sign1(square(a) + r * square(b) - s * (square(c) + r * square(d)),
    2n * (a * b - s * c * d), r)
}

function compare(p, q) {
  const axis = (a, b, c, d) => sign2(a * q.w - c * p.w, b * q.w, -d * p.w, 0n, p.r, q.r)
  return axis(p.x, p.u, q.x, q.u) || axis(p.y, p.v, q.y, q.v)
}

function distance(p, a) {
  const x = p.x - a.x * p.w
  const y = p.y - a.y * p.w
  return [square(x) + square(y) + p.r * (square(p.u) + square(p.v)), 2n * (x * p.u + y * p.v)]
}

// |AP|^2 / |BP|^2 increases strictly from zero to infinity on a line
// and on every directed arc of sweep 0 < theta < 2 pi. The chord ratio
// is sin(t theta/2) / sin((1-t) theta/2), whose derivative is positive.
function order(p, q, { a, b, dx, dy, Q }) {
  // On a line one nonconstant axis is already an exact parameter.
  if (!Q) {
    const [z,u,d]=dx ? ['x','u',dx] : ['y','v',dy]
    return sign(d)*sign2(p[z]*q.w-q[z]*p.w,p[u]*q.w,-q[u]*p.w,0n,p.r,q.r)
  }
  const [i, j] = distance(p, a)
  const [k, l] = distance(p, b)
  const [m, n] = distance(q, a)
  const [o, t] = distance(q, b)
  return sign2(i * o - k * m, j * o - l * m, i * t - k * n, j * t - l * n, p.r, q.r)
}

function support(a, b) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  requireThat(dx || dy, 'zero input chord')
  const [m, e] = a.k
  const h = m << BigInt(Math.max(0, e))
  const g = 1n << BigInt(Math.max(0, -e))
  // Circle through A, B with bulge h/g. Its homogeneous equation
  // Q(x²+y²) + Xx + Yy + C = 0 also specializes to a line for h=0.
  const Q = 2n * h * g
  const X = (g * g - h * h) * dy - Q * (a.x + b.x)
  const Y = (h * h - g * g) * dx - Q * (a.y + b.y)
  const C = -Q * (square(a.x) + square(a.y)) - X * a.x - Y * a.y
  return { a, b, dx, dy, Q, X, Y, C }
}

function sameSupport(f, g) {
  const k = f.Q ? 'Q' : f.X ? 'X' : 'Y'
  return g[k] !== 0n && ['Q', 'X', 'Y', 'C'].every(i => f[i] * g[k] === g[i] * f[k])
}

function onSpan(p, { a, b, dx, dy, Q, X, Y, C }) {
  const { x, y, u, v, r, w } = p
  const power = Q * (x*x + y*y + r*(u*u + v*v)) + w*(X*x + Y*y + C*w)
  const radical = 2n * Q * (x*u + y*v) + w*(X*u + Y*v)
  if (sign1(power, radical, r)) return false
  if (Q) {
    const side = sign1(dx * (y - a.y*w) - dy * (x - a.x*w), dx*v - dy*u, r)
    return side * sign(Q) <= 0
  }
  const axis = dx ? 'x' : 'y'
  const coeff = dx ? u : v
  return sign1(p[axis] - a[axis]*w, coeff, r) * sign1(p[axis] - b[axis]*w, coeff, r) <= 0
}

function validateVertex(p, sources) {
  let first
  for (const s of sources) {
    if (!onSpan(p, s)) continue
    if (zero(distance(p, s.a), p.r) || zero(distance(p, s.b), p.r)) return
    if (first && !sameSupport(first, s)) return
    first ??= s
  }
  throw new Error('unexpected vertex')
}

function index(i, array) {
  requireThat(Number.isSafeInteger(i) && i >= 0 && i < array.length, 'invalid index')
  return array[i]
}

export function checkGraph(request, graph) {
  return inspectGraph(request,graph)
}

function inspectGraph(request, graph, region) {
  const { operation, contours } = request
  const { exponent, points, edges, loops } = graph
  if (!region?.evaluate)
    requireThat(['union', 'intersection', 'difference'].includes(operation) || (region && operation==='xor'), 'invalid operation')
  requireThat(Number.isInteger(exponent) && Math.abs(exponent) <= 4096, 'invalid exponent')
  requireThat(Array.isArray(contours) && (region || contours.length === 2), 'expected two rings')
  requireThat(Array.isArray(points) && points.length <= 8192 && Array.isArray(edges) &&
    edges.length <= 8192 && Array.isArray(loops) && loops.length <= 4096, 'invalid graph or budget exceeded')
  let base = exponent
  const input = Array.from(contours, rows => {
    if (region && !Array.isArray(rows)) {
      const pair=circleRows(rows)
      base=Math.min(base,pair[0].x[1],pair[0].y[1])
      return pair
    }
    requireThat(Array.isArray(rows) && rows.length >= 2 && rows.length <= 512, 'invalid ring')
    return Array.from(rows, row => {
      requireThat(Array.isArray(row) && row.length === 3, 'expected x, y, bulge')
      const [x, y, k] = Array.from(row, dyadic)
      requireThat(Math.abs(row[0])<=1e9 && Math.abs(row[1])<=1e9 && Math.abs(row[2])<=1e6,'input out of range')
      base = Math.min(base, x[1], y[1])
      return { x, y, k }
    })
  })
  const coord = ([m, e]) => m << BigInt(e - base)
  const indexed = input.map((rows, ring) => {
    const raw = rows.map(({ x, y, k }) => ({ x: coord(x), y: coord(y), k }))
    return raw.map((a, i) => {
      const b=raw[(i+1)%raw.length]
      if (region && a.x===b.x && a.y===b.y && a.k[0]===0n) return null
      return {...support(a,b),ring}
    })
  })
  const rings = indexed.map(path=>path.filter(Boolean))
  const sources = rings.flat()
  requireThat(sources.length<=(region?.evaluate ? 1024 : 320),'source edge budget exceeded')
  if (!region) inputTopology(rings)
  requireThat(points.length * sources.length <= 2_000_000, 'vertex check budget exceeded')
  const scaled = text => integer(text) << BigInt(exponent - base)
  const nodes = Array.from(points, ({ x, y, u, v, r, w }) => {
    const node = { x: scaled(x), y: scaled(y), u: scaled(u), v: scaled(v), r: integer(r), w: integer(w) }
    requireThat(node.r >= 0n && node.w > 0n, 'invalid radical or denominator')
    validateVertex(node, sources)
    return node
  })
  const sorted = [...nodes].sort(compare)
  for (let i = 1; i < sorted.length; ++i)
    requireThat(compare(sorted[i - 1], sorted[i]) !== 0, 'duplicate algebraic point')

  const seen = new Map()
  const references = new Set()
  const pieces = []
  for (const { from, to, ring, index: i, reverse } of edges) {
    const a = index(from, nodes)
    const b = index(to, nodes)
    const s = index(i, index(ring, indexed))
    requireThat(s, 'edge references zero-length source')
    requireThat(from !== to && typeof reverse === 'boolean', 'invalid edge')
    requireThat(onSpan(a, s) && onSpan(b, s), 'off source span')
    requireThat(order(a, b, s) === (reverse ? 1 : -1), 'wrong direction')
    const key = Math.min(from, to) + ',' + Math.max(from, to)
    const side = sign(s.Q) * (reverse ? -1 : 1) * (from < to ? 1 : -1)
    const prior = seen.get(key) ?? []
    requireThat(!prior.some(t => t.side === side && sameSupport(t.s, s)), 'duplicate span')
    prior.push({ side, s })
    seen.set(key, prior)
    references.add(from)
    references.add(to)
    pieces.push({ a, b, s })
  }

  requireThat(references.size === nodes.length, 'unreferenced point')
  // Two connected subspans of the same support overlap in their interiors
  // iff they are identical, or an endpoint lies strictly within the other.
  // Complementary circular arcs with the same endpoints are distinct.
  const contains = (p, {a, b, s}) => p !== a && p !== b && onSpan(p, s) &&
    order(a, p, s) * order(p, b, s) > 0
  const groups = new Map()
  let pairs = 0
  for (const piece of pieces) {
    const list = groups.get(piece.s) ?? []
    const { a, b, s } = piece
    for (const [support, group] of groups) {
      if (support !== s && !sameSupport(support, s)) continue
      pairs += group.length
      requireThat(pairs <= 1_000_000, 'overlap check budget exceeded')
      for (const other of group)
        requireThat(!contains(a, other) && !contains(b, other) &&
          !contains(other.a, piece) && !contains(other.b, piece), 'overlapping spans')
    }
    list.push(piece)
    groups.set(s, list)
  }

  const used = new Set()
  for (const loop of loops) {
    requireThat(Array.isArray(loop) && loop.length >= 2 && loop.length <= edges.length, 'invalid loop')
    const visited = new Set()
    const start = index(loop[0], edges).from
    let cursor = start
    for (const id of loop) {
      const edge = index(id, edges)
      requireThat(!used.has(id), 'reused edge')
      used.add(id)
      requireThat(edge.from === cursor, 'disconnected loop')
      requireThat(!visited.has(cursor), 'repeated node')
      visited.add(cursor)
      cursor = edge.to
    }
    requireThat(cursor === start, 'open loop')
  }
  requireThat(used.size === edges.length, 'unused edge')
  return {rings,pieces}
}

// Independent completeness check. Eliminate y from pairs of implicit
// supports. All order changes project to roots of polynomials of degree
// at most two. Extra roots outside a trimmed span merely add slabs.
const scalar = (a,b=0n,r=0n,w=1n) => w<0n ? {a:-a,b:-b,r,w:-w} : {a,b,r,w}
const cmp = (p,q) => sign2(p.a*q.w-q.a*p.w,p.b*q.w,-q.b*p.w,0n,p.r,q.r)
function roots(a,b,c) {
  if (!a) return b ? [scalar(-c,0n,0n,b)] : []
  const d=b*b-4n*a*c
  if (d<0n) return []
  if (!d) return [scalar(-b,0n,0n,2n*a)]
  return [scalar(-b,1n,d,2n*a),scalar(-b,-1n,d,2n*a)]
}

function changes(e,f) {
  if (!e.Q && f.Q) return changes(f,e)
  if (!e.Q) return roots(0n,e.X*f.Y-f.X*e.Y,e.C*f.Y-f.C*e.Y)
  const x=f.X*e.Q-e.X*f.Q, y=f.Y*e.Q-e.Y*f.Q, c=f.C*e.Q-e.C*f.Q
  if (!y) return roots(0n,x,c)
  return roots(e.Q*(y*y+x*x),2n*e.Q*x*c+e.X*y*y-e.Y*x*y,
    e.Q*c*c-e.Y*c*y+e.C*y*y)
}

// Recover full intersection coordinates, not only their projections.
// For circles the linear equation is the radical axis. When it is
// vertical, a single projected root may hide two distinct contacts.
function contacts(e,f) {
  if (!e.Q && f.Q) return contacts(f,e)
  const xs=changes(e,f)
  if (!xs.length) return []
  if (!e.Q) {
    const line=e.Y ? e : f
    const {a,w}=xs[0], s=line.Y<0n ? -1n : 1n
    return [{x:a*line.Y*s,y:-(line.X*a+line.C*w)*s,u:0n,v:0n,r:0n,w:w*line.Y*s}]
  }
  const x=f.X*e.Q-e.X*f.Q, y=f.Y*e.Q-e.Y*f.Q, c=f.C*e.Q-e.C*f.Q
  if (!y) {
    const {a,w}=xs[0]
    return roots(e.Q*w*w,e.Y*w*w,e.Q*a*a+e.X*a*w+e.C*w*w).map(t=>({
      x:a*t.w,y:t.a*w,u:0n,v:t.b*w,r:t.r,w:w*t.w,
    }))
  }
  const s=y<0n ? -1n : 1n
  return xs.map(t=>({
    x:t.a*y*s,y:-(x*t.a+c*t.w)*s,u:t.b*y*s,v:-x*t.b*s,r:t.r,w:y*t.w*s,
  }))
}

function inputTopology(rings) {
  const vertex=({x,y})=>({x,y,u:0n,v:0n,r:0n,w:1n})
  const endpoint=(p,s)=>!compare(p,vertex(s.a)) || !compare(p,vertex(s.b))
  const strict=(p,s)=>onSpan(p,s) && !endpoint(p,s)
  for (const ring of rings) {
    const keys=new Set(ring.map(({a})=>a.x+','+a.y))
    requireThat(keys.size===ring.length,'repeated input vertex')
    for (const [i,e] of ring.entries()) for (let j=0;j<i;j++) {
      const f=ring[j]
      if (sameSupport(e,f)) {
        const a=vertex(e.a), b=vertex(e.b)
        const coincident=endpoint(a,f) && endpoint(b,f) &&
          sign(e.Q)===(compare(a,vertex(f.a)) ? -1 : 1)*sign(f.Q)
        requireThat(!coincident && !strict(a,f) && !strict(b,f) &&
          !strict(vertex(f.a),e) && !strict(vertex(f.b),e),'overlapping input spans')
        continue
      }
      for (const p of contacts(e,f)) {
        if (onSpan(p,e) && onSpan(p,f))
          requireThat(endpoint(p,e) && endpoint(p,f),'non-simple input')
      }
    }
  }
}

// Equal supports have passed the interval overlap tests. Region inputs
// can self-intersect, so the output also needs same-source-ring tests.
// Reject hidden pinches within a loop. Separate loops may touch.
// Sweep coverage alone cannot distinguish four interior components from
// an exterior and a touching hole assembled from exactly the same edges.
// Rebuild the local order with the implicit gradient. The comparison uses
// one common contact representation even for differently encoded radicals.
function bearing(ray,p) {
  const {Q,X,Y,C}=ray.s, k=ray.direction
  const x=-k*(2n*Q*p.y+Y*p.w), y=k*(2n*Q*p.x+X*p.w)
  const u=-k*2n*Q*p.v, v=k*2n*Q*p.u
  const sx=sign1(x,u,p.r), sy=sign1(y,v,p.r)
  requireThat(sx || sy,'zero boundary tangent')
  return {...ray,x,y,u,v,r:p.r,half:Number(sx<0 || (!sx && sy>0)),
    curvature:k*Q,norm:X*X+Y*Y-4n*Q*C}
}

function radialOrder(a,b) {
  if (a.half!==b.half) return a.half-b.half
  const turn=sign1(a.x*b.y-a.y*b.x+a.r*(a.u*b.v-a.v*b.u),
    a.x*b.v+a.u*b.y-a.y*b.u-a.v*b.x,a.r)
  if (turn) return -turn
  // On an infinitesimal circle about a tangency the order is increasing
  // signed curvature. Compare signed 2Q/sqrt(X²+Y²-4QC) without division.
  const x=a.curvature, y=b.curvature
  return sign(x)-sign(y) || sign(x)*sign(x*x*b.norm-y*y*a.norm)
}

function leftFaces(parts) {
  // A contact omitted from both endpoint lists still cuts the local fan.
  // Introduce it temporarily, without requiring a serialization seam.
  const rays=[], labels=[]
  for (const {a,b,s,loop,extra} of parts) {
    const direction=order(a,b,s)<0 ? 1n : -1n
    if (extra.length) extra.sort((p,q)=>Number(direction)*order(p,q,s))
    let start=a
    for (const end of [...extra,b]) {
      if (!compare(start,end)) continue
      const id=labels.push(loop)-1
      rays.push({p:start,id,s,direction,incoming:false},
        {p:end,id,s,direction:-direction,incoming:true})
      start=end
    }
  }
  rays.sort((a,b)=>compare(a.p,b.p))
  const next=Array(labels.length).fill(-1)
  for (let i=0;i<rays.length;) {
    const p=rays[i].p
    const star=[]
    do { star.push(bearing(rays[i++],p)) } while (i<rays.length && !compare(p,rays[i].p))
    star.sort(radialOrder)
    for (let j=0;j<star.length;j++) {
      const t=star[j], prev=star[(j+star.length-1)%star.length]
      requireThat(t.incoming!==prev.incoming && radialOrder(t,prev),'invalid boundary fan')
      if (t.incoming) next[t.id]=prev.id
    }
  }
  // A face walk may legitimately split at a repeated vertex. Conversely
  // no single simple output loop can splice together distinct face walks.
  const seen=new Set(), assigned=new Map()
  for (let i=0;i<next.length;i++) {
    if (seen.has(i)) continue
    let j=i
    do {
      requireThat(j>=0 && !seen.has(j),'invalid boundary orbit')
      seen.add(j)
      const loop=labels[j]
      requireThat(!assigned.has(loop) || assigned.get(loop)===i,'loop joins distinct left faces')
      assigned.set(loop,i)
      j=next[j]
    } while (j!==i)
  }
}

function outputTopology(rings,pieces,loopOf,region) {
  const bySource=new Map()
  for (const [i,piece] of pieces.entries()) {
    const list=bySource.get(piece.s)??[]
    list.push({...piece,loop:loopOf[i],extra:[]})
    bySource.set(piece.s,list)
  }
  const incidents=(p,s)=>bySource.get(s).map(({a,b,loop,extra})=>({
    loop, extra, location: order(a,p,s)*order(p,b,s)
  })).filter(x=>x.location>=0)
  let budget=1_000_000
  const sources=Array.from(bySource.keys())
  for (const [i,e] of sources.entries()) for (let j=0;j<i;j++) {
    const f=sources[j]
    if ((!region && e.ring===f.ring) || sameSupport(e,f)) continue
    const points=contacts(e,f)
    for (const p of points) {
      if (!onSpan(p,e) || !onSpan(p,f)) continue
      budget-=bySource.get(e).length+bySource.get(f).length
      requireThat(budget>=0,'contact check budget exceeded')
      const left=incidents(p,e), right=incidents(p,f)
      if (!left.length || !right.length) continue
      for (const side of [left,right]) for (const u of side)
        if (u.location) u.extra.push(p)
      for (const u of left) for (const v of right) {
        if (u.loop===v.loop)
          requireThat(!u.location && !v.location,'non-simple output loop')
        else if (u.location && v.location)
          requireThat((e.Q || f.Q) && points.length===1,'crossed output loops')
      }
    }
  }
  leftFaces(Array.from(bySource.values()).flat())
}

// Integer bisection on the real axis with exact sign tests against
// both endpoints. No common representation of the two radicals needed.
function interior(l,h) {
  const bound = p => 1n+(abs(p.a)+abs(p.b)*(1n<<BigInt(Math.ceil(p.r.toString(2).length/2))))/p.w
  const abs = x => x<0n ? -x : x
  let low=-bound(l), high=bound(h), w=1n
  for (let i=0;i<32768;i++) {
    const mid=(low+high)>>1n, q=scalar(mid,0n,0n,w)
    if (cmp(q,l)<=0) low=mid
    else if (cmp(q,h)>=0) high=mid
    else return q
    if (high-low<2n) { low*=2n; high*=2n; w*=2n }
  }
  throw new Error('oracle isolation budget')
}

// The large path still visits every open cell. Endpoints and circle
// extrema delimit continuous x-monotone branches. Their vertical order
// can change only at actual contacts of the two trimmed input curves.
// Only the legacy API assumes simple inputs. In region mode include
// every isolated contact, even within a ring. Overlap ends are vertices.
function criticalPair(xs,e,f,region) {
  if (!region && e.ring===f.ring) return
  for (const p of contacts(e,f))
    if (onSpan(p,e) && onSpan(p,f)) xs.push(scalar(p.x,p.u,p.r,p.w))
}

// checkGraph has proved intervals on a common parent have disjoint
// interiors. The last lower endpoint before p is the sole candidate.
// Keep the original directed endpoints when testing the candidate.
function candidates(list,p,s) {
  if (!list) return []
  if (list.length<=4) return list
  let left=0,right=list.length
  while(left<right) {
    const i=(left+right)>>1
    const d=order(list[i].lo,p,s)
    requireThat(d,'oracle met a vertex')
    if (d<0) left=i+1
    else right=i
  }
  return left ? [list[left-1]] : []
}

function sweep(rings,parts,op,holes,loopOf,region) {
  const owner=region?.owner??[0,1]
  const rule=region?.rule??['evenodd','evenodd']
  const filled=(w,i)=>rule[i]==='nonzero' ? w!==0 : w%2!==0
  const all=rings.flat(), xs=[], observed=new Set()
  const large=all.length>128
  for (const [i,s] of all.entries()) {
    const {Q,X,Y,C}=s
    xs.push(scalar(s.a.x))
    if (Q) xs.push(...roots(4n*Q*Q,4n*Q*X,4n*Q*C-Y*Y))
    for (let j=0;j<i;j++) {
      if (large) criticalPair(xs,s,all[j],region)
      else xs.push(...changes(s,all[j]))
    }
  }
  xs.sort(cmp)
  const attributed = new Map()
  for (const [id,part] of parts.entries()) {
    const list=attributed.get(part.s)??[]
    list.push({...part,loop:loopOf[id]})
    attributed.set(part.s,list)
  }
  if (large) for (const [s,list] of attributed) {
    if (list.length<=4) continue
    for (const part of list) part.lo=order(part.a,part.b,s)<0 ? part.a : part.b
    list.sort((a,b)=>order(a.lo,b.lo,s))
  }
  let slabs=0, budget=4_000_000
  for (let i=1;i<xs.length;i++) {
    if (!cmp(xs[i-1],xs[i])) continue
    budget-=all.length
    requireThat(budget>=0,'sweep work budget exceeded')
    const {a:x,w}=interior(xs[i-1],xs[i])
    const events=[]
    for (const s of all) {
      const {Q,X,Y,C}=s
      // A linear span projects exactly onto its endpoint interval.
      if (large && !Q && sign(x-s.a.x*w)===sign(x-s.b.x*w)) continue
      for (const y of roots(Q*w*w,Y*w*w,Q*x*x+X*x*w+C*w*w)) {
        const p={x:x*y.w,y:y.a*w,u:0n,v:y.b*w,r:y.r,w:w*y.w}
        if (!onSpan(p,s)) continue
        const delta=Q ? -sign1(2n*Q*p.y+Y*p.w,2n*Q*p.v,p.r) : sign(s.dx)
        requireThat(delta,'oracle met a vertical tangent')
        const output=[]
        const spans=large ? candidates(attributed.get(s),p,s) : attributed.get(s)??[]
        for (const {a,b,loop} of spans) {
          const from=order(a,p,s), to=order(p,b,s)
          requireThat(from && to,'oracle met a vertex')
          if (from===to) output.push({loop,delta:-from*delta})
        }
        events.push({y,operand:owner[s.ring],delta,output})
      }
    }
    events.sort((a,b)=>cmp(a.y,b.y))
    // Accumulate signed crossings for each operand. Coincident hits must
    // be applied as a group before interpreting the next open cell.
    const input=Array(rule.length).fill(0)
    let mask=0n
    let winding=0
    for (let j=0;j<events.length;) {
      const first=events[j]
      do {
        const e=events[j++]
        input[e.operand]+=e.delta
        if (region?.evaluate) {
          const bit=1n<<BigInt(e.operand)
          mask=filled(input[e.operand],e.operand) ? mask|bit : mask&~bit
        }
        for (const {loop,delta} of e.output) {
          if (!observed.has(loop)) requireThat(holes[loop]===(delta<0),'wrong hole orientation')
          observed.add(loop)
          winding+=delta
        }
      } while (j<events.length && !cmp(first.y,events[j].y))
      const truth=region?.evaluate ? region.evaluate(mask) : apply(op,filled(input[0],0),filled(input[1],1))
      requireThat(winding===Number(truth),'incorrect Boolean cell')
    }
    requireThat(!winding && !input.some(Boolean),'open section')
    slabs++
  }
  requireThat(observed.size===holes.length,'unseen loop')
  return slabs
}

export function checkCells(request,graph) {
  requireThat(request.operation===graph.operation && graph.schema==='kjdraw.algebraic-boundary.v1','operation or schema')
  return verifyCells(request,graph)
}

/** Exact region oracle for two independently filled collections of closed
 * source walks. Empty operands, self-crossings and retraced edges are legal.
 * Adjacent equal points still produce an undefined chord and are rejected.
 * Budgets are independent of the implementation being tested.
 */
export function checkRegionCells(request,graph) {
  requireThat(request.operation===graph.operation && graph.schema==='kjdraw.algebraic-region.v1','operation or schema')
  requireThat(Array.isArray(request.operands) && request.operands.length===2 &&
    Array.isArray(graph.operands) && graph.operands.length===2,'expected two operands')
  return verifyOperands(request,graph)
}

function apply(op,a,b) {
  return op==='union'?a||b:op==='difference'?a&&!b:op==='xor'?a!==b:a&&b
}

// Validate every reference, including unused steps. The input truth vector
// is a sufficient cache key: the program depends only on the open cell's
// operand membership, independent of which sweep or slab produced it.
function sequenceProgram(n,steps,reported) {
  requireThat(Array.isArray(steps) && steps.length>=1 && steps.length<=1024 &&
    Array.isArray(reported) && reported.length===steps.length,'invalid sequence length')
  const instructions=Array.from(steps,(step,i)=>{
    const {operation,left,right}=step
    const valid=j=>Number.isSafeInteger(j) && j>=0 && j<n+i
    requireThat(['union','intersection','difference','xor'].includes(operation) &&
      valid(left) && valid(right),'invalid sequence step')
    const same=s=>s && !Array.isArray(s) && Object.keys(s).length===3 &&
      s.operation===operation && s.left===left && s.right===right
    requireThat(same(step) && same(reported[i]),'step mismatch')
    return {operation,left,right}
  })
  const cache=new Map()
  const values=Array(n+instructions.length)
  let budget=32_000_000
  return mask=>{
    if (cache.has(mask)) return cache.get(mask)
    budget-=values.length
    requireThat(budget>=0,'sequence evaluation budget exceeded')
    for (let i=0;i<n;i++) values[i]=!!(mask & (1n<<BigInt(i)))
    for (let i=0;i<instructions.length;i++) {
      const {operation,left,right}=instructions[i]
      values[n+i]=apply(operation,values[left],values[right])
    }
    const result=values.at(-1)
    if (cache.size<65536) cache.set(mask,result)
    return result
  }
}

/** Evaluate the final Boolean result of a topologically ordered program.
 * No step consumes the rounded geometry of another step. The two sweeps
 * share the same truth cache. A failed work bound is never a pass.
 */
export function checkSequenceCells(request,graph) {
  requireThat(graph.schema==='kjdraw.algebraic-sequence.v1' &&
    !Object.hasOwn(graph,'operation') && !Object.hasOwn(request,'operation'),'operation or schema')
  const n=request.operands?.length
  requireThat(Array.isArray(request.operands) && n>=1 && n<=256 &&
    Array.isArray(graph.operands) && graph.operands.length===n,'invalid sequence operands')
  return verifyOperands(request,graph,sequenceProgram(n,request.steps,graph.steps))
}

function verifyOperands(request,graph,evaluate) {
  const contours=[], owner=[], rule=[]
  let count=0
  for (const [i,{fillRule,contours:rows}] of request.operands.entries()) {
    requireThat(fillRule==='evenodd' || fillRule==='nonzero','invalid fill rule')
    requireThat(Array.isArray(rows) && rows.length<=(evaluate ? 512 : 160),'operand ring budget exceeded')
    const metadata=graph.operands[i]
    requireThat(metadata?.fillRule===fillRule && metadata.count===rows.length,'operand mismatch')
    rule.push(fillRule)
    for (const ring of rows) {
      count+=Array.isArray(ring) ? ring.length : 2
      requireThat(count<=(evaluate ? 1024 : 320),'source edge budget exceeded')
      contours.push(ring)
      owner.push(i)
    }
  }
  return verifyCells({operation:request.operation,contours},graph,{owner,rule,evaluate})
}

function verifyCells(request,graph,region) {
  requireThat(Array.isArray(graph.holes) && graph.holes.length===graph.loops.length,'hole metadata')
  const {rings,pieces}=inspectGraph(request,graph,region)
  requireThat(Array.isArray(graph.sources) && graph.sources.length===request.contours.length && request.contours.every((r,i)=>{
    const s=graph.sources[i]
    if (region && !Array.isArray(r)) return circleMatches(r,s)
    return s.closed===true && Array.isArray(s.vertices) && s.vertices.length===r.length && r.every(([x,y,k],j)=>{
      const {point,bulge}=s.vertices[j]
      return Array.isArray(point) && point.length===3 && point[0]===x && point[1]===y && point[2]===0 && bulge===k
    })
  }),'source mismatch')
  const loopOf=[]
  graph.loops.forEach((loop,i)=>loop.forEach(id=>{loopOf[id]=i}))
  outputTopology(rings,pieces,loopOf,region)
  const args=[request.operation,graph.holes,loopOf,region]
  const x=sweep(rings,pieces,...args)
  // A second sweep also observes every vertical segment directly.
  const rotate=p=>({...p,x:p.y,y:-p.x,u:p.v,v:-p.u})
  const rotated=new Map()
  const other=rings.map(ring=>ring.map(s=>{
    const t={...support(rotate(s.a),rotate(s.b)),ring:s.ring}
    rotated.set(s,t)
    return t
  }))
  const y=sweep(other,pieces.map(({a,b,s})=>({a:rotate(a),b:rotate(b),s:rotated.get(s)})),...args)
  return {x,y}
}

// The two signed roots of a transverse crossing must both survive
// in a regularized Boolean, even if binary64 identifies their images.
export function checkRoots(graph,witness) {
  const power=BigInt(graph.exponent)
  const num=1n<<(power>0n?power:0n), den=1n<<(power<0n?-power:0n)
  const matches=new Set()
  for (const direction of [-1n,1n]) {
    const expected={x:BigInt(witness.base[0]),y:BigInt(witness.base[1]),
      u:direction*BigInt(witness.root[0]),v:direction*BigInt(witness.root[1]),
      r:BigInt(witness.radicand),w:BigInt(witness.denominator)}
    const i=graph.points.findIndex(p=>compare(expected,{
      x:BigInt(p.x)*num,y:BigInt(p.y)*num,u:BigInt(p.u)*num,v:BigInt(p.v)*num,
      r:BigInt(p.r),w:BigInt(p.w)*den,
    })===0)
    requireThat(i>=0,'missing transverse root')
    matches.add(i)
  }
  requireThat(matches.size===2,'merged distinct roots')
}

// Internal helpers for the offline network oracle. No production dependency.
export const algebraicMath=Object.freeze({
  requireThat,dyadic,integer,sign,sign1,compare,order,support,sameSupport,
  onSpan,validateVertex,index,scalar,cmp,roots,contacts,interior,circleRows,circleMatches,
})
