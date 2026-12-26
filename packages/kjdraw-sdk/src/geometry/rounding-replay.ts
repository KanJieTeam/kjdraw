import type { KJAlgebraicBoundary } from './algebraic-boundary.js'
import type { KJPlanarContour } from '../planar-contours.js'
import { checkLinearCells } from './rounding-cells.js'
import { dyadic } from './planar-certificate.js'

type Point = readonly [bigint,bigint]
type Polynomial = readonly [bigint,bigint,bigint]
const abs = (n: bigint) => n < 0n ? -n : n
const sign = (n: bigint) => n < 0n ? -1 : n > 0n ? 1 : 0
const diff = (a: Point,b: Point): Point => [a[0]-b[0],a[1]-b[1]]
const det = (a: Point,b: Point) => a[0]*b[1]-a[1]*b[0]
const dot = (a: Point,b: Point) => a[0]*b[0]+a[1]*b[1]
const equal = (a: Point,b: Point) => a[0] === b[0] && a[1] === b[1]
const refuse = (reason: string) => ({status: 'refused',reason} as const)

function gcd(a: bigint,b: bigint) {
  a = abs(a)
  while (b) [a,b] = [b,a%b]
  return a
}
function bound(n: bigint,d: bigint) {
  const divisor = gcd(n,d)
  return {n: String(n/divisor),d: String(d/divisor)}
}

// Exact sign of x + y sqrt(r), with r >= 0.
function radicalSign(x: bigint,y: bigint,r: bigint) {
  if (!r || !y) return sign(x)
  if (!x || sign(x) === sign(y)) return sign(y)
  return sign(x)*sign(x*x-y*y*r)
}

// The search restricts a Bernstein quadratic. Replay checks the real
// roots of the orientation polynomial on the closed motion interval.
// At a root, contact requires (A-P) dot (B-P) <= 0 as well.
function contact([a,b,c]: Polynomial, [d,e,f]: Polynomial) {
  if (!b && !c) {
    if (a) return false
    // Collinear throughout. Check both ends and any interior minimum.
    return d <= 0n || d+e+f <= 0n || (e < 0n && e+2n*f > 0n && 4n*d*f <= e*e)
  }
  if (!c) {
    if (b < 0n) { a = -a; b = -b }
    return a <= 0n && -a <= b && d*b*b-e*a*b+f*a*a <= 0n
  }
  if (c < 0n) { a = -a; b = -b; c = -c }
  const r = b*b-4n*a*c
  if (r < 0n) return false
  const m = 2n*c
  for (const s of [-1n,1n]) {
    // t = (-b + s sqrt(r))/m. Multiply the dot product by m^2.
    if (radicalSign(-b,s,r) < 0 || radicalSign(-b-m,s,r) > 0) continue
    if (radicalSign(d*m*m-e*m*b+f*(b*b+r),s*(e*m-2n*f*b),r) <= 0) return true
  }
  return false
}

/** Replay primitive for a validated initial embedding with a fixed vertex
 * correspondence. All coordinates are integers on the same grid. */
export function checkReplayMotion(p: readonly Point[],q: readonly Point[],
  edges: readonly {from: number; to: number}[]) {
  return motionConflict(p,q,edges) === undefined
}

function motionConflict(p: readonly Point[],q: readonly Point[],
  edges: readonly {from: number; to: number}[]): number[] | undefined {
  const delta = q.map((x,i) => diff(x,p[i]!))
  function polynomial(i: number,j: number,k: number, product: typeof det): Polynomial {
    const u = diff(p[j]!,p[i]!), v = diff(p[k]!,p[i]!)
    const a = diff(delta[j]!,delta[i]!), b = diff(delta[k]!,delta[i]!)
    return [product(u,v),product(u,b)+product(a,v),product(a,b)]
  }
  const incident = p.map((): number[] => [])
  for (const {from,to} of edges) {
    incident[from]!.push(to)
    incident[to]!.push(from)
  }
  for (const [i,row] of incident.entries()) {
    // No two graph vertices may coincide, even momentarily.
    for (let j=0; j<i; j++) if (contact([0n,0n,0n],polynomial(i,j,j,dot))) return [i,j]
    for (const [j,u] of row.entries()) for (let k=0; k<j; k++) {
      const turn = polynomial(i,u,row[k]!,det)
      if (turn.some(Boolean) && contact(turn,[0n,0n,0n])) return [i,u,row[k]!]
    }
    // A first contact between initially disjoint edges contains an endpoint.
    for (const {from,to} of edges) {
      if (from === i || to === i) continue
      if (contact(polynomial(i,from,to,det),polynomial(i,from,to,dot))) return [i,from,to]
    }
  }
}

