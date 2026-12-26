import type { KJAlgebraicBoundary } from './algebraic-boundary.js'
import type { KJPlanarContour, KJPlanarContourResult } from '../planar-contours.js'
import { dyadic } from './planar-certificate.js'
import { checkRoundingTopology } from './rounding-topology.js'
import { checkLinearCells } from './rounding-cells.js'
import { levelMappings } from './rounding-levels.js'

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

// A redundant vertex can lie next to an intersection, or between two
// contacts that must be handled together on one straight run. Mark only
// exact subdivisions, never a turn, short input edge or contact itself.
// Each omitted point is still required in the final directed cycle.
function nearSubdivisions(sources: readonly KJPlanarContour[], points: Point[], minimum: bigint,
  shared: Point[]) {
  const marked = new Map<string,VertexPoint>()
  const rings = sources.map(r => r.vertices.map(v => liftPoint(v.point)))
  for (const [index,ring] of rings.entries()) {
    for (const [i,p] of ring.entries()) {
      const a = ring[(i+ring.length-1)%ring.length]!, b = ring[(i+1)%ring.length]!
      if (!insideEdge(p,a,b) || distanceSquared(p,a) <= minimum || distanceSquared(p,b) <= minimum) continue
      const near = points.some(q => {
        const d = distanceSquared(q,p)
        return d > 0n && d <= minimum && insideEdge(q,a,b)
      })
      if (!near) {
        if (shared.length < 2) continue
        const end = (step: number) => {
          let j = (i+step+ring.length)%ring.length
          for (;;) {
            const next = (j+step+ring.length)%ring.length
            if (!insideEdge(ring[j]!,p,ring[next]!)) return ring[j]!
            j = next
          }
        }
        const left = end(-1), right = end(1)
        if (!shared.some(q => insideEdge(q,p,left)) || !shared.some(q => insideEdge(q,p,right))) continue
      }
      if (rings.some((other,j) => j !== index && other.some((x,k) =>
        distanceSquared(x,p) === 0n || insideEdge(p,x,other[(k+1)%other.length]!)))) continue
      marked.set(p.join(','),sources[index]!.vertices[i]!.point)
    }
  }
  return marked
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

// A close contact p lies strictly inside a-b. Let c be the other
// neighbour of b. If b alone is on its side of the line p-c, the map
// fixing p-c and extending b along a-b is affine on that half-plane
// and the identity elsewhere. Its determinant is |p-b'|/|p-b| > 0.
// Only the two exposed segments p-b and b-c change.
function exposedCorner(all: readonly VertexPoint[], a: VertexPoint, b: VertexPoint,
  c: VertexPoint, p: VertexPoint, minimum: bigint) {
  const point = liftPoint(p), before = liftPoint(b), axis = sub(liftPoint(c),point)
  const side = (v: VertexPoint) => cross(axis,sub(liftPoint(v),point))
  const sign = side(b)
  if (!sign) return
  const active = (v: VertexPoint) => sign > 0n ? side(v) > 0n : side(v) < 0n
  if (all.some(v => v !== b && active(v))) return
  const after: VertexPoint = [b[0]+(b[0]-a[0])/4,b[1]+(b[1]-a[1])/4,0]
  if (after.some(x => Math.abs(x) > 1e9)) return
  const extended = liftPoint(after)
  if (!insideEdge(before,liftPoint(a),extended) || distanceSquared(point,extended) <= minimum) return
  return {before:b,after,active,p,c}
}

// Opposite ends of one straight edge can need incompatible native
// origins. Explicitly split at both contacts in an auxiliary frame. The
// empty half-plane tests must hold after extending either end first.
function doubleContactTrial(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
  shared: readonly VertexPoint[], minimum: bigint): LinearTrial | undefined {
  const all = sources.flatMap(r => r.vertices.map(v => v.point))
  for (const ring of sources) {
    const row = ring.vertices.map(v => v.point), n = row.length
    for (const [i,a] of row.entries()) {
      const b = row[(i+1)%n]!, u = liftPoint(a), v = liftPoint(b)
      const contacts = shared.filter(p => insideEdge(liftPoint(p),u,v))
      const left = contacts.find(p => distanceSquared(liftPoint(p),u) <= minimum)
      const right = contacts.find(p => distanceSquared(liftPoint(p),v) <= minimum)
      if (!left || !right || distanceSquared(liftPoint(left),liftPoint(right)) <= minimum) continue
      const first = exposedCorner(all,b,a,row[(i+n-1)%n]!,left,minimum)
      const last = exposedCorner(all,a,b,row[(i+2)%n]!,right,minimum)
      if (!first || !last || first.active(last.after) || last.active(first.after)) continue
      const extended = sources.map(r => r !== ring ? r : {...r,vertices:r.vertices.map(vertex => {
        if (vertex.point === a) return {...vertex,point:first.after}
        if (vertex.point === b) return {...vertex,point:last.after}
        return vertex
      })})
      return {
        contours:subdivide(extended,contacts,minimum),expected:output,restore:raw => raw,canRetry:true,
        undo(native) {
          const rows = native.map(({closed,hole,vertices}) => ({closed,hole,vertices:[...vertices]}))
          for (const change of [last,first]) {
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

// A positive power of two changes only the exponent on the way in.
// A computed coordinate can still lose bits on the way back out.
function scaledTrial(trial: LinearTrial, [sx,sy]: Pair<number>, tolerance: number): LinearTrial | undefined {
  if (!Number.isFinite(sx*sy) || tolerance > 1e-2 || trial.contours.some(r => r.vertices.some(({point:[x,y]}) =>
    Math.abs(x)*sx > 1e9 || Math.abs(y)*sy > 1e9))) return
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
  const divided = subdivide(sources,cuts,minimum)
  const expected = subdivide(output,cuts,0n)
  const direct = {contours:divided,expected,restore,canRetry:true}
  const reflected = {...direct,contours:swapAxes(divided),undo:swapAxes}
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
// powers of two on the short axis. Neither inverse expands distances.
// Keep the equal-scale attempt for inputs whose midpoint is exact.
function* areaTrials(trial: LinearTrial, power: number, tolerance: number) {
  const equal = Math.ceil(power/2)
  const limit = Math.min(1e9,tolerance/(32*Number.EPSILON))
  const capacity = (k: 0 | 1) => {
    let extent = 0
    for (const ring of trial.contours) for (const {point} of ring.vertices)
      extent = Math.max(extent,Math.abs(point[k]))
    if (extent > limit) return -1
    return extent ? bits(grid(limit)/grid(extent))-1 : power
  }
  const x = capacity(0), y = capacity(1)
  if (x >= 0 && y >= 0 && x+y >= power && Math.min(x,y) < equal) {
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
    if (!power) yield trial
    else if (fallback.length < 16) {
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

/** Internal construction trials. The final file always contains the
 * original exact graph cycles, never auxiliary probe vertices. */
export function* linearFrameTrials(sources: readonly KJPlanarContour[], output: readonly KJPlanarContour[],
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
  const marked = nearSubdivisions(sources,lifted,minimum,[...shared.values()].map(liftPoint))
  const keep = (point: VertexPoint) => !marked.has(liftPoint(point).join(','))
  const retained = marked.size ? points.filter(p => !keep(p)) : []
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
  const contours = split ? subdivide(sources,points,minimum) : sources
  const rotated = contours.map(r => alternateStart(r,tolerance))
  const retryStart = rotated.some((r,i) => r !== contours[i])
  const extra = probeDividers(contours,lifted,minimum,split ? 0 : 2.5*tolerance)
  const canRetry = split || marked.size > 0 || extra.length > 0 || retryStart
  yield {contours,expected:output,restore,canRetry}
  const simplified = marked.size
    ? sources.map(r => ({...r,vertices:r.vertices.filter(v => keep(v.point))})) : sources
  // Both contacts need to survive the same solve. Try the construction
  // that handles both ends before spending the budget on individual probes.
  if (shared.size >= 2) {
    const extended = doubleContactTrial(simplified,output,[...shared.values()],minimum)
    if (extended) yield {...extended,restore}
  }
  if (retryStart) yield {contours:rotated,expected:output,restore,canRetry:true}
  if (marked.size) {
    yield {contours:subdivide(simplified,points.filter(keep),minimum),expected:output,restore,canRetry:true}
  }
  if (extra.length) {
    // Require every expected vertex and every additional subdivision on
    // the output boundary, in order. No generic collinearity simplification.
    yield {contours:subdivide(rotated,extra,minimum),expected:subdivide(output,extra,0n),restore,canRetry:true}
    // A near-end parameter can round to 1 even on a shortened span.
    // Reversing the canonical edge puts the same cut close to 0 instead.
    yield {contours:swapAxes(rotated),expected:output,restore,undo:swapAxes,canRetry:true}
    yield* subnormalTrials(rotated,output,lifted,tolerance,restore)
  }
}

// The sum of two binary64 values is on the 2^-1074 grid. Work on the
// original graph so even a half-ulp cut at a small coordinate is visible.
// Filter each axis independently before pairing feasible origins.
export function exactLinearFrames(graph: KJAlgebraicBoundary, tolerance = 0) {
  if (graph.points.length > 64 || graph.edges.length > 128) return refused('graph-budget')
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
  // Native construction may lose a cut even in an exact input frame.
  // Try alternatives on both axes, limiting the number of native replays.
  function* candidates() {
    let attempts = 0
    for (let sum=0; sum<xs.length+ys.length-1; sum++) for (let i=0; i<=sum; i++) {
      const x = xs[i], y = ys[sum-i]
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

/** Internal only. The caller constructs the graph from validated inputs.
 * Refusals describe this bounded bracket search, not global impossibility. */
export function roundLinearBoundary(graph: KJAlgebraicBoundary, tolerance: number, budget: Budget): KJPlanarApproximation {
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
  // point. Visit vertices in exact descending XY order, independent of
  // graph traversal. Keep the original indices for all topology checks.
  const order = source.map((_,i) => i).sort((i,j) => {
    const a = source[i]!, b = source[j]!
    const delta = (b[0]-a[0]) || (b[1]-a[1])
    return delta < 0n ? -1 : delta > 0n ? 1 : 0
  })
  const opts = order.map(i => choices(source[i]!,d).filter(c => c.cost <= limit))
  if (opts.some(o => !o.length)) return refused('tolerance')
  // If several distinct vertices prefer the same pair, at most one can
  // keep it. Charge the cheapest mandatory moves to each suffix bound.
  // Ignore secondary conflicts, so this remains a lower bound.
  const lower = [0n]
  const reserved = new Map<string,bigint>()
  for (let i=opts.length-1; i>=0; i--) {
    const row = opts[i]!, first = row[0]!, key = first.xy.join(',')
    const extra = row[1] ? row[1].cost-first.cost : limit+1n
    const prior = reserved.get(key) ?? 0n
    reserved.set(key,extra > prior ? extra : prior)
    lower.unshift(lower[0]! + first.cost + (extra < prior ? extra : prior))
  }
  if (budget === 'cumulative' && lower[0]! > limit) return refused('tolerance')

  // Remove the common power of two for the quadratic predicates.
  let power = exponent
  for (const ring of graph.sources) for (const {point: [x,y]} of ring.vertices)
    power = Math.min(power,dyadic(x)[1],dyadic(y)[1])
  for (const row of opts) for (const {xy} of row)
    for (const x of xy) power = Math.min(power,dyadic(x)[1])
  const shift = BigInt(1074+power)
  const scaled = ([x,y]: Point): Point => [x >> shift,y >> shift]
  const original = source.map(scaled)
  const scale = d << BigInt(-power)
  if (!checkLinearCells(graph, original, x => grid(x)*d >> shift)) return refused('source-cells')

  const selected = new Array<Choice>(points.length)
  let best: { selection: Choice[]; cost: bigint } | undefined
  let attempts = 0, prefixes = 0, exhausted = false
  const occupied = new Set<string>()
  // Bound the number of complete pairwise passes for large graphs too.
  const cap = Math.min(4096,Math.floor(1_000_000/(1+points.length**2+edges.length**2)))
  function visit(i: number,cost: bigint) {
    const minimum = cost + lower[i]!
    if (exhausted || (budget === 'cumulative' && minimum > limit) || (best && minimum >= best.cost)) return
    if (i < opts.length) {
      if (++prefixes > 131072) { exhausted = true; return }
      for (const c of opts[i]!) {
        const key = c.xy.join(',')
        if (occupied.has(key)) continue
        occupied.add(key)
        selected[order[i]!] = c
        visit(i+1,cost+c.cost)
        occupied.delete(key)
      }
      return
    }
    if (++attempts > cap) { exhausted = true; return }
    if (!checkRoundingTopology(original,selected.map(c => scaled(c.dest)),edges))
      best = { selection: selected.slice(), cost }
  }
  visit(0,0n)
  // A fully checked incumbent is sufficient. No minimum is promised.
  if (!best) return refused(exhausted ? 'search-budget' : 'no-certified-neighbor')
  const {selection,cost} = best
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
