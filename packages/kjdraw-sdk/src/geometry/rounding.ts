import type { KJAlgebraicBoundary } from './algebraic-boundary.js'
import type { KJPlanarContour, KJPlanarContourResult } from '../planar-contours.js'
import { dyadic } from './planar-certificate.js'
import { checkRoundingTopology } from './rounding-topology.js'
import { checkLinearCells } from './rounding-cells.js'
import { contractOuterLevels, fitOuterLevel, levelMappings } from './rounding-levels.js'

/** Nonnegative reduced fraction n/d, encoded without binary64 rounding. */
export interface KJPlanarRationalBound {
  readonly n: string
  readonly d: string
}

type Budget = 'cumulative' | 'boundary'
export type KJPlanarApproximation =
  | { readonly status: 'refused'; readonly reason: string }
  | {
    readonly status: 'verified_checked'
    readonly schema: 'kjdraw.planar-approximation.v1'
    readonly tolerance: number
    readonly budget: Budget
    readonly contours: readonly (KJPlanarContour & { readonly hole: boolean })[]
    /** Upper bound in drawing units on both directed boundary distances. */
    readonly maxDistanceUpper: KJPlanarRationalBound
    /** L1 displacement summed once per distinct vertex, in drawing units. */
    readonly cumulativeDistanceUpper: KJPlanarRationalBound
    /** Upper bound on filled symmetric difference, in squared drawing units. */
    readonly symmetricDifferenceUpper: KJPlanarRationalBound
    readonly checksPassed: readonly string[]
    readonly omitted: readonly string[]
  }

type Pair<T> = readonly [T,T]
type Point = Pair<bigint>
type Choice = { xy: Pair<number>; dest: Point; cost: bigint }
const prefixLimit = 131072
const motionLimit = 1_000_000
const abs = (x: bigint) => x < 0n ? -x : x
const sub = (a: Point, b: Point): Point => [a[0]-b[0],a[1]-b[1]]
const cross = (a: Point, b: Point) => a[0]*b[1] - a[1]*b[0]
const bits = (n: bigint) => n.toString(2).length
const refused = (reason: string) => ({ status: 'refused', reason } as const)
function gcd(a: bigint,b: bigint) {
  while (b) [a,b] = [b,a%b]
  return a
}
function ratio(n: bigint,d: bigint) {
  const h = gcd(n,d)
  return { n: String(n/h), d: String(d/h) }
}

// Use an integer grid with unit 2^-1074. No conversion of a large
// numerator or denominator to Number, even next to a binade boundary.
function grid(x: number) {
  const [m,e] = dyadic(x)
  return m << BigInt(e+1074)
}
function bracket(n: bigint,d: bigint) {
  const m = abs(n)/d
  const shift = BigInt(Math.max(0,bits(m)-53))
  const lower = (m >> shift) << shift
  const candidates = lower*d === abs(n) ? [lower] : [lower,lower+(1n << shift)]
  return candidates.map(value => {
    const k = Math.max(0,bits(value)-53)
    const x = Number(value >> BigInt(k))*2**(k-1074)
    return n < 0n && x ? -x : x
  }).filter(x => Math.abs(x) <= 1e9)
}

function choices(p: Point,d: bigint): Choice[] {
  const result: Choice[] = []
  for (const x of bracket(p[0],d)) for (const y of bracket(p[1],d)) {
    const dest: Point = [grid(x)*d,grid(y)*d]
    result.push({ xy: [x,y], dest, cost: abs(p[0]-dest[0])+abs(p[1]-dest[1]) })
  }
  return result.sort((a,b) => a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : 0)
}

function cycles(graph: KJAlgebraicBoundary, xy: readonly Pair<number>[]) {
  return graph.loops.map((loop,index) => ({
    closed: true as const, hole: graph.holes[index]!,
    vertices: loop.map(id => {
      const [x,y] = xy[graph.edges[id]!.from]!
      return {point: [x,y,0] as const, bulge: 0}
    }),
  }))
}