// The four triangles obtained by omitting one corner at a time from
// A,B,B',A' give the same bound as integrating the absolute corner
// Jacobians. Their doubled areas sum to four times the area upper bound.
function report(graph: KJAlgebraicBoundary, p: Point[], q: Point[], scale: bigint) {
  let sum = 0n, largest = 0n, area = 0n
  for (const [i,x] of p.entries()) {
    const [u,v] = diff(x,q[i]!)
    const cost = abs(u)+abs(v)
    sum += cost
    if (cost > largest) largest = cost
  }
  for (const {from,to} of graph.edges) {
    const strip = [p[from]!,p[to]!,q[to]!,q[from]!]
    for (const [i,x] of strip.entries()) {
      area += abs(det(diff(strip[(i+1)%4]!,x),diff(strip[(i+2)%4]!,x)))
    }
  }
  return {
    status: 'verified_checked' as const,
    cumulativeDistanceUpper: bound(sum,scale),
    maxDistanceUpper: bound(largest,scale),
    symmetricDifferenceUpper: bound(area,4n*scale*scale),
  }
}

// An observed float brackets x iff predecessor < x < successor. Inspect
// neighboring bit patterns directly, including zero and binade boundaries.
function neighbors(x: number) {
  if (x === 0) return [-Number.MIN_VALUE,Number.MIN_VALUE] as const
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0,x)
  const bits = view.getBigUint64(0), step = x < 0 ? -1n : 1n
  view.setBigUint64(0,bits-step)
  const lower = view.getFloat64(0)
  view.setBigUint64(0,bits+step)
  return [lower,view.getFloat64(0)] as const
}

/** Internal independent replay from a freshly constructed source graph.
 * Never uses the search choices, graph ordering as a file ordering, or
 * reported bounds. Input objects have already passed SDK data validation. */
export function checkRoundingReplay(graph: KJAlgebraicBoundary, contours: readonly KJPlanarContour[],
  tolerance: number, budget: 'boundary' | 'cumulative') {
  const {points,edges,loops,exponent} = graph
  if (points.length > 64 || edges.length > 128 || !Number.isInteger(exponent) || exponent < -1074 || exponent > 0 ||
      !Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1e-2 ||
      (budget !== 'boundary' && budget !== 'cumulative')) return refuse('replay-budget')
  if (!Array.isArray(contours) || contours.length !== loops.length) return refuse('ring-count')
  let power = Math.min(exponent,dyadic(tolerance)[1]), total = 0
  for (const ring of [...graph.sources,...contours]) {
    if (ring?.closed !== true || !Array.isArray(ring.vertices) || ring.vertices.length < 3 ||
        (total += ring.vertices.length) > 192) return refuse('ring-shape')
    for (const v of ring.vertices) {
      if (!Array.isArray(v?.point) || v.point.length !== 3 || v.point[2] !== 0 ||
          (v.bulge !== undefined && v.bulge !== 0)) return refuse('straight-xy')
      for (const x of v.point) {
        if (!Number.isFinite(x) || Math.abs(x) > 1e9) return refuse('coordinate')
        power = Math.min(power,dyadic(x)[1])
      }
    }
  }
  let denominator = 1n
  for (const p of points) {
    const w = BigInt(p.w)
    if (BigInt(p.u) || BigInt(p.v) || w <= 0n) return refuse('rational-points-required')
    for (const x of [p.x,p.y]) {
      const divisor = w/gcd(BigInt(x),w)
      denominator *= divisor/gcd(denominator,divisor)
      if (denominator.toString(2).length > 4096) return refuse('denominator-budget')
    }
  }
  const scale = denominator << BigInt(-power)
  const lift = (x: number) => {
    const [m,e] = dyadic(x)
    return (m*denominator) << BigInt(e-power)
  }
  const unit = denominator << BigInt(exponent-power)
  const p = points.map(({x,y,w}): Point => [BigInt(x)*unit/BigInt(w),BigInt(y)*unit/BigInt(w)])
  if (!checkLinearCells(graph,p,lift)) return refuse('source-cells')

  const within = (x: number) => {
    const [lower,upper] = neighbors(x)
    const lo = dyadic(lower), hi = dyadic(upper)
    // Shift the source as well if a neighbor is finer than the common grid.
    const k = Math.min(power,lo[1],hi[1])
    const left = lo[0]*denominator << BigInt(lo[1]-k)
    const right = hi[0]*denominator << BigInt(hi[1]-k)
    return (value: bigint) => {
      const n = value << BigInt(power-k)
      return left < n && n < right
    }
  }
  const actual = contours.map((ring: KJPlanarContour) => ring.vertices.map(({point: [x,y]}) => {
    const horizontal = within(x), vertical = within(y)
    return {xy: [lift(x),lift(y)] as Point, fits: (a: Point) => horizontal(a[0]) && vertical(a[1])}
  }))
  // Resolve ring order and cyclic starts, with no orientation reversal.
  const rows = loops.map((loop,index) => {
    const ids = loop.map(id => edges[id]!.from)
    const options: {ring: number; target: Point[]}[] = []
    for (const [ring,vertices] of actual.entries()) {
      const input = contours[ring]!
      if (vertices.length !== ids.length || ('hole' in input && input.hole !== graph.holes[index])) continue
      for (let start=0; start<ids.length; start++) {
        const at = (i: number) => vertices[(i+start)%ids.length]!
        if (ids.every((id,i) => at(i).fits(p[id]!))) options.push({ring,target: ids.map((_,i) => at(i).xy)})
      }
    }
    return {ids,options}
  }).sort((a,b) => a.options.length-b.options.length)
  if (rows.some(row => !row.options.length)) return refuse('no-oriented-bracket-match')

  const limit = lift(tolerance)
  // Every assignment visits the rows in the same order. Charge each
  // graph vertex at its first occurrence, even when several rings meet.
  // Later occurrences must still agree exactly with the assigned point.
  const charged = new Map<number,{row: number; offset: number}>()
  const priced = rows.map(({ids,options},row) => {
    // An invalid motion within one simple cycle cannot be repaired by
    // matching another ring. Check competing rotations before multiplying
    // them across rings. Keep repeated vertex IDs for the joint check,
    // which also rechecks every turn and all contacts between cycles.
    const local = options.length > 1 && new Set(ids).size === ids.length
      ? {source: ids.map(id => p[id]!), edges: ids.map((_,from) => ({from,to:(from+1)%ids.length}))}
      : undefined
    const first = ids.map((id,offset) => {
      if (charged.has(id)) return false
      charged.set(id,{row,offset})
      return true
    })
    const choices = options.flatMap(({ring,target}) => {
      let cost = 0n
      for (const [j,id] of ids.entries()) {
        if (!first[j]) continue
        const [dx,dy] = diff(target[j]!,p[id]!)
        const distance = abs(dx)+abs(dy)
        if (distance > limit) return []
        cost += distance
      }
      if (local && !checkReplayMotion(local.source,target,local.edges)) return []
      return [{ring,target,cost}]
    })
    choices.sort((a,b) => a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : 0)
    return {ids,choices}
  })
  if (priced.some(row => !row.choices.length)) return refuse('unverified-replay')
  // A bijection uses each source cycle and each file ring once. Subtract
  // each row minimum, then each column minimum of the residual costs.
  // The sum is a lower bound even when rows compete for a cheap ring.
  // Every choice pays only its nonnegative residual during the search.
  let minimum = 0n
  const column = new Map<number,bigint>()
  for (const {choices} of priced) {
    const floor = choices[0]!.cost
    minimum += floor
    for (const {ring,cost} of choices) {
      const prior = column.get(ring)
      if (prior === undefined || cost-floor < prior) column.set(ring,cost-floor)
    }
  }
  if (column.size !== priced.length) return refuse('unverified-replay')
  for (const cost of column.values()) minimum += cost
  function residual(row: typeof priced[number], choice: typeof row.choices[number]) {
    return choice.cost-row.choices[0]!.cost-column.get(choice.ring)!
  }
  const used = new Set<number>()
  let result: ReturnType<typeof report> | undefined
  let steps = 8192, checks = 128, ambiguous = false
  // The initial graph never changes. A failed polynomial depends on at
  // most three destinations, even for contact between different rings.
  // To escape this contact at least one of those destinations must change.
  // The first row charging that vertex must pay at least the cheapest
  // residual for a different destination. Ignoring ring occupancy here
  // can only underestimate that cost. Fixed vertices need no alternative.
  function witness(id: number, xy: Point) {
    const {row,offset} = charged.get(id)!
    const source = priced[row]!
    let alternate: bigint | undefined
    for (const choice of source.choices) {
      if (equal(choice.target[offset]!,xy)) continue
      const price = residual(source,choice)
      if (alternate === undefined || price < alternate) alternate = price
    }
    return {id,xy,alternate,mask:1n << BigInt(row)}
  }
  const blocked: ReturnType<typeof witness>[][] = []
  function conflicts(assigned: Map<number,Point>, spent: bigint) {
    // Add independent lower bounds only for disjoint sets of still-free
    // rows. One rotation could otherwise resolve several contacts at once.
    let reserved = 0n, floor = spent
    return blocked.some(contact => {
      let least: bigint | undefined, rows = 0n
      for (const {id,xy,alternate,mask} of contact) {
        const actual = assigned.get(id)
        if (actual) {
          if (!equal(actual,xy)) return false
        } else if (alternate !== undefined) {
          rows |= mask
          if (least === undefined || alternate < least) least = alternate
        }
      }
      if (least === undefined) return true
      if (budget !== 'cumulative' || !least) return false
      if (reserved & rows) return spent+least > limit
      reserved |= rows
      floor += least
      return floor > limit
    })
  }
  function visit(i: number, assigned: Map<number,Point>, spent: bigint) {
    if (ambiguous || --steps < 0 || checks < 0) return
    if (blocked.length && conflicts(assigned,spent)) return
    const row = priced[i]
    if (row) {
      for (const choice of row.choices) {
        const {ring,target} = choice
        if (used.has(ring)) continue
        const bound = spent+residual(row,choice)
        if (budget === 'cumulative' && bound > limit) continue
        const next = new Map(assigned)
        let consistent = true
        for (const [j,id] of row.ids.entries()) {
          const prev = next.get(id)
          if (prev && !equal(prev,target[j]!)) { consistent = false; break }
          next.set(id,target[j]!)
        }
        if (!consistent) continue
        used.add(ring)
        visit(i+1,next,bound)
        used.delete(ring)
        if (ambiguous || steps < 0 || checks < 0) return
      }
      return
    }
    if (--checks < 0) return
    const q = p.map((_,j) => assigned.get(j)!)
    let sum = 0n
    for (const [j,x] of q.entries()) {
      const [dx,dy] = diff(x,p[j]!)
      const cost = abs(dx)+abs(dy)
      sum += cost
      if (cost > limit || (budget === 'cumulative' && sum > limit)) return
    }
    const failure = motionConflict(p,q,edges)
    if (failure) {
      blocked.push(failure.map(id => witness(id,q[id]!)))
      return
    }
    if (result) ambiguous = true
    else result = report(graph,p,q,scale)
  }
  visit(0,new Map(),minimum)
  if (steps < 0 || checks < 0) return refuse('replay-budget')
  if (ambiguous) return refuse('ambiguous-replay')
  return result ?? refuse('unverified-replay')
}