// All coordinates are integer multiples of 2^-1074. Include zero so that
// the origin itself must be representable, just like each local difference.
// If e is the farthest endpoint from o, a k-bit shift for |e-o| implies
// o = e mod 2^k. For each v the difference v-o then has at least
// min(k, trailingZeros(v-e)) zero bits, exactly that many if fewer than k.
// Its remaining significand fits in 53 bits precisely inside the intervals
// below. Each nonempty lattice interval supplies an exact origin without
// having to enumerate adjacent floating-point numbers.
function* feasibleOrigins(values: bigint[]) {
  const bound = grid(1e9)
  let lo = 0n, hi = 0n
  for (const v of values) {
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  const first = Math.max(0,bits((hi-lo+1n)/2n)-53)
  const last = bits(bound)-53
  for (const end of new Set([lo,hi])) {
    let left = hi-bound, right = lo+bound
    for (const v of [0n,...values]) {
      const d = abs(v-end)
      if (!d) continue
      const radius = ((d & -d) << 53n)-1n
      if (v-radius > left) left = v-radius
      if (v+radius < right) right = v+radius
    }
    if (left > right) continue
    for (let k=first; k<=last; k++) {
      const shift = BigInt(k), radius = (1n << (53n+shift))-1n
      const lower = hi-radius > left ? hi-radius : left
      const upper = lo+radius < right ? lo+radius : right
      // BigInt arithmetic right shift floors signed quotients.
      const a = -((end-lower) >> shift), b = (upper-end) >> shift
      if (a > b) continue
      const mid = (a+b) >> 1n
      for (const i of new Set([mid,a,b,mid+1n])) {
        if (i > b) continue
        const origin = end+(i << shift)
        const [x] = bracket(origin,1n)
        if (x !== undefined && grid(x) === origin) yield x
      }
    }
  }
}

// The straight native Boolean path may subtract its own bounding-box
// midpoint before construction. When this shift is exact for every input,
// ask if *any* binary64 value can be translated back to each required cut.
// Addition is monotone, so it suffices to try both neighbors of the exact
// difference. If native localization needs an alternate anchor, leave the
// candidate eligible. This guides construction only. Every result still
// needs an independent certificate against the original straight edges.
function reachableAtMidpoint(values: readonly number[], offset: number, coordinates: readonly number[]) {
  const mid = ((values[0]!-offset)+(values[values.length-1]!-offset))/2
  if (!mid || coordinates.every(x => (x-mid)+mid === x)) return true
  const shift = grid(mid)
  for (const value of values) {
    const x = value-offset
    if (grid(x-mid)+shift !== grid(x)) return true
  }
  return coordinates.every(x => (x-mid)+mid === x ||
    bracket(grid(x)-shift,1n).some(candidate => candidate+mid === x))
}

type VertexPoint = KJPlanarContour['vertices'][number]['point']
const liftPoint = ([x,y]: VertexPoint): Point => [grid(x),grid(y)]
function distanceSquared(p: Point, q: Point) {
  const [dx,dy] = sub(p,q)
  return dx*dx + dy*dy
}
function insideEdge(p: Point, a: Point, b: Point) {
  const axis = a[0] === b[0] ? 1 : 0
  return (p[axis]-a[axis])*(p[axis]-b[axis]) < 0n && cross(sub(b,a),sub(p,a)) === 0n
}

// Give the native solver an explicit vertex at a cut that would otherwise
// be lost during its internal shift. Only subdivide a straight edge at
// strictly interior, exactly collinear locations. Distinct incident loops
// can supply the same point. Preserve source winding and segment order.
export function splitLinearFrame(sources: readonly KJPlanarContour[], localContours: readonly KJPlanarContour[],
  tolerance = 0) {
  return subdivide(sources,localContours.flatMap(r => r.vertices.map(v => v.point)),grid(tolerance) ** 2n)
}

function subdivide(sources: readonly KJPlanarContour[], points: readonly VertexPoint[], minimum: bigint) {
  const cuts = new Map<string,{xy: Point; point: VertexPoint}>()
  for (const point of points) {
    const xy = liftPoint(point)
    cuts.set(xy.join(','),{xy,point})
  }
  return sources.map(ring => {
    const corners = ring.vertices.map(v => liftPoint(v.point))
    const vertices = ring.vertices.flatMap((vertex,index) => {
      const a = corners[index]!, b = corners[(index+1)%corners.length]!
      const edge = sub(b,a)
      const axis = edge[0] === 0n ? 1 : 0
      // Choose the same subset if the source winding is reversed. The
      // native reader rejects input segments no longer than tolerance.
      // Never drop a source vertex or change the exact output event list.
      const descending = edge[axis] < 0n
      const [first,last] = descending ? [b,a] : [a,b]
      const interior = []
      for (const {xy,point} of cuts.values()) {
        if (xy[axis] > first[axis] && xy[axis] < last[axis] && cross(edge,sub(xy,a)) === 0n)
          interior.push({xy,point})
      }
      interior.sort((p,q) => p.xy[axis] < q.xy[axis] ? -1 : p.xy[axis] > q.xy[axis] ? 1 : 0)
      let previous = first
      const inserted = []
      for (const {xy,point} of interior) {
        if (distanceSquared(previous,xy) <= minimum || distanceSquared(xy,last) <= minimum) continue
        inserted.push({point,bulge:0})
        previous = xy
      }
      return [vertex,...(descending ? inserted.reverse() : inserted)]
    })
    return {...ring,vertices}
  })
}

// A cut next to an existing corner can be too close to insert. A shorter
// parent segment improves the native interior probe without moving that
// corner. The proposed auxiliary point is accepted only if its binary64
// coordinates lie exactly inside the same line segment.
function probeDividers(sources: readonly KJPlanarContour[], points: Point[], minimum: bigint, reach: number) {
  const dividers: VertexPoint[] = []
  for (const source of sources) {
    const vertices = source.vertices.map(v => liftPoint(v.point))
    for (const [i,a] of vertices.entries()) {
      const b = vertices[(i+1)%vertices.length]!
      for (const p of points) {
        if (!insideEdge(p,a,b)) continue
        const forward = distanceSquared(p,a) < distanceSquared(p,b)
        const [near,far] = forward ? [a,b] : [b,a]
        if (distanceSquared(p,near) > minimum) continue
        if (reach > 0) {
          // A contact next to a true corner can be much closer than a
          // fixed fraction of the edge. Leave room for the contact and
          // a full input tolerance on each side of the new divider.
          const j = (i+1)%vertices.length
          const [x,y] = source.vertices[forward ? i : j]!.point
          const [u,v] = source.vertices[forward ? j : i]!.point
          const t = reach/Math.max(Math.abs(u-x),Math.abs(v-y))
          const cut: VertexPoint = [x+(u-x)*t,y+(v-y)*t,0]
          const xy = liftPoint(cut)
          if (insideEdge(xy,a,b) && distanceSquared(xy,near) > 4n*minimum && distanceSquared(xy,far) > minimum) {
            dividers.push(cut)
            continue
          }
        }
        for (let shift=8n; shift>=2n; shift--) {
          const at = (k: 0 | 1) => bracket(near[k]+((far[k]-near[k]) >> shift),1n)[0]
          const x = at(0), y = at(1)
          if (x === undefined || y === undefined) continue
          const xy: Point = [grid(x),grid(y)]
          if (!insideEdge(xy,a,b) || distanceSquared(xy,near) <= 4n*minimum || distanceSquared(xy,far) <= 4n*minimum) continue
          dividers.push([x,y,0])
          break
        }
      }
    }
  }
  return dividers
}

// Two nearby cuts can both lie far from either end of their source
// segment. Shorten the native probe interval from both sides without
// trying to insert the short span itself as a new input edge.
function interiorProbeDividers(sources: readonly KJPlanarContour[], points: Point[], minimum: bigint) {
  const cuts: VertexPoint[] = []
  const unique = [...new Map(points.map(p => [p.join(','),p])).values()]
  for (const ring of sources) {
    const vertices = ring.vertices.map(v => liftPoint(v.point))
    for (const [i,a] of vertices.entries()) {
      const b = vertices[(i+1)%vertices.length]!
      const axis = a[0] === b[0] ? 1 : 0
      const [lo,hi] = a[axis] < b[axis] ? [a,b] : [b,a]
      const events = unique.filter(p => insideEdge(p,lo,hi))
      if (events.length < 2) continue
      events.sort((p,q) => p[axis] < q[axis] ? -1 : 1)
      const edge = sub(hi,lo)
      for (let j=0; j<events.length; j++) {
        const first = j
        while (j+1 < events.length && distanceSquared(events[j]!,events[j+1]!) <= minimum) j++
        if (first === j) continue
        for (const sign of [-1n,1n]) {
          const p = events[sign < 0n ? first : j]!
          const end = sign < 0n ? events[first-1] ?? lo : events[j+1] ?? hi
          if (distanceSquared(p,end) <= 4n*minimum) continue
          for (let shift=8n; shift<=24n; shift++) {
            const at = (k: 0 | 1) => bracket(p[k]+sign*(edge[k] >> shift),1n)[0]
            const x = at(0), y = at(1)
            if (x === undefined || y === undefined) continue
            const q: Point = [grid(x),grid(y)]
            if (distanceSquared(q,p) <= minimum) break
            if (!insideEdge(q,p,end) || distanceSquared(q,end) <= minimum) continue
            cuts.push([x,y,0])
            break
          }
        }
      }
    }
  }
  return cuts
}

// A determinant-one shear can align a dense support with a coordinate
// axis. A floating-point round trip can hide a lost low bit. Require
// every transformed ordinate to be exactly representable on the grid.
function shearChart(rings: readonly KJPlanarContour[], edge: Point, k: 0 | 1) {
  const j = k === 0 ? 1 : 0
  const d = abs(edge[k]), m = edge[k] > 0n ? edge[j] : -edge[j]
  if (!d || !m) return
  const chart = new Map<VertexPoint,VertexPoint>()
  for (const r of rings) for (const {point} of r.vertices) {
    if (chart.has(point)) continue
    const n = grid(point[j])*d-grid(point[k])*m
    const [x] = bracket(n,d)
    if (x === undefined || grid(x)*d !== n) return
    chart.set(point,k === 0 ? [point[0],x,0] : [x,point[1],0])
  }
  return (p: VertexPoint) => chart.get(p)!
}

// Split at exact events before opening gaps for a native construction.
// Strict level order fixes membership in every edge's bounding box.
// Within that box check a common continuous motion for all segments.
function separatedCuts(sources: readonly KJPlanarContour[], split: readonly KJPlanarContour[],
  output: readonly KJPlanarContour[], tolerance: number, step: number, direction: 1 | -1,
  pitch: number, chart: (p: VertexPoint) => VertexPoint = p => p): LinearTrial | undefined {
  const all = [...split,...output]
  const points = all.flatMap(r => r.vertices.map(v => chart(v.point)))
  // With many intersections the split operands and result can exceed
  // the 192-edge certificate limit. A common power-of-two dilation of
  // offsets near grid lines can keep the original supports straight.
  const compact = points.length > 192
  const residual = (x: number) => x-Math.round(x/pitch)*pitch
  const offsets = pitch ? points.flatMap(([x,y]) => [residual(x),residual(y)]) : []
  const width = offsets.reduce((max,d) => Math.abs(d) <= tolerance ? Math.max(max,Math.abs(d)) : max,0)
  const scale = width ? 2**Math.floor(Math.log2(step/width)) : 1
  const forward = ([0,1] as const).map(k => {
    const levels = [...new Set(points.map(p => p[k]))].sort((a,b) => a-b)
    // Only move levels which cannot keep a full step of separation.
    // Anchoring at the other end can avoid an unrelated near contact.
    const map = new Map<number,number>()
    let previous = -Infinity
    for (const x of direction === 1 ? levels : levels.reverse()) {
      const d = pitch ? residual(x) : 0
      const next = width && Math.abs(d) <= tolerance && Number.isFinite(scale)
        ? direction*(x-d+d*scale) : Math.max(direction*x,previous+step)
      if (!(next > previous && Math.abs(next) <= 1e9)) return
      map.set(x,direction*next)
      previous = next
    }
    return map
  })
  const [mx,my] = forward
  if (!mx || !my) return
  const move = (p: VertexPoint): VertexPoint => {
    const [x,y] = chart(p)
    return [mx.get(x)!,my.get(y)!,0]
  }
  const rows = all.map(r => r.vertices.map(({point}) => {
    const a = liftPoint(chart(point)), b = liftPoint(move(point))
    return [a,[b[0],a[1]] as Point,b,[a[0],b[1]] as Point] as const
  }))
  const vertices = rows.flat()
  // Each one-axis phase has a linear determinant. Require the same
  // safe path (X first, Y first or simultaneous) for all rings.
  let xFirst = true, yFirst = true, simultaneous = true
  for (const row of rows) for (const [i,a] of row.entries()) {
    const b = row[(i+1)%row.length]!
    for (const p of vertices) {
      if (p === a || p === b) continue
      const outside = (k: 0 | 1) => (p[0][k] < a[0][k] && p[0][k] < b[0][k]) ||
        (p[0][k] > a[0][k] && p[0][k] > b[0][k])
      if (outside(0) || outside(1)) continue
      const det = (j: 0 | 1 | 2 | 3) => cross(sub(b[j],a[j]),sub(p[j],a[j]))
      const start = det(0), end = det(2)
      const same = (d: bigint) => start < 0n ? d < 0n : start > 0n ? d > 0n : !d
      if (!same(end)) return
      const x = det(1), y = det(3)
      // Keep the short circuit explicit. Some Node 22 TS transforms emit += for &&= here.
      if (xFirst) xFirst = same(x)
      if (yFirst) yFirst = same(y)
      // For simultaneous motion the determinant is
      // (1-t)^2 start + t(1-t)(x+y) + t^2 end by bilinearity.
      // A zero middle coefficient preserves the sign too.
      if (simultaneous) simultaneous = x+y === 0n || same(x+y)
      if (!xFirst && !yFirst && !simultaneous) return
    }
  }
  // Only exact images of complete output vertices have an inverse.
  // The caller certifies both solves and compares every directed cycle.
  const inverse = new Map(output.flatMap(r => r.vertices.map(({point}) => [move(point).join(','),point] as const)))
  const contours = split.map((r,i) => {
    const vertices = r.vertices.map(v => ({...v,point:move(v.point)}))
    if (!compact) return {...r,vertices}
    // Never remove a source vertex. Drop only auxiliary cuts proved
    // strictly inside the moved segment, including the closing edge.
    const original = new Set(sources[i]!.vertices)
    const xy = rows[i]!.map(row => row[2]), n = xy.length
    return {...r,vertices:vertices.filter((_,j) => original.has(r.vertices[j]!) ||
      !insideEdge(xy[j]!,xy[(j+n-1)%n]!,xy[(j+1)%n]!))}
  })
  if ([...contours,...output].reduce((n,r) => n+r.vertices.length,0) > 192) return
  return {
    contours,expected:output,restore:raw => raw,canRetry:true,
    undo(native) {
      if (native.some(r => r.vertices.some(v => !inverse.has(v.point.join(','))))) return
      return native.map(({closed,hole,vertices}) => ({closed,hole,
        vertices:vertices.map(v => ({...v,point:inverse.get(v.point.join(','))!})),
      }))
    },
  }
}

// Try one source support with several internal events. Each solve
// counts towards the caller's shared limit, including chart changes.
function* denseCutTrials(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
  tolerance: number): Generator<LinearTrial,void,unknown> {
  const events = [...new Map(output.flatMap(r => r.vertices.map(v => [v.point.join(','),liftPoint(v.point)] as const))).values()]
  if (events.length < 3) return
  const minimum = grid(tolerance)**2n
  for (const ring of sources) for (const [i,v] of ring.vertices.entries()) {
    const a = liftPoint(v.point), b = liftPoint(ring.vertices[(i+1)%ring.vertices.length]!.point)
    const cuts = events.filter(p => insideEdge(p,a,b))
    if (cuts.length < 3 || !cuts.some((p,j) => cuts.some((q,k) => k < j && distanceSquared(p,q) <= minimum))) continue
    const divided = splitLinearFrame(sources,output)
    const all = [...divided,...output]
    const compact = all.reduce((n,r) => n+r.vertices.length,0) > 192
    const step = 2**Math.ceil(Math.log2(8*tolerance))
    const trial = (direction: 1 | -1, pitch = 0, chart?: (p: VertexPoint) => VertexPoint) =>
      separatedCuts(sources,divided,output,tolerance,step,direction,pitch,chart)
    const common = () => trial(1,32*step) ?? trial(-1,32*step) ?? trial(1,step/16)
    // Prefer one common dilation for long contours. Different gap sizes
    // may still need independent spacing. The fine grid recovers straight
    // supports whose anchors lie between the coarse grid lines.
    if (compact) {
      const aligned = common()
      if (aligned) yield aligned
    }
    const spaced = trial(1) ?? trial(-1)
    if (spaced) yield spaced
    else if (!compact) {
      const aligned = common()
      if (aligned) yield aligned
    }
    const edge = sub(b,a)
    if (edge[0] && edge[1]) for (const k of [0,1] as const) {
      const chart = shearChart(all,edge,k)
      if (!chart) continue
      const sheared = trial(1,0,chart) ?? trial(-1,0,chart)
      if (sheared) yield sheared
    }
    return
  }
}

// An endpoint of a common span can survive as a subdivision in the
// event graph even when the native difference joins the two segments.
// The other edge must contain p and extend along one incident ray.
function sharedSpan(p: Point, a: Point, b: Point, other: Point[]) {
  return other.some((x,i) => {
    const y = other[(i+1)%other.length]!, edge = sub(y,x)
    const axis = edge[0] ? 0 : 1
    const lo = x[axis]-p[axis], hi = y[axis]-p[axis]
    if ((lo < 0n && hi < 0n) || (lo > 0n && hi > 0n) || cross(edge,sub(p,x))) return false
    return [a,b].some(q => {
      const dir = sub(q,p)
      return (dir[axis]*lo > 0n || dir[axis]*hi > 0n) && !cross(edge,dir)
    })
  })
}

// A native solve can omit an exact subdivision of a source edge. Keep it
// for replay when the graph contains that same vertex. Only a subdivision
// close to another event is eligible for a simplified construction trial.
function sourceSubdivisions(sources: readonly KJPlanarContour[], points: Point[], minimum: bigint,
  expected: ReadonlyMap<string,number>) {
  const marked = new Set<string>(), retained: VertexPoint[] = [], tips: VertexPoint[] = []
  const rings = sources.map(r => r.vertices.map(v => liftPoint(v.point)))
  for (const [index,ring] of rings.entries()) {
    for (const [i,p] of ring.entries()) {
      const a = ring[(i+ring.length-1)%ring.length]!, b = ring[(i+1)%ring.length]!
      const vertex = sources[index]!.vertices[i]!.point
      const count = expected.get(vertex.join(','))
      const contact = rings.find((other,j) => j !== index && other.some((x,k) =>
        distanceSquared(x,p) === 0n || insideEdge(p,x,other[(k+1)%other.length]!)))
      if (contact) {
        // Multiple output cycles sharing p still need a native vertex
        // witness. Never remove contact vertices from the input trial.
        if (count === 1 && sharedSpan(p,a,b,contact)) retained.push(vertex)
        else if (count === 1 && contact.some((x,k) => {
          const y = contact[(k+1)%contact.length]!
          if (!insideEdge(p,x,y)) return false
          const edge = sub(y,x)
          return cross(edge,sub(a,p))*cross(edge,sub(b,p)) > 0n
        })) tips.push(vertex)
        continue
      }
      if (!insideEdge(p,a,b) || distanceSquared(p,a) <= minimum || distanceSquared(p,b) <= minimum) continue
      if (count) retained.push(vertex)
      if (points.some(q => {
        const d = distanceSquared(q,p)
        return d > 0n && d <= minimum && insideEdge(q,a,b)
      })) marked.add(p.join(','))
    }
  }
  return {marked,retained,tips}
}

// Count incident cycles, not occurrences within a cycle. Local coordinates
// have already passed the exact binary64 translation check.
function incidence(rings: readonly KJPlanarContour[]) {
  const counts = new Map<string,number>()
  for (const ring of rings) {
    const keys = new Set(ring.vertices.map(v => v.point.join(',')))
    for (const key of keys) counts.set(key,(counts.get(key) ?? 0)+1)
  }
  return counts
}

// A native area estimate is anchored at the first vertex. For a thin
// polygon its two products can cancel there. Try another cyclic start only
// after the original exact source has passed the area and edge thresholds.
function alternateStart(ring: KJPlanarContour, tolerance: number) {
  const {vertices} = ring
  const clears = ({point:[x,y]}: typeof vertices[number]) => {
    let twice = 0
    for (const [i,{point:[a,b]}] of vertices.entries()) {
      const [c,d] = vertices[(i+1)%vertices.length]!.point
      twice += (a-x)*(d-y)-(b-y)*(c-x)
    }
    return Math.abs(twice) > 2*tolerance*tolerance
  }
  const start = vertices.findIndex(clears)
  return start <= 0 ? ring : {...ring,vertices:[...vertices.slice(start),...vertices.slice(0,start)]}
}

// Reflect both straight operands together and reverse their traversal.
// Applying the same involution to the result restores directed cycles,
// including hole orientation, before either independent check.
function swapAxes<T extends KJPlanarContour>(rings: readonly T[]): T[] {
  return rings.map(ring => ({...ring,vertices:ring.vertices.map(v =>
    ({...v,point:[v.point[1],v.point[0],v.point[2]] as const})).reverse()}))
}

interface LinearTrial {
  contours: readonly KJPlanarContour[]
  expected: readonly KJPlanarContour[]
  restore: (native: readonly KJPlanarContour[]) => readonly KJPlanarContour[]
  undo?: (native: readonly KJPlanarContourResult[]) => readonly KJPlanarContour[] | undefined
  tolerance?: number
  canRetry: boolean
}

// Extending b to b' along the support through p sweeps out the triangle
// c-b-b'. A remote edge may enter the same half-plane without touching
// this triangle. Check strict separation on the normals of all triangle
// sides and the stationary segment. The fixed neighbour c is the only
// allowed boundary contact, and its other edge must point outside.
function clearSweep(rows: VertexPoint[][], b: VertexPoint, c: VertexPoint, after: VertexPoint) {
  const base = liftPoint(c), start = liftPoint(b), end = liftPoint(after)
  const triangle = [base,start,end]
  const sign = cross(sub(start,base),sub(end,base)) > 0n ? 1n : -1n
  const sides = triangle.map((a,i) => {
    const direction = sub(triangle[(i+1)%3]!,a)
    return (p: Point) => sign*cross(direction,sub(p,a))
  })
  // Multiple rings can meet at the stationary endpoint. A shared
  // moving corner, on the other hand, must never be skipped twice.
  const atBase = (p: Point) => p[0] === base[0] && p[1] === base[1]
  for (const row of rows) for (const [i,u] of row.entries()) {
    const v = row[(i+1)%row.length]!
    if (u === b || v === b) continue
    const x = liftPoint(u), y = liftPoint(v)
    if (atBase(x) || atBase(y)) {
      const other = atBase(x) ? y : x
      if (!sides.some(side => !side(base) && side(other) < 0n)) return
      continue
    }
    if (sides.some(side => side(x) < 0n && side(y) < 0n)) continue
    const edge = sub(y,x), det = triangle.map(p => cross(edge,sub(p,x)))
    if (!det.every(d => d > 0n) && !det.every(d => d < 0n)) return
  }
  return (v: VertexPoint) => {
    const p = liftPoint(v)
    return !atBase(p) && sides.every(side => side(p) >= 0n)
  }
}

function exposedCorner(rows: VertexPoint[][], a: VertexPoint, b: VertexPoint,
  c: VertexPoint, p: VertexPoint, minimum: bigint) {
  const point = liftPoint(p), before = liftPoint(b), axis = sub(liftPoint(c),point)
  const side = (v: VertexPoint) => cross(axis,sub(liftPoint(v),point))
  const sign = side(b)
  if (!sign) return
  if (rows.reduce((n,row) => n+row.filter(v => v[0] === b[0] && v[1] === b[1]).length,0) !== 1) return
  const beyond = (v: VertexPoint) => sign > 0n ? side(v) > 0n : side(v) < 0n
  const obstructed = rows.some(row => row.some(v => v !== b && beyond(v)))
  // Halving an extension narrows its sweep without changing the
  // original endpoints or the contact. Stop at the native edge limit.
  for (let divisor=4; divisor<=2**53; divisor*=2) {
    const after: VertexPoint = [b[0]+(b[0]-a[0])/divisor,b[1]+(b[1]-a[1])/divisor,0]
    if (after.some(x => Math.abs(x) > 1e9)) continue
    const extended = liftPoint(after)
    if (distanceSquared(point,extended) <= minimum) return
    if (!insideEdge(before,liftPoint(a),extended)) continue
    const active = obstructed ? clearSweep(rows,b,c,after) : beyond
    if (active) return {before:b,after,active,p,c}
  }
}

// Extend only those ends of a straight support where a contact is too
// close to insert. Check a second sweep with the first already extended.
function cornerTrial(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
  shared: readonly VertexPoint[], minimum: bigint): (LinearTrial & { moved: readonly KJPlanarContour[] }) | undefined {
  const rows = sources.map(r => r.vertices.map(v => v.point))
  for (const ring of sources) {
    const row = ring.vertices.map(v => v.point), n = row.length
    const xy = row.map(liftPoint)
    for (const [i,a] of row.entries()) {
      // A middle contact can already be a shared source vertex. Treat
      // the whole straight run as one support without removing that
      // vertex: only the two exposed end corners may change.
      const before = (i+n-1)%n, u = xy[i]!
      let end = (i+1)%n
      if (insideEdge(u,xy[before]!,xy[end]!)) continue
      while (insideEdge(xy[end]!,u,xy[(end+1)%n]!)) end = (end+1)%n
      const b = row[end]!, v = xy[end]!
      const contacts = shared.filter(p => insideEdge(liftPoint(p),u,v))
      const nearest = (end: Point) => {
        let best: VertexPoint | undefined, cost = minimum+1n
        for (const p of contacts) {
          const d = distanceSquared(liftPoint(p),end)
          if (d < cost) { best = p; cost = d }
        }
        return best
      }
      const left = nearest(u), right = nearest(v)
      if ((!left && !right) || (left && right && distanceSquared(liftPoint(left),liftPoint(right)) <= minimum)) continue
      const changes = []
      let moved = rows
      if (left) {
        const first = exposedCorner(rows,b,a,row[before]!,left,minimum)
        if (!first) continue
        changes.push(first)
        moved = rows.map(points => points.map(v => v === a ? first.after : v))
      }
      if (right) {
        const last = exposedCorner(moved,a,b,row[(end+1)%n]!,right,minimum)
        if (!last || changes.some(c => c.active(last.after) || last.active(c.after))) continue
        changes.push(last)
      }
      const shift = new Map(changes.map(c => [c.before.join(','),c.after]))
      const move = (r: KJPlanarContour) => ({...r,vertices:r.vertices.map(vertex => {
        const point = shift.get(vertex.point.join(','))
        return point ? {...vertex,point} : vertex
      })})
      const extended = sources.map(r => r === ring ? move(r) : r)
      const reverse = changes.reverse()
      return {
        moved:output.map(move),
        contours:subdivide(extended,contacts,minimum),expected:output,restore:raw => raw,canRetry:true,
        undo(native) {
          const rows = native.map(({closed,hole,vertices}) => ({closed,hole,vertices:[...vertices]}))
          for (const change of reverse) {
            let found = false
            for (const {vertices} of rows) for (const [j,vertex] of vertices.entries()) {
              if (!change.active(vertex.point)) continue
              if (found || vertex.point.join(',') !== change.after.join(',')) return
              const m = vertices.length
              const prev = vertices[(j+m-1)%m]!, next = vertices[(j+1)%m]!
              const neighbours = new Set([prev.point.join(','),next.point.join(',')])
              if (!neighbours.has(change.p.join(',')) || !neighbours.has(change.c.join(','))) return
              vertices[j] = {...vertex,point:change.before}
              found = true
            }
            if (!found) return
          }
          return rows
        },
      }
    }
  }
}

// An axis contraction can underflow even when its multiplier is an
// exact power of two. Require lossless inputs and lossless native inverses.
function scaledTrial(trial: LinearTrial, [sx,sy]: Pair<number>, tolerance: number): LinearTrial | undefined {
  if (!Number.isFinite(sx*sy) || tolerance > 1e-2 || trial.contours.some(r => r.vertices.some(({point:[x,y]}) =>
    Math.abs(x)*sx > 1e9 || Math.abs(y)*sy > 1e9 || x*sx/sx !== x || y*sy/sy !== y))) return
  const contours = trial.contours.map(r => ({...r,vertices:r.vertices.map(v => ({
    ...v,point:[v.point[0]*sx,v.point[1]*sy,v.point[2]] as const,
  }))}))
  return {
    ...trial, contours, tolerance, canRetry:true,
    undo(native) {
      if (native.some(r => r.vertices.some(({point:[x,y]}) => x/sx*sx !== x || y/sy*sy !== y))) return
      const original = native.map(r => ({...r,area:r.area/(sx*sy),vertices:r.vertices.map(v => ({
        ...v,point:[v.point[0]/sx,v.point[1]/sy,v.point[2]] as const,
      }))}))
      return trial.undo ? trial.undo(original) : original
    },
  }
}

// Adjacent clusters can propose dividers within one tolerance of
// each other. Subdivide reuses the point objects it actually inserts.
// Require exactly those auxiliary points on the expected boundary.
function probeTrial(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
  cuts: VertexPoint[], minimum: bigint, restore: LinearTrial['restore']): LinearTrial {
  const contours = subdivide(sources,cuts,minimum)
  const inserted = new Set(contours.flatMap(r => r.vertices.map(v => v.point)))
  const actual = cuts.filter(p => inserted.has(p))
  return {contours,expected:subdivide(output,actual,0n),restore,canRetry:true}
}

// At subnormal separations both the parameter and the interval projection
// can underflow. Use a power-of-two unit change with a probe edge of length
// about one in the new units. Require an exact inverse for every coordinate.
function* subnormalTrials(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
  points: Point[], tolerance: number, restore: LinearTrial['restore']): Generator<LinearTrial,void,unknown> {
  const scale = 64
  if (tolerance*scale > 1e-2 || !points.some(p => p.some(x => x !== 0n && abs(x) < (1n<<52n)))) return
  const minimum = grid(tolerance)**2n
  const cuts = probeDividers(sources,points,minimum,1/scale)
  if (!cuts.length) return
  const direct = probeTrial(sources,output,cuts,minimum,restore)
  const reflected = {...direct,contours:swapAxes(direct.contours),undo:swapAxes}
  for (const trial of [reflected,direct]) {
    const scaled = scaledTrial(trial,[scale,scale],tolerance*scale)
    if (scaled) yield scaled
  }
}

// Enforce source limits in the caller's units before changing origins,
// cyclic starts or construction scale. The two-ulp window only selects a
// retry near the rounded subtraction and norm. It never changes acceptance.
function sourceSize(sources: readonly KJPlanarContour[], tolerance: number) {
  const radius = grid(tolerance), minimum = radius**2n
  const ulp = 1n << BigInt(Math.max(0,bits(radius)-53))
  const near = (radius+2n*ulp)**2n
  let borderline = false
  for (const ring of sources) {
    const vertices = ring.vertices.map(v => liftPoint(v.point))
    let twice = 0n
    for (const [i,a] of vertices.entries()) {
      const b = vertices[(i+1)%vertices.length]!
      const length2 = distanceSquared(a,b)
      if (length2 <= minimum) return 'source-edge'
      if (length2 <= near) borderline = true
      twice += cross(a,b)
    }
    if (abs(twice) <= 2n*minimum) return 'source-area'
  }
  return borderline ? 'borderline' : 'clear'
}

// A positive output sliver can have no exact binary64 area even though
// all of its vertices are representable. A frame stores the cycles and
// reports no floating area. Find the minimum exponent e for which every
// nonzero area times 2^e exceeds the native small-area threshold.
function outputAreaPower(output: readonly KJPlanarContour[], tolerance: number) {
  const threshold = 2n*grid(tolerance)**2n
  let exponent = 0
  for (const ring of output) {
    const points = ring.vertices.map(v => liftPoint(v.point))
    let twice = 0n
    for (const [i,p] of points.entries()) twice += cross(p,points[(i+1)%points.length]!)
    const area = abs(twice)
    if (area > 0n && area <= threshold)
      exponent = Math.max(exponent,bits(threshold/area))
  }
  return exponent
}

// An exact alternate native origin needs 32 epsilons of headroom. If
// an equal scale would exceed that on the long axis, put the remaining
// powers of two on the short axis. A negative exponent is allowed
// only for these exact frame trials: both certificates and the full
// directed inverse are required. Never infer a world error bound from
// a tolerance in the transformed axes.
function* areaTrials(trial: LinearTrial, power: number, tolerance: number) {
  const equal = Math.ceil(power/2)
  const limit = Math.min(1e9,tolerance/(32*Number.EPSILON))
  const bound = grid(limit)
  const capacity = (k: 0 | 1) => {
    let extent = 0
    for (const ring of trial.contours) for (const {point} of ring.vertices)
      extent = Math.max(extent,Math.abs(point[k]))
    if (extent > limit) return -bits((grid(extent)-1n)/bound)
    return extent ? bits(bound/grid(extent))-1 : power
  }
  const x = capacity(0), y = capacity(1)
  if (x+y >= power && Math.min(x,y) < equal) {
    const ex = x < equal ? x : power-y
    const fitted = scaledTrial(trial,[2**ex,2**(power-ex)],tolerance)
    if (fitted) yield fitted
  }
  const larger = scaledTrial(trial,[2**equal,2**equal],tolerance)
  if (larger) yield larger
}

// Only the plain affine case can restore redundant native subdivisions.
// Split trials require every temporary cut in its exact directed cycle.
// Motion trials must match the entire vertex motion without adding points.
function* levelTrials(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
  tolerance: number, restore: LinearTrial['restore']): Generator<LinearTrial,void,unknown> {
  const fallback: LinearTrial[] = []
  for (const map of levelMappings(sources,output,tolerance,grid,bracket)) {
    const trial: LinearTrial = {
      contours:map.contours,expected:map.expected,undo:map.undo,canRetry:true,
      restore:map.kind === 'affine' ? restore : raw => raw,
    }
    const power = outputAreaPower(map.mapped,tolerance)
    if (!power) {
      yield trial
      // Widening a sliver on one axis can leave a subnormal coordinate
      // on the other axis whose native intersection parameter underflows.
      // Insert only exact interior events in the mapped operands.
      // Keep the same inverse and directed output checks as above.
      if (fallback.length === 16 || !map.mapped.some(r => r.vertices.some(({point:[x,y]}) =>
        (x !== 0 && Math.abs(x) < 2**-1022) || (y !== 0 && Math.abs(y) < 2**-1022)))) continue
      const divided = splitLinearFrame(map.contours,map.mapped,tolerance)
      if (divided.some((r,i) => r.vertices.length !== map.contours[i]!.vertices.length))
        fallback.push({...trial,contours:divided})
    } else if (fallback.length < 16) {
      // The first new contact can bound the safe motion before the
      // small-area threshold. Recompute the scale on the mapped cycles
      // and undo both operations in reverse order.
      for (const larger of areaTrials(trial,power,tolerance)) {
        fallback.push(larger)
        if (fallback.length === 16) break
      }
    }
  }
  yield* fallback
}

function sharedPoints(output: readonly KJPlanarContour[]) {
  const counts = incidence(output)
  const points = new Map<string,VertexPoint>()
  for (const ring of output) for (const {point} of ring.vertices) {
    const key = point.join(',')
    if (counts.get(key)! > 1) points.set(key,point)
  }
  return [...points.values()]
}

// Extending a corner changes the area of its incident ring. Estimate
// the scale on those temporary cycles, where a tiny triangle can already
// have a wide base. Pin intermediate contacts on both adjacent supports
// before extending, so the inverse finds the exact neighbouring vertices.
function* contactTrials(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
  tolerance: number, restore: LinearTrial['restore']): Generator<LinearTrial,void,unknown> {
  const shared = sharedPoints(output)
  if (shared.length < 2) return
  const minimum = grid(tolerance)**2n
  const extend = (rows: readonly KJPlanarContour[], rings: readonly KJPlanarContour[], points: VertexPoint[]) =>
    cornerTrial(subdivide(rows,points,minimum),rings,points,minimum)
  const original = extend(sources,output,shared)
  if (!original) return
  const limit = Math.min(1e9,tolerance/(32*Number.EPSILON))
  const power = outputAreaPower(original.moved,tolerance)
  const budget = limit / 2**Math.ceil(power/2)
  const fit = (bound: number) => contractOuterLevels(sources,output,bound,grid,0,{shared,tolerance,bracket})
  const map = fit(budget) ?? (power ? fit(limit) : undefined)
  if (!map && !power) return
  const trial = map ? extend(map.contours,map.mapped,sharedPoints(map.mapped)) : original
  if (!trial) return
  const required = map ? outputAreaPower(trial.moved,tolerance) : power
  const candidate: LinearTrial = {
    ...trial,expected:output,restore,
    undo(native) {
      const rows = trial.undo!(native)
      return rows && map ? map.undo(rows) : rows
    },
  }
  if (!required) yield candidate
  else yield* areaTrials(candidate,required,tolerance)
}

/** Internal construction trials. The final file always contains the
 * original exact graph cycles, never auxiliary probe vertices. */
export function* linearFrameTrials(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
  tolerance: number, split: boolean): Generator<LinearTrial,void,unknown> {
  const original = localTrials(sources,output,tolerance,split)
  const first = original.next()
  if (first.done) return
  yield first.value
  yield* denseCutTrials(sources,output,tolerance)
  yield* contactTrials(sources,output,tolerance,first.value.restore)
  const limit = tolerance/(32*Number.EPSILON)
  const long = (k: 0 | 1) => sources.some(r => r.vertices.some(v => Math.abs(v.point[k]) > limit))
  if (long(0) || long(1)) {
    const both = long(0) && long(1)
    // Retain small features on both axes before trying a contraction
    // of every level. Reserve space for any subsequent area scaling.
    const power = outputAreaPower(output,tolerance)
    const budget = limit / 2**Math.ceil(power/2)
    const scaled = () => fitOuterLevel(sources,output,limit,grid)
    const remote = () => contractOuterLevels(sources,output,budget,grid)
    // Widening can remove the need for area scaling altogether. Try
    // the full available range when the reserved range gets too small.
    const wider = () => contractOuterLevels(sources,output,budget,grid,tolerance)
    const full = () => power ? contractOuterLevels(sources,output,limit,grid,tolerance) : undefined
    for (const candidate of both ? [remote,wider,full,scaled] : [scaled,remote,wider,full]) {
      const fit = candidate()
      if (!fit) continue
      // Construct contacts after reducing the span. Undo the native
      // construction first, then match every original ordinate exactly.
      // Temporary split vertices don't have an inverse in this mapping.
      for (const trial of localTrials(fit.contours,fit.mapped,tolerance,split)) {
        if (trial.expected !== fit.mapped) continue
        yield {
          ...trial,expected:output,restore:first.value.restore,canRetry:true,
          undo(native) {
            const rows = trial.undo ? trial.undo(native) : native
            return rows && fit.undo(rows)
          },
        }
      }
    }
  }
  yield* original
}

function* localTrials(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
  tolerance: number, split: boolean): Generator<LinearTrial,void,unknown> {
  const size = sourceSize(sources,tolerance)
  if (size === 'source-edge' || size === 'source-area') return
  const areaPower = outputAreaPower(output,tolerance)
  let triedLevels = false
  let deferred: LinearTrial['restore'] | undefined
  for (const trial of constructionTrials(sources,output,tolerance,split)) {
    if (size !== 'borderline' && !areaPower) {
      yield trial
      continue
    }
    yield {...trial,canRetry:true}
    const budget = trial.tolerance ?? tolerance
    if (areaPower) {
      let scaled = false
      for (const larger of areaTrials(trial,areaPower,budget)) {
        scaled = true
        yield larger
        // Give existing contact and subdivision trials their usual place
        // in the native budget before spending it on more deformations.
        deferred ??= trial.restore
      }
      if (!scaled && !triedLevels) {
        triedLevels = true
        yield* levelTrials(sources,output,tolerance,trial.restore)
      }
    }
    if (size !== 'borderline') continue
    // A strictly long enough edge may round down to the tolerance in
    // native hypot. Double both operands exactly, keeping the numerical
    // tolerance fixed. This halves the construction allowance in drawing
    // units. Both certificates still use the original request and cycles.
    if (!areaPower || areaPower > 2) {
      const finer = scaledTrial(trial,[2,2],budget)
      if (finer) yield finer
    }
    // The backend's alternate origin needs 32 epsilons of coordinate
    // headroom. If doubling one axis can exceed it or the input bound,
    // expand just the other axis. On straight edges both maps preserve
    // orientation and their inverses cannot increase displacement.
    const limit = Math.min(5e8,budget/(64*Number.EPSILON))
    for (const k of [0,1] as const) {
      if (!trial.contours.some(r => r.vertices.some(v => Math.abs(v.point[k]) > limit))) continue
      const single = scaledTrial(trial,k === 0 ? [1,2] : [2,1],budget)
      if (single) yield single
    }
  }
  if (deferred && !triedLevels) yield* levelTrials(sources,output,tolerance,deferred)
}

function* constructionTrials(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
  tolerance: number, split: boolean): Generator<LinearTrial,void,unknown> {
  const minimum = grid(tolerance)**2n
  const points = output.flatMap(r => r.vertices.map(v => v.point))
  const lifted = points.map(liftPoint)
  const expected = incidence(output)
  const shared = new Map(points.filter(p => expected.get(p.join(','))! > 1).map(p => [p.join(','),p]))
  const {marked,retained,tips} = sourceSubdivisions(sources,lifted,minimum,expected)
  const keep = (point: VertexPoint) => !marked.has(liftPoint(point).join(','))
  // At a T contact the native solver can retain the tip but omit the same
  // point on a through edge. Only replay a shared graph event witnessed by
  // a native vertex. Subdivision uses exact collinearity even below tolerance.
  // The caller checks both sets and every directed cycle after restoration.
  const restore = (native: readonly KJPlanarContour[]) => {
    const cuts = retained.slice()
    if (shared.size) {
      const actual = incidence(native)
      for (const [key,point] of shared) {
        const count = actual.get(key)
        if (count && count < expected.get(key)!) cuts.push(point)
      }
    }
    return cuts.length ? subdivide(native,cuts,0n) : native
  }
  // Reaching a cut at the native midpoint does not guarantee that
  // computing its segment parameter preserves the last bit. In that
  // case retry with exact interior events on the original supports.
  const divided = subdivide(sources,points,minimum)
  const retryCuts = !split && divided.some((r,i) => r.vertices.length !== sources[i]!.vertices.length)
  const contours = split ? divided : sources
  const rotated = contours.map(r => alternateStart(r,tolerance))
  const retryStart = rotated.some((r,i) => r !== contours[i])
  const extra = probeDividers(contours,lifted,minimum,split ? 0 : 2.5*tolerance)
  const canRetry = split || retryCuts || marked.size > 0 || extra.length > 0 || retryStart || tips.length > 0
  yield {contours,expected:output,restore,canRetry}
  // A single tangency near an endpoint can leave a subdivision too
  // short for the native reader. Require the native result to contain
  // the tip. Split the exact support and enlarge the construction by
  // a power of two, keeping the original tolerance and both certificates.
  if (tips.length) {
    const explicit = subdivide(sources,tips,0n)
    let shortest = 4n*minimum
    for (const ring of explicit) {
      const vs = ring.vertices.map(v => liftPoint(v.point))
      for (const [i,p] of vs.entries()) {
        const length = distanceSquared(p,vs[(i+1)%vs.length]!)
        if (length < shortest) shortest = length
      }
    }
    if (shortest > 0n && shortest < 4n*minimum) {
      const scale = 2**Math.ceil(bits(4n*minimum/shortest)/2)
      const finer = scaledTrial({contours:explicit,expected:output,restore,canRetry:true},[scale,scale],tolerance)
      if (finer) yield finer
      // Uniform scaling can exceed the coordinate limit or leave a tip
      // lost in a native translation. Reuse the reversible level trials
      // on the same explicit subdivision, including subnormal heights.
      yield* levelTrials(explicit,output,tolerance,restore)
    }
  }
  const simplified = marked.size
    ? sources.map(r => ({...r,vertices:r.vertices.filter(v => keep(v.point))})) : sources
  // All contacts need to survive the same solve. Try their common
  // support before spending the budget on individual probes.
  if (shared.size >= 2) {
    const extended = cornerTrial(simplified,output,[...shared.values()],minimum)
    if (extended) yield {...extended,restore}
  }
  if (retryCuts) yield {contours:divided,expected:output,restore,canRetry:true}
  if (retryStart) yield {contours:rotated,expected:output,restore,canRetry:true}
  if (marked.size) {
    yield {contours:subdivide(simplified,points.filter(keep),minimum),expected:output,restore,canRetry:true}
  }
  if (extra.length) {
    // Require every expected vertex and every additional subdivision on
    // the output boundary, in order. No generic collinearity simplification.
    yield probeTrial(rotated,output,extra,minimum,restore)
    // A near-end parameter can round to 1 even on a shortened span.
    // Reversing the canonical edge puts the same cut close to 0 instead.
    yield {contours:swapAxes(rotated),expected:output,restore,undo:swapAxes,canRetry:true}
    yield* subnormalTrials(rotated,output,lifted,tolerance,restore)
  }
  // Try this only after the normal construction and corner probes.
  // Demand every auxiliary vertex in the native boundary where it lies
  // on an output edge. The caller still certifies the unsplit cycles.
  const interior = interiorProbeDividers(rotated,lifted,minimum)
  if (interior.length) {
    yield probeTrial(rotated,output,extra.concat(interior),minimum,restore)
    if (retryCuts) {
      // On a negative slope, visiting cuts in increasing Y can retain
      // the opposite member of a pair too close to insert together.
      // Reflect before subdividing, and undo before the cycle comparison.
      const reflected = splitLinearFrame(swapAxes(sources),swapAxes(output),tolerance)
      yield {contours:reflected,expected:output,restore,undo:swapAxes,canRetry:true}
    }
  }
}

// The sum of two binary64 values is on the 2^-1074 grid. Work on the
// original graph so even a half-ulp cut at a small coordinate is visible.
// Filter each axis independently before pairing feasible origins.
export function exactLinearFrames(graph: KJAlgebraicBoundary, tolerance = 0) {
  // Local coordinates are exact, so the combinatorial world rounding
  // search is never run. A single cycle can use the full frame budget.
  if (graph.points.length > 128 || graph.edges.length > 128) return refused('graph-budget')
  const size = sourceSize(graph.sources,tolerance)
  if (size === 'source-edge' || size === 'source-area') return refused(size)
  const world: Point[] = []
  for (const p of graph.points) {
    const w = BigInt(p.w), shift = BigInt(graph.exponent+1074)
    const x = BigInt(p.x) << shift, y = BigInt(p.y) << shift
    if (BigInt(p.u) || BigInt(p.v) || w <= 0n || x%w || y%w) return refused('inexact-frame')
    world.push([x/w,y/w])
  }
  if (!checkLinearCells(graph,world,grid) || new Set(world.map(p => p.join(','))).size !== world.length)
    return refused('source-cells')
  const seen = new Set<number>(), contacts = new Set<number>()
  for (const {from} of graph.edges) {
    if (seen.has(from)) contacts.add(from)
    seen.add(from)
  }
  function axis(k: 0 | 1) {
    const values = graph.sources.flatMap(c => c.vertices.map(v => v.point[k])).sort((a,b) => a-b)
    const lo = values[0]!, hi = values[values.length-1]!, mid = (lo+hi)/2
    const center = Math.trunc(mid)
    // Preserve the same retry order under input rotation and operand swaps.
    const anchors = world.flatMap(p => bracket(p[k],1n))
    // Put a shared event near zero when a tight probe needs an alternative
    // to the first origin. Retain the usual first choice and trial limit.
    const tight = (x: number) => values.some(v => v !== x && Math.abs(x-v) <= tolerance)
    const contactAxes = [...contacts].flatMap(i => bracket(world[i]![k],1n))
      .sort((a,b) => Number(tight(b))-Number(tight(a)) || a-b)
    const offsets = new Set([lo <= 0 && hi >= 0 ? 0 : center,...contactAxes,0,center,mid,
      ...values, ...anchors.sort((a,b) => a-b)])
    const inputs = values.map(grid)
    const candidates: {offset: number; coordinates: number[]; split: boolean; limited: boolean}[] = []
    const deferred: typeof candidates = []
    function add(offset: number) {
      const base = grid(offset)
      if (values.some((x,i) => Math.abs(x-offset) > 1e9 || grid(x-offset)+base !== inputs[i])) return
      const coordinates: number[] = []
      for (const p of world) {
        const local = p[k]-base
        const [x] = bracket(local,1n)
        if (x === undefined || grid(x) !== local) break
        coordinates.push(x)
      }
      if (coordinates.length !== world.length) return
      // If the midpoint loses a source bit, a span through zero needs
      // the native identity anchor. Prefer a viable exact translation
      // before spending the shared trial budget on this larger span.
      const low = lo-offset, high = hi-offset, middle = (low+high)/2
      const limited = tolerance > 0 && low <= 0 && high >= 0 &&
        Math.max(-low,high)*(32*Number.EPSILON) > tolerance &&
        values.some((x,i) => grid(x-offset-middle)+grid(middle)+base !== inputs[i])
      if (reachableAtMidpoint(values,offset,coordinates)) candidates.push({offset,coordinates,split:false,limited})
      else if (deferred.length < 16) deferred.push({offset,coordinates,split:true,limited})
    }
    for (const offset of offsets) {
      add(offset)
      if (candidates.length === 16) break
    }
    // An exact outer frame can still lose cuts during the native shift.
    // Look for other feasible translations before spending the trial budget.
    if (!candidates.length) {
      let tried = 0
      for (const offset of feasibleOrigins([...inputs,...world.map(p => p[k])])) {
        if (offsets.has(offset)) continue
        offsets.add(offset)
        add(offset)
        if (++tried === 16) break
      }
    }
    return candidates.concat(deferred).sort((a,b) => Number(a.limited)-Number(b.limited)).slice(0,16)
  }
  const xs = axis(0), ys = axis(1)
  if (!xs.length || !ys.length) return refused('inexact-frame')
  // Retain the usual first frame. On retry, prioritize an exact origin
  // that puts several distinct event coordinates close to zero, where
  // local arithmetic has finer spacing. This only schedules candidates.
  function preferred(list: typeof xs) {
    let best = 1, chosen = 0
    for (const [i,c] of list.entries()) {
      const count = new Set(c.coordinates.filter(x => Math.abs(x) <= tolerance)).size
      if (count > best) { best = count; chosen = i }
    }
    return chosen
  }
  function* pairs(): Generator<[number,number]> {
    yield [0,0]
    const a = preferred(xs), b = preferred(ys)
    if (a || b) yield [a,b]
    for (let sum=1; sum<xs.length+ys.length-1; sum++) for (let i=0; i<=sum; i++)
      if (i !== a || sum-i !== b) yield [i,sum-i]
  }
  function* candidates() {
    let attempts = 0
    for (const [i,k] of pairs()) {
      const x = xs[i], y = ys[k]
      if (!x || !y) continue
      if (++attempts > 16) return
      const localContours = cycles(graph,world.map((_,j) => [x.coordinates[j]!,y.coordinates[j]!]))
      yield {origin: [x.offset,y.offset,0] as const,localContours,split:x.split || y.split}
    }
  }
  return {status: 'localized' as const,candidates: candidates()}
}

// A point on a moving straight edge has a convex combination of the
// endpoint displacements. The swept strips cover the symmetric difference.
// Integrate an upper bound on |Jacobian| via the four corners of each
// bilinear strip, counting overlaps conservatively.
function areaBound(graph: KJAlgebraicBoundary, source: Point[], target: Point[], scale: bigint) {
  const delta = target.map((p,i) => sub(p,source[i]!))
  let sum = 0n
  for (const {from,to} of graph.edges) {
    for (const points of [source,target]) {
      const edge = sub(points[to]!,points[from]!)
      sum += abs(cross(edge,delta[from]!)) + abs(cross(edge,delta[to]!))
    }
  }
  return ratio(sum,4n*scale*scale)
}

// A straight-line motion lies inside the convex hull of its endpoints.
// Axis-aligned boxes can overlap along a whole row of slanted but mutually
// separated rings. Test exact supporting lines, retaining point contacts.
function motionHull(points: Point[]) {
  points.sort(([x,y],[u,v]) => x < u ? -1 : x > u ? 1 : y < v ? -1 : y > v ? 1 : 0)
  function chain() {
    const result: Point[] = []
    for (const p of points) {
      while (result.length >= 2) {
        const a = result[result.length-2]!, b = result[result.length-1]!
        if (cross(sub(b,a),sub(p,a)) > 0n) break
        result.pop()
      }
      result.push(p)
    }
    result.pop()
    return result
  }
  const lower = chain()
  points.reverse()
  return lower.concat(chain())
}

function outside(a: Point[], b: Point[]) {
  return a.some((p,i) => {
    const edge = sub(a[(i+1)%a.length]!,p)
    return b.every(q => cross(edge,sub(q,p)) < 0n)
  })
}

function hullsMeet(a: Point[], b: Point[]) {
  if (outside(a,b) || outside(b,a)) return false
  // For two stationary collinear segments the normal alone cannot
  // distinguish a gap along the segment from a shared endpoint.
  if (a.length === 2 && b.length === 2) {
    // The endpoints of a segment hull are in lexicographic order.
    const axis = a[0]![0] === a[1]![0] && b[0]![0] === b[1]![0] ? 1 : 0
    return a[0]![axis] <= b[1]![axis] && b[0]![axis] <= a[1]![axis]
  }
  return true
}

// A completed group can fail on its own before we enumerate later
// groups. Grouping never substitutes for the full motion check.
function roundingGroups(graph: KJAlgebraicBoundary, order: number[], positions?: (id: number) => Point[],
  canExchange?: (a: number[],b: number[]) => boolean) {
  if (graph.loops.length < 2) return [order]
  const component = order.map((_,i) => i)
  function join(a: number,b: number) {
    const old = component[b]!, root = component[a]!
    if (old !== root) for (const id of order) if (component[id] === old) component[id] = root
  }
  const hulls = graph.loops.flatMap(loop => {
    const ids = loop.map(e => graph.edges[e]!.from)
    const first = ids[0]!
    for (const id of ids) join(first,id)
    if (!positions) return []
    // A concave ring's hull may cover remote rings in its indentations.
    // Every point of an interpolating segment is a convex combination
    // of the endpoint positions at the beginning and end of motion.
    let segments: Point[][] | undefined
    const boundary = () => segments ??= loop.map(e => {
      const {from,to} = graph.edges[e]!
      return motionHull([...positions(from),...positions(to)])
    })
    return [{first,ids,hull:motionHull(ids.flatMap(positions)),boundary}]
  })
  for (const [i,a] of hulls.entries()) for (let j=0; j<i; j++) {
    const b = hulls[j]!
    if (component[a.first] !== component[b.first] && hullsMeet(a.hull,b.hull) &&
        a.boundary().some(u => b.boundary().some(v => hullsMeet(u,v))) &&
        (!canExchange || canExchange(a.ids,b.ids)))
      join(a.first,b.first)
  }
  const result = new Map<number,number[]>()
  for (const id of order) {
    const key = component[id]!, group = result.get(key) ?? []
    group.push(id)
    result.set(key,group)
  }
  return [...result.values()]
}

// A file stores directed cycles, without source vertex IDs. Rotate each
// cycle to its least coordinate key and ignore only the order of cycles.
// Within a cycle the coordinates are distinct by the injection check.
function cycleKey(loops: number[][], selected: Choice[]) {
  return loops.map(ids => {
    const keys = ids.map(id => selected[id]!.xy.join(','))
    let start = 0
    for (let i=1; i<keys.length; i++) if (keys[i]! < keys[start]!) start = i
    return keys.slice(start).concat(keys.slice(0,start)).join(';')
  }).sort().join('|')
}

// A forced vertex occurring on only one remaining directed cycle fixes
// that cycle's identity and rotation. Its shared vertices are then forced
// on the remaining cycles too. Each vertex is still charged only once.
function anchoredCycles(loops: number[][], options: Choice[][], previous: string[]) {
  const uses = new Map<string,number>(), occurrences = options.map(() => 0)
  for (const row of options) for (const {xy} of row) {
    const key = xy.join(',')
    uses.set(key,(uses.get(key) ?? 0)+1)
  }
  const forced = previous.map(key => uses.get(key) === 1)
  const pending = new Set(loops)
  for (const loop of pending) for (const i of loop) occurrences[i] = occurrences[i]!+1
  while (pending.size) {
    const size = pending.size
    for (const loop of pending) if (loop.some(i => forced[i] && occurrences[i] === 1)) {
      pending.delete(loop)
      for (const i of loop) {
        forced[i] = true
        occurrences[i] = occurrences[i]!-1
      }
    }
    if (pending.size === size) return false
  }
  return true
}

// The same binary64 destination gets one bit across all source rows.
function destinationMasks(rows: Choice[][]) {
  const destinations = new Map<string,bigint>()
  return rows.map(row => row.map(c => {
    const key = c.xy.join(',')
    if (!destinations.has(key)) destinations.set(key,1n << BigInt(destinations.size))
    return destinations.get(key)!
  }))
}

// Use all bracket corners, both for a first pass over expensive shared
// cycles and for a retry after an ambiguous replay. When the motion
// hulls alone give too large a product, keep shared vertices
// and all potentially interchangeable file cycles together. Independent
// correspondence groups may still collide, so test their joint motion.
function uniqueAllocation(graph: KJAlgebraicBoundary, parts: number[][], rows: Choice[][],
  original: Point[], scaled: (p: Point) => Point, limit: bigint, budget: Budget,
  meter: {steps:number; work:number}, direct?: readonly KJPlanarContour[]) {
  type Entry = {selection: Choice[]; cost: bigint; mask: bigint; second?: bigint}
  const groups: {ids: number[]; entries: Entry[]; unique: Entry[]}[] = []
  const expand: (() => void)[] = []
  const byCost = (a: Entry,b: Entry) => a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : 0
  // The direct search emits cycles in graph order. Do not infer this
  // correspondence from a file, whose cycles can be rotated or permuted.
  const previous = new Array<string>(rows.length)
  if (direct) {
    for (const [i,loop] of graph.loops.entries()) for (const [j,e] of loop.entries()) {
      const [x,y] = direct[i]!.vertices[j]!.point
      previous[graph.edges[e]!.from] = x+','+y
    }
  }
  const full = 1+original.length**2+graph.edges.length**2
  const slack = limit - rows.reduce((sum,row) => sum+row[0]!.cost,0n)
  // Two rotations can both pass locally but only one may clear a moving
  // neighbor. Keep the entire motion group when the injective assignments
  // fit, even if the Cartesian product is much larger. Charge this probe
  // to the same prefix budget and reserve most of it for real candidates.
  let available = meter.work-full
  // A multi-cycle cluster may need the same pair checks wherever it
  // appears. Base the cap on the initial pool so earlier checks do
  // not progressively shrink the allowance for a later cluster.
  const pairWork = Math.floor(available/4)
  const split = new Set<number>()
  const jointCosts = new Map<number,number>()
  const masks = destinationMasks(rows)
  const reachable = masks.map(row => row.reduce((bits,bit) => bits|bit,0n))
  const prepared = new Map<number,Entry[]>()
  // An invalid turn or contact within a simple cycle survives every
  // joint assignment. Keep all locally valid rotations, including
  // equal-price ones, until the neighboring cycles have been checked.
  function prepareJoint(ids: number[], cycles: number[][], weight: number, estimate: number) {
    if (cycles.some(cycle => new Set(cycle).size !== cycle.length)) return
    const keep = meter.steps - Math.floor(meter.steps/8)
    const paired = cycles.length > 2
    const allowance = paired ? pairWork : Math.floor(available/8)
    const reserve = Math.max(available-allowance,estimate <= available ? estimate : 0)
    const index = new Map(ids.map((id,i) => [id,i]))
    const batches: {slots: number[]; shared: number[]; choices: Entry[]}[] = []
    for (const cycle of cycles) {
      const source = cycle.map(id => original[id]!)
      const edges = cycle.map((_,from) => ({from,to:(from+1)%cycle.length}))
      const price = 1+2*cycle.length**2
      const choices: Entry[] = [], selected: Choice[] = []
      function local(i: number, cost: bigint, mask: bigint): boolean {
        if (meter.steps <= keep) return false
        meter.steps--
        if (i === cycle.length) {
          if (available-price < reserve) return false
          meter.work -= price
          available -= price
          if (!checkRoundingTopology(source,selected.map(c => scaled(c.dest)),edges))
            choices.push({selection:selected.slice(),cost,mask})
          return true
        }
        const id = cycle[i]!
        for (const [j,c] of rows[id]!.entries()) {
          const bit = masks[id]![j]!
          if (mask & bit) continue
          selected[i] = c
          if (!local(i+1,cost+c.cost,mask|bit)) return false
        }
        return true
      }
      if (!local(0,0n,0n)) return
      batches.push({slots:cycle.map(id => index.get(id)!),shared:[],choices})
    }
    // Visit a neighboring cycle before multiplying the prefix by the
    // choices of a remote cycle. Use every bracket corner in the hull.
    batches.sort((a,b) => a.choices.length-b.choices.length)
    const hulls = paired ? batches.map(({slots}) => motionHull(slots.flatMap(k => {
      const id = ids[k]!
      return [original[id]!,...rows[id]!.map(c => scaled(c.dest))]
    }))) : []
    for (let i=1; i<hulls.length; i++) {
      const k = hulls.findIndex((h,j) => j >= i && hulls.slice(0,i).some(p => hullsMeet(h,p)))
      if (k > i) {
        batches.splice(i,0,...batches.splice(k,1))
        hulls.splice(i,0,...hulls.splice(k,1))
      }
    }
    // The earliest batch owns each vertex's destination bit and price.
    // Later cycles must choose the same corner for that vertex. Remove
    // only its own bit, so other vertices still cannot take that corner.
    const charged = new Set<number>()
    for (const {slots,shared,choices} of batches) for (const [j,slot] of slots.entries()) {
      if (!charged.has(slot)) { charged.add(slot); continue }
      shared.push(j)
      const id = ids[slot]!
      for (const entry of choices) {
        const choice = entry.selection[j]!
        entry.cost -= choice.cost
        entry.mask ^= masks[id]![rows[id]!.indexOf(choice)]!
      }
    }
    if (charged.size !== ids.length) return
    const result: Entry[] = [], selected: Choice[] = []
    const maxCost = slack + ids.reduce((s,id) => s+rows[id]![0]!.cost,0n)
    // Every motion predicate involves two vertices, two incident edges,
    // or a vertex and an edge. Each lies in one cycle or a pair. Disjoint
    // swept hulls exclude contact; shared vertices are in both hulls.
    // For larger groups, check every remaining pair once per pair of
    // assignments. The selected result still receives a full graph check.
    const picked: number[] = []
    const tests = batches.map((): (() => boolean | undefined)[] => [])
    if (paired) {
      for (let i=1; i<batches.length; i++) for (let j=0; j<i; j++) {
        if (!hullsMeet(hulls[j]!,hulls[i]!)) continue
        const pair = [batches[j]!,batches[i]!]
        const slots = [...new Set(pair.flatMap(b => b.slots))]
        const base = slots.map(k => original[ids[k]!]!)
        const edges = pair.flatMap(b => b.slots.map((k,a) => ({
          from:slots.indexOf(k),to:slots.indexOf(b.slots[(a+1)%b.slots.length]!),
        })))
        const price = 1+slots.length**2+edges.length**2
        const conflicts = new Map<number,boolean>()
        tests[i]!.push(() => {
          const key = picked[j]!*batches[i]!.choices.length + picked[i]!
          const known = conflicts.get(key)
          if (known !== undefined) return known
          if (available-price < reserve) return undefined
          meter.work -= price
          available -= price
          const bad = !!checkRoundingTopology(base,slots.map(k => scaled(selected[k]!.dest)),edges)
          conflicts.set(key,bad)
          return bad
        })
      }
    }
    function join(i: number, cost: bigint, mask: bigint): boolean {
      if (i === batches.length) {
        if (paired ? result.length >= 8192 : (result.length+1)*weight > available) return false
        result.push({selection:selected.slice(),cost,mask})
        return true
      }
      const {slots,shared,choices} = batches[i]!
      candidates: for (const [h,entry] of choices.entries()) {
        if (meter.steps <= keep) return false
        meter.steps--
        if ((mask & entry.mask) || (budget === 'cumulative' && cost+entry.cost > maxCost)) continue
        if (shared.some(j => entry.selection[j] !== selected[slots[j]!])) continue
        for (const [j,k] of slots.entries()) selected[k] = entry.selection[j]!
        picked[i] = h
        for (const test of tests[i]!) {
          const conflict = test()
          if (conflict === undefined) return false
          if (conflict) continue candidates
        }
        if (!join(i+1,cost+entry.cost,mask|entry.mask)) return false
      }
      return true
    }
    // Discard a partial list. It cannot prove that a mapping is unique.
    return join(0,0n,0n) ? result : undefined
  }
  let probes = 8192, jointFloor = 0n
  for (const ids of parts) {
    const members = new Set(ids)
    const edges = graph.edges.filter(e => members.has(e.from)).length
    const weight = 1+ids.length**2+edges**2
    const estimate = ids.reduce((n,id) => n*rows[id]!.length,weight)
    if (estimate <= available) {
      available -= estimate
      continue
    }
    const cycles = graph.loops.filter(loop => members.has(graph.edges[loop[0]!]!.from))
      .map(loop => loop.map(e => graph.edges[e]!.from))
    if (cycles.length < 2) continue
    // A prefix affects the number of injective completions only through
    // occupied corners still reachable by a later vertex. Reuse that count
    // for every such prefix, but retain its multiplicity in the sum. This
    // table is never used to identify motions or eliminate correspondences.
    const future = new Array<bigint>(ids.length+1)
    future[ids.length] = 0n
    for (let i=ids.length-1; i>=0; i--) future[i] = future[i+1]! | reachable[ids[i]!]!
    const memo = ids.map(() => new Map<bigint,number>())
    const capacity = Math.floor(available/weight)
    function count(i: number, taken: bigint): number {
      if (!meter.steps || !probes) return capacity+1
      probes--
      meter.steps--
      if (i === ids.length) return 1
      const occupied = taken & future[i]!
      const cached = memo[i]!.get(occupied)
      if (cached !== undefined) return cached
      let total = 0
      for (const bit of masks[ids[i]!]!) {
        if (occupied & bit) continue
        total += count(i+1,occupied|bit)
        if (total > capacity) return capacity+1
      }
      memo[i]!.set(occupied,total)
      return total
    }
    let cost = count(0,0n)*weight
    if (cost*parts.length > available) {
      const entries = prepareJoint(ids,cycles,weight,cost)
      if (entries) {
        // Only a completed table bounds every assignment that could
        // meet the cumulative budget. Add the cheapest assignment before
        // filtering ambiguous geometries. Groups have disjoint vertex IDs.
        if (!direct && budget === 'cumulative' && entries.length) {
          jointFloor += entries.reduce((low,e) => e.cost < low ? e.cost : low,entries[0]!.cost)
          if (jointFloor > limit) return 'tolerance' as const
        }
        prepared.set(ids[0]!,entries)
        // The pair checks in prepareJoint have already been charged.
        cost = cycles.length > 2 ? 0 : entries.length*weight
      }
    }
    if (cost <= available) {
      jointCosts.set(ids[0]!,cost)
      available -= cost
    } else for (const id of ids) split.add(id)
  }
  if (split.size) {
    const positions = rows.map((row,id) => [original[id]!,...row.map(c => scaled(c.dest))])
    parts = roundingGroups(graph,parts.flat(),id => positions[id]!, (a,b) =>
      !split.has(a[0]!) || (a.length === b.length && b.some((_,offset) => a.every((id,i) =>
        (reachable[id]! & reachable[b[(i+offset)%b.length]!]!) !== 0n))))
  }
  for (const ids of parts) {
    const index = new Map(ids.map((id,i) => [id,i]))
    const base = ids.map(id => original[id]!)
    const loops = graph.loops.map(loop => loop.map(e => graph.edges[e]!.from))
      .filter(loop => index.has(loop[0]!)).map(loop => loop.map(id => index.get(id)!))
    const local = graph.edges.filter(e => index.has(e.from))
      .map(e => ({from:index.get(e.from)!,to:index.get(e.to)!}))
    const weight = 1+ids.length**2+local.length**2
    const all = ids.map(id => rows[id]!)
    const estimate = jointCosts.get(ids[0]!) ?? all.reduce((size,row) => size*row.length,weight)
    const joint = prepared.get(ids[0]!)
    const anchored = !!direct && !joint && estimate > meter.work-full &&
      anchoredCycles(loops,all,ids.map(id => previous[id]!))
    let options = anchored
      ? all.map((row,i) => row.filter(c => c.xy.join(',') === previous[ids[i]!]))
      : all
    let reserve = full, keepSteps = 0
    const minimum = [0n]
    for (const row of all) minimum.push(minimum[minimum.length-1]!+row[0]!.cost)
    const byCycle = new Map<string,Entry>()
    let selected: Choice[] = []
    function collect(i: number, cost: bigint, mask: bigint): boolean {
      if (meter.steps <= keepSteps) return false
      meter.steps--
      if (i < ids.length) {
        for (const c of options[i]!) {
          // Even if every remaining vertex takes its cheapest corner,
          // the prefix cannot spend more than the global slack.
          if (budget === 'cumulative' && cost+c.cost > minimum[i+1]!+slack) continue
          // A pinned row can be a subset of the original bracket row.
          const bit = masks[ids[i]!]![all[i]!.indexOf(c)]!
          if (mask & bit) continue
          selected[i] = c
          if (!collect(i+1,cost+c.cost,mask|bit)) return false
        }
        return true
      }
      if (!joint || loops.length <= 2) {
        if (meter.work < weight+reserve) return false
        meter.work -= weight
        if (anchored && options === all && !anchoredCycles(loops,all,selected.map(c => c.xy.join(',')))) return true
        if (checkRoundingTopology(base,selected.map(c => scaled(c.dest)),local)) return true
      }
      // Count different assignments of the same directed geometry even
      // when they have equal cost. The second price detects ambiguity.
      const key = cycleKey(loops,selected), prior = byCycle.get(key)
      if (!prior) byCycle.set(key,{selection:selected.slice(),cost,mask})
      else if (cost < prior.cost) byCycle.set(key,{selection:selected.slice(),cost,mask,second:prior.cost})
      else if (prior.second === undefined || cost < prior.second) prior.second = cost
      return true
    }
    // Incomplete enumeration cannot establish a second-price bound.
    if (joint) {
      for (const entry of joint) {
        selected = entry.selection
        if (!collect(ids.length,entry.cost,entry.mask)) return
      }
    } else if (!collect(0,0n,0n)) return
    const entries = [...byCycle.values()].filter(e => e.second === undefined ||
      (budget === 'cumulative' && e.second > e.cost))
    if (!entries.length) return
    entries.sort(byCost)
    const unique = entries.filter(e => e.second === undefined)
    groups.push({ids,entries,unique})
    if (anchored && budget === 'cumulative') expand.push(() => {
      // An anchor fixes the correspondence of ONE geometry. A different
      // anchored geometry may leave too little slack for a second mapping
      // elsewhere. Keep only independently anchored alternatives, so an
      // incomplete enumeration never serves as a uniqueness proof.
      reserve = Math.max(full,Math.floor(meter.work/2))
      keepSteps = Math.floor(meter.steps/2)
      options = all
      byCycle.clear()
      collect(0,0n,0n)
      for (const entry of byCycle.values()) {
        if (entry.selection.every((c,i) => c === entries[0]!.selection[i])) continue
        entries.push(entry)
        unique.push(entry)
      }
      entries.sort(byCost)
      unique.sort(byCost)
    })
  }

  // Each complete combination costs the sum of its cheapest assignments.
  // If replacing any one group by its runner-up exceeds the budget,
  // every other mapping is excluded, even before joint motion checks.
  const suffix: bigint[] = []
  const selected: Choice[] = []
  let best: {selection: Choice[]; cost: bigint} | undefined
  // Splitting an expensive motion group can leave many adjacent rings
  // competing for the same destination corners. Price each geometry with
  // its cheapest compatible next geometry. Ignore all non-adjacent pairs
  // and the uniqueness constraint here, so this remains a lower bound.
  const floors = new Map<Entry,bigint>()
  function priceNeighbors() {
    floors.clear()
    const reserve = meter.steps - Math.floor(meter.steps/8)
    let tails = [{mask:0n,cost:0n}]
    for (let i=groups.length-1; i>=0; i--) {
      const prices: typeof tails = []
      for (const entry of groups[i]!.entries) {
        let cost = limit+1n
        for (const tail of tails) {
          if (meter.steps <= reserve) return
          meter.steps--
          if (entry.mask & tail.mask) continue
          cost = entry.cost + tail.cost
          break
        }
        floors.set(entry,cost)
        if (cost <= limit) prices.push({mask:entry.mask,cost})
      }
      tails = prices.sort((a,b) => a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : 0)
    }
  }
  // Seed with a geometry that needs no price gap when one is available.
  // Reserve most of the search for cheaper budget-dependent alternatives.
  const reserveSteps = Math.floor(meter.steps*3/4), reserveWork = Math.floor(meter.work*3/4)
  const owner: number[] = []
  // Before splitting, different groups have disjoint swept edge hulls.
  // Their choices cannot share a destination or constrain each other's
  // motion. For the same prefix cost, a larger gap to the next mapping
  // admits every suffix that a smaller gap admits. Split groups can
  // interact, so retain their full destination and motion history.
  const independent = !split.size && budget === 'cumulative'
  const gaps = groups.map(() => new Map<bigint,bigint>())
  const ceiling: bigint[] = []
  let cached = 0
  function combine(i: number, cost: bigint, gap: bigint, seed: boolean, taken: bigint): number | undefined {
    if (i === groups.length) {
      if (budget === 'cumulative' && cost+gap <= limit) return
      meter.work -= full
      // A failed motion predicate depends only on its witness vertices.
      // Changing groups after the last witness cannot repair that prefix.
      let retry: number | undefined
      if (!checkRoundingTopology(original,selected.map(c => scaled(c.dest)),graph.edges,ids => {
        retry = Math.max(...ids.map(id => owner[id]!))
      }))
        best = {selection:selected.slice(),cost}
      return retry
    }
    if (independent && !seed) {
      // If even the most expensive suffix leaves room for the prefix's
      // second mapping, no extension can have a unique replay.
      if (cost+gap+ceiling[i]! <= limit) return
      const prior = gaps[i]!.get(cost)
      if (prior !== undefined && prior >= gap) return
      if (prior !== undefined || cached < 8192) {
        if (prior === undefined) cached++
        gaps[i]!.set(cost,gap)
      }
    }
    const {ids,entries,unique} = groups[i]!
    const choices = seed ? unique : entries
    let start = 0
    if (independent && !seed) {
      // Prices are sorted. Skip the whole range that cannot keep the
      // second mapping out of budget even at the remaining ceiling.
      const cutoff = limit-cost-gap-ceiling[i+1]!
      if (choices[0]!.cost <= cutoff) {
        let end = choices.length
        while (start < end) {
          if (!meter.steps) return
          meter.steps--
          const mid = (start+end) >> 1
          if (choices[mid]!.cost <= cutoff) start = mid+1
          else end = mid
        }
      }
    }
    for (let k=start; k<choices.length; k++) {
      const entry = choices[k]!
      if (!meter.steps || meter.work < full || (seed && (best || meter.steps <= reserveSteps || meter.work-full < reserveWork))) return
      meter.steps--
      const sum = cost+entry.cost, floor = sum+suffix[i+1]!
      if ((budget === 'cumulative' && floor > limit) || (best && floor >= best.cost)) return
      if (entry.mask & taken) continue
      const bound = floors.get(entry)
      if (bound !== undefined && (cost+bound > limit || (best && cost+bound >= best.cost))) continue
      const extra = entry.second === undefined ? gap : entry.second-entry.cost
      const nextGap = extra < gap ? extra : gap
      // For any improvement on best, the same second assignment
      // would still fit the cumulative limit.
      if (best && best.cost+nextGap <= limit) continue
      for (const [j,id] of ids.entries()) selected[id] = entry.selection[j]!
      const retry = combine(i+1,sum,nextGap,seed,taken|entry.mask)
      if (retry !== undefined && retry < i) return retry
    }
  }
  // A forced geometry with a second correspondence requires a total
  // strictly above limit-gap. When the prices share a small integer
  // grid, find the first attainable total in that window directly.
  // Ignoring the other gaps gives a lower bound. Accept it only after
  // reconstructing a unique assignment and checking its full motion.
  function attainablePrice() {
    if (!independent || meter.work < full) return false
    const room = limit-suffix[0]!
    let gap = limit+1n, count = 0
    for (const {entries} of groups) {
      count += entries.length
      const first = entries[0]!
      if (entries.length === 1 && first.second !== undefined && first.second-first.cost < gap)
        gap = first.second-first.cost
    }
    if (gap > room || 3*count > meter.steps/4) return false
    let unit = 0n
    for (const {entries} of groups) for (const entry of entries) {
      meter.steps--
      unit = gcd(unit,entry.cost-entries[0]!.cost)
    }
    if (!unit) return false
    const width = room/unit+1n
    if (width > BigInt(prefixLimit) || width*BigInt(count) > BigInt(prefixLimit*1024)) return false
    // Bit k represents an excess of k*unit over the suffix minimum.
    const mask = (1n << width)-1n, sums: bigint[] = []
    sums[groups.length] = 1n
    for (let i=groups.length-1; i>=0; i--) {
      const {entries} = groups[i]!
      let reachable = 0n
      for (const entry of entries) {
        meter.steps--
        const delta = entry.cost-entries[0]!.cost
        if (delta > room) break
        reachable |= sums[i+1]! << (delta/unit)
      }
      sums[i] = reachable & mask
    }
    const feasible = sums[0]! & (-1n << ((room-gap)/unit+1n))
    if (!feasible) return false
    let remaining = BigInt(bits(feasible & -feasible)-1)
    const price = suffix[0]!+remaining*unit
    for (const [i,{ids,entries}] of groups.entries()) {
      const entry = entries.find(e => {
        meter.steps--
        if (e.second !== undefined && price+e.second-e.cost <= limit) return false
        const rest = remaining-(e.cost-entries[0]!.cost)/unit
        return rest >= 0n && (sums[i+1]! & (1n << rest)) !== 0n
      })
      if (!entry) return false
      remaining -= (entry.cost-entries[0]!.cost)/unit
      for (const [j,id] of ids.entries()) selected[id] = entry.selection[j]!
    }
    combine(groups.length,price,gap,false,0n)
    return best !== undefined
  }
  function search() {
    if (split.size && budget === 'cumulative') priceNeighbors()
    else groups.sort((a,b) => a.entries.length-b.entries.length)
    for (const [i,group] of groups.entries()) for (const id of group.ids) owner[id] = i
    // Expanding anchored groups may change both the order and the prices.
    cached = 0
    suffix[groups.length] = ceiling[groups.length] = 0n
    for (let i=groups.length-1; i>=0; i--) {
      const {entries} = groups[i]!
      gaps[i]!.clear()
      suffix[i] = suffix[i+1]! + entries[0]!.cost
      ceiling[i] = ceiling[i+1]! + entries[entries.length-1]!.cost
    }
    if (attainablePrice()) return
    if (groups.every(g => g.unique.length) && groups.some(g => g.unique.length !== g.entries.length))
      combine(0,0n,limit+1n,true,0n)
    combine(0,0n,limit+1n,false,0n)
  }
  search()
  if (!best && expand.length && meter.steps > 0 && meter.work >= full) {
    for (const more of expand) more()
    search()
  }
  return best
}

/** Internal only. The caller constructs the graph from validated inputs.
 * Refusals describe this bounded bracket search, not global impossibility. */
export function roundLinearBoundary(graph: KJAlgebraicBoundary, tolerance: number, budget: Budget,
  retry?: Extract<KJPlanarApproximation,{status:'verified_checked'}>): KJPlanarApproximation {
  const {points,edges,exponent} = graph
  if (points.length > 64 || edges.length > 128) return refused('graph-budget')
  let d = 1n
  for (const p of points) {
    const w = BigInt(p.w)
    if (BigInt(p.u) || BigInt(p.v) || w <= 0n) return refused('rational-points-required')
    const reduced = w/gcd(w,gcd(abs(BigInt(p.x)),abs(BigInt(p.y))))
    d = d/gcd(d,reduced)*reduced
    if (bits(d) > 4096) return refused('denominator-budget')
  }
  const unit = 1n << BigInt(exponent+1074)
  const source = points.map(({x,y,w}): Point => [
    BigInt(x)*d/BigInt(w)*unit, BigInt(y)*d/BigInt(w)*unit,
  ])
  const limit = grid(tolerance)*d
  // Equal-cost alternatives are common when two tips compete for a grid
  // point. Order groups and their vertices by exact descending XY,
  // independent of graph traversal.
  const sorted = source.map((_,i) => i).sort((i,j) => {
    const a = source[i]!, b = source[j]!
    const delta = (b[0]-a[0]) || (b[1]-a[1])
    return delta < 0n ? -1 : delta > 0n ? 1 : 0
  })
  const rows = source.map(p => choices(p,d).filter(c => c.cost <= limit))
  if (rows.some(o => !o.length)) return refused('tolerance')
  // Remove the common power of two for all geometric predicates.
  let power = exponent
  for (const ring of graph.sources) for (const {point: [x,y]} of ring.vertices)
    power = Math.min(power,dyadic(x)[1],dyadic(y)[1])
  for (const row of rows) for (const {xy} of row)
    for (const x of xy) power = Math.min(power,dyadic(x)[1])
  const shift = BigInt(1074+power)
  const scaled = ([x,y]: Point): Point => [x >> shift,y >> shift]
  const original = source.map(scaled)
  const positions = rows.map((row,id) => [original[id]!,...row.map(c => scaled(c.dest))])
  const swept = roundingGroups(graph,sorted,id => positions[id]!)
  let parts = swept
  const scale = d << BigInt(-power)
  if (retry) {
    if (!checkLinearCells(graph,original,x => grid(x)*d >> shift)) return refused('source-cells')
    const pick = uniqueAllocation(graph,parts,rows,original,scaled,limit,budget,
      {steps:prefixLimit,work:motionLimit},retry.contours)
    if (pick === 'tolerance') return refused(pick)
    return pick ? report(pick) : refused('ambiguous-replay')
  }
  if (parts.length === 1 && graph.loops.length > 1) {
    // An expensive corner rounding away on BOTH axes can connect an
    // entire strip of rings. Omit that corner only when scheduling early
    // checks. Retain ties, all search choices and the global motion test.
    parts = roundingGroups(graph,sorted,id => {
      const row = rows[id]!, all = positions[id]!
      return row.length === 4 && row[3]!.cost > row[2]!.cost ? all.slice(0,-1) : all
    })
  }
  // Even a chain of touching motion hulls can have disjoint source
  // cycles. Keep every shared vertex together and test each such piece
  // as soon as it is assigned. A local conflict rules out all extensions.
  // Inter-piece contacts still require the full check at the leaf.
  // Keep the original groups contiguous so we can also check conflicts
  // between their cycles before assigning a remote group.
  const clusters = parts
  if (parts.length < graph.loops.length &&
      sorted.reduce((n,id) => n*rows[id]!.length,1+points.length**2+edges.length**2) > motionLimit)
    parts = roundingGroups(graph,parts.flat())
  const order = parts.flat(), opts = order.map(id => rows[id]!)
  // If several distinct vertices prefer the same pair, at most one can
  // keep it. Leave the largest second-choice penalty unpaid. This is
  // a lower bound because secondary choices can also collide.
  const reserved = new Map<string,bigint>()
  function charge(row: Choice[]) {
    const first = row[0]!, key = first.xy.join(',')
    const extra = row[1] ? row[1].cost-first.cost : limit+1n
    const prior = reserved.get(key) ?? 0n
    reserved.set(key,extra > prior ? extra : prior)
    return first.cost + (extra < prior ? extra : prior)
  }
  const lower = [0n]
  for (let i=opts.length-1; i>=0; i--) lower.unshift(lower[0]! + charge(opts[i]!))
  if (budget === 'cumulative' && lower[0]! > limit) return refused('tolerance')
  // Apply the same relaxation to the prefix independently. At a cutoff,
  // a whole group attaining its floor can change freely without reducing
  // the cost, even when the expensive choice moves between vertices.
  reserved.clear()
  const groups = new Map<string,{gap: bigint; bits: bigint}>()
  const prefix = opts.map(row => {
    const key = row[0]!.xy.join(',')
    const group = groups.get(key) ?? {gap: 0n,bits: 0n}
    groups.set(key,group)
    return {group, floor: charge(row)}
  })

  if (!checkLinearCells(graph, original, x => grid(x)*d >> shift)) return refused('source-cells')

  const selected = new Array<Choice>(points.length)
  // Each bit identifies one variable vertex. Single-choice vertices are
  // fixed for every assignment, so changing the prefix cannot move them.
  const variable = new Array<bigint>(points.length)
  for (const [i,id] of order.entries()) variable[id] = opts[i]!.length > 1 ? 1n << BigInt(id) : 0n
  let best: { selection: Choice[]; cost: bigint } | undefined
  let attempts = 0, prefixes = 0, exhausted = false
  const occupied = new Map<string,bigint>()
  // Charge local passes to the same pairwise budget as global passes.
  // Reserve at least one full check before doing any optional pruning.
  const full = 1+points.length**2+edges.length**2
  let work = motionLimit
  const partial = new Map<number,() => bigint | undefined>()
  function schedule(ids: number[], end: number) {
    const base = ids.map(id => original[id]!)
    const local = edges.map(e => ({from:ids.indexOf(e.from),to:ids.indexOf(e.to)}))
      .filter(e => e.from >= 0 && e.to >= 0)
    const weight = 1+ids.length**2+local.length**2
    partial.set(end,() => {
      if (work < weight+full) return
      work -= weight
      let witness: bigint | undefined
      checkRoundingTopology(base,ids.map(id => scaled(selected[id]!.dest)),local,vertices => {
        witness = vertices.reduce((mask,k) => mask | variable[ids[k]!]!,0n)
      })
      return witness
    })
  }
  function scheduleGroups(groups: number[][]) {
    let end = 0
    if (groups.length > 1) for (const ids of groups) {
      end += ids.length
      schedule(ids,end)
    }
  }
  scheduleGroups(parts)
  // For long runs of small components, individual vertex minima can
  // underestimate the price of resolving shared destination corners.
  // Work backwards over entire local assignments. For each one keep the
  // cheapest suffix whose first component takes none of its coordinates.
  // Ignoring remote collisions and cross-component motion relaxes the
  // problem, so the completed table supplies a lower bound only.
  function adjacentPrices() {
    type Tail = {cost: bigint; mask: bigint; choices: Choice[]}
    const masks = destinationMasks(rows)
    let tails: Tail[] = [{cost:0n,mask:0n,choices:[]}]
    let end = order.length
    for (let j=parts.length-1; j>=0; j--) {
      const ids = parts[j]!, start = end-ids.length
      const check = partial.get(end)!
      const prices: Tail[] = []
      // Two pieces of a split cluster can have disjoint destinations
      // yet collide en route. Test the neighboring pair while its local
      // choices are still available, before discarding costlier tails.
      const next = parts[j+1]
      const pair = next && clusters !== parts &&
        clusters.some(group => group[0] === ids[0] && group.length === ids.length+next.length)
        ? ids.concat(next) : []
      const base = pair.map(id => original[id]!)
      const local = pair.length ? edges.map(e => ({from:pair.indexOf(e.from),to:pair.indexOf(e.to)}))
        .filter(e => e.from >= 0 && e.to >= 0) : []
      const weight = 1+pair.length**2+local.length**2
      function extend(i: number, mask: bigint, cost: bigint): boolean {
        // Leave the main search at least half the motion budget and
        // three quarters of the prefixes if a table cannot be finished.
        if (prefixes >= prefixLimit/4 || work < motionLimit/2+2*full) return false
        prefixes++
        if (i < ids.length) {
          const id = ids[i]!
          for (const [k,c] of rows[id]!.entries()) {
            const bit = masks[id]![k]!
            if (mask & bit) continue
            selected[id] = c
            if (!extend(i+1,mask|bit,cost+c.cost)) return false
          }
          return true
        }
        if (check() !== undefined) return true
        for (const tail of tails) {
          if (prefixes >= prefixLimit/4) return false
          prefixes++
          if (mask & tail.mask) continue
          if (pair.length && work >= motionLimit/2+2*full+weight) {
            work -= weight
            const target = pair.map((id,k) => scaled((k < ids.length ? selected[id]! : tail.choices[k-ids.length]!).dest))
            if (checkRoundingTopology(base,target,local)) continue
          }
          prices.push({cost:cost+tail.cost,mask,choices:ids.map(id => selected[id]!).concat(tail.choices)})
          break
        }
        return true
      }
      if (!extend(0,0n,0n) || !prices.length) return
      prices.sort((a,b) => a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : 0)
      let floor = tails[0]!.cost
      for (let k=end-1; k>start; k--) {
        floor += opts[k]![0]!.cost
        if (floor > lower[k]!) lower[k] = floor
      }
      if (prices[0]!.cost > lower[start]!) lower[start] = prices[0]!.cost
      tails = prices
      end = start
    }
    const first = tails[0]!
    if (budget === 'cumulative' && first.cost > limit) return
    for (const [i,id] of order.entries()) selected[id] = first.choices[i]!
    work -= full
    attempts++
    // Only a complete joint check can certify that the floor is attained.
    if (!checkRoundingTopology(original,selected.map(c => scaled(c.dest)),edges))
      return {selection:selected,cost:first.cost}
  }
  if (parts.length >= 3 && opts.reduce((n,row) => n*row.length,full) > work) {
    if (parts.every(ids => ids.reduce((n,id) => n*rows[id]!.length,1) <= 1024)) {
      const priced = adjacentPrices()
      if (priced) return report(priced)
    } else if (budget === 'cumulative' && swept.length > 1 && parts.length < graph.loops.length) {
      // A shared vertex can make a piece too large for adjacentPrices,
      // even when each of its cycles has few valid assignments. Use
      // the untrimmed motion hulls and price those cycles jointly. No
      // prior geometry is available to pin a correspondence on this pass.
      // Keep at least half of both budgets for the forward search.
      const meter = {steps:prefixLimit/2,work:motionLimit/2}
      const priced = uniqueAllocation(graph,swept,rows,original,scaled,limit,budget,meter)
      if (priced === 'tolerance') return refused(priced)
      if (priced) return report(priced)
      prefixes += prefixLimit/2-meter.steps
      work -= motionLimit/2-meter.work
    }
  }
  // The forward search has a fully assigned cluster at its last piece.
  // Replace that piece's local test with the full cluster check.
  if (clusters !== parts) scheduleGroups(clusters)
  // A mask rules out every improving completion retaining its assignments.
  // In a group above its floor, pin just the vertices paying more than
  // their individual minimum. Other choices cannot lower the group's
  // cost. The suffix bound ignores the prefix and the incumbent can
  // only get cheaper.
  function visit(i: number,cost: bigint,extras: bigint): bigint | undefined {
    const minimum = cost + lower[i]!
    if (exhausted) return
    if ((budget === 'cumulative' && minimum > limit) || (best && minimum >= best.cost)) return extras
    const blocked = partial.get(i)?.()
    if (blocked !== undefined) return blocked
    if (i < opts.length) {
      if (prefixes >= prefixLimit) { exhausted = true; return }
      prefixes++
      const id = order[i]!, bit = variable[id]!
      let conflicts = 0n, allBlocked = true
      const row = opts[i]!
      const {group,floor} = prefix[i]!
      const {gap,bits} = group
      for (const c of row) {
        const key = c.xy.join(',')
        const owner = occupied.get(key)
        if (owner !== undefined) {
          conflicts |= owner
          continue
        }
        occupied.set(key,bit)
        selected[id] = c
        group.gap = gap + c.cost - floor
        group.bits = c.cost > row[0]!.cost ? bits | bit : bits
        const retry = visit(i+1,cost+c.cost,group.gap ? extras | group.bits : extras & ~bits)
        group.gap = gap
        group.bits = bits
        occupied.delete(key)
        if (exhausted) return
        if (retry === undefined) allBlocked = false
        else if (!(retry & bit)) return retry
        else conflicts |= retry
      }
      // If every alternative failed, their combined witnesses suffice
      // regardless of this vertex. Skip any intervening unrelated choices.
      return allBlocked ? conflicts & ~bit : undefined
    }
    if (++attempts > 4096 || work < full) { exhausted = true; return }
    work -= full
    // An invalid turn, collision or contact only depends on the two
    // or three involved vertices. No assignment below their last free
    // choice can repair it. Single-choice vertices are fixed throughout.
    let retry: bigint | undefined
    const failure = checkRoundingTopology(original,selected.map(c => scaled(c.dest)),edges,ids => {
      retry = ids.reduce((mask,id) => mask | variable[id]!,0n)
    })
    if (!failure)
      best = { selection: selected.slice(), cost }
    return retry
  }
  visit(0,0n,0n)
  // A fully checked incumbent is sufficient. No minimum is promised.
  if (!best) return refused(exhausted ? 'search-budget' : 'no-certified-neighbor')
  return report(best)
  function report({selection,cost}: {selection: Choice[]; cost: bigint}): KJPlanarApproximation {
    const target = selection.map(c => scaled(c.dest))
    const contours = cycles(graph,selection.map(c => c.xy))
    const denominator = d << 1074n
    const largest = selection.reduce((m,c) => m > c.cost ? m : c.cost,0n)
    return {
      schema: 'kjdraw.planar-approximation.v1', status: 'verified_checked', tolerance, budget, contours,
      maxDistanceUpper: ratio(largest,denominator),
      cumulativeDistanceUpper: ratio(cost,denominator),
      symmetricDifferenceUpper: areaBound(graph,original,target,scale),
      checksPassed: ['linear-source-cells','binary64-brackets',budget+'-L1','moving-vertices','moving-turns','moving-separation'],
      omitted: ['exact-set-equivalence','curves','file-readback','formal-proof'],
    }
  }
}
