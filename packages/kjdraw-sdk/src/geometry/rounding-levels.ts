import type { KJPlanarContour } from '../planar-contours.js'

type Axis = 0 | 1
type Rings = readonly KJPlanarContour[]
type Vertex = KJPlanarContour['vertices'][number]['point']
type Grid = (value: number) => bigint
type Bracket = (numerator: bigint, denominator: bigint) => number[]
type Levels = readonly [number,number,number]
const abs = (x: bigint) => x < 0n ? -x : x

interface LevelMapping {
  kind: 'affine' | 'split' | 'motion'
  contours: Rings
  expected: Rings
  mapped: Rings
  undo: (native: Rings) => Rings | undefined
}

function values(rings: Rings, k: Axis) {
  return new Set(rings.flatMap(r => r.vertices.map(v => v.point[k])))
}

function relabel(r: KJPlanarContour, k: Axis, at: (value: number) => number) {
  return {closed:r.closed,...('hole' in r ? {hole:r.hole} : {}),vertices:r.vertices.map(v => {
    const to = at(v.point[k])
    if (v.point[k] === to) return v
    const [x,y,z] = v.point
    return {...v,point:[k === 0 ? to : x,k === 1 ? to : y,z] as const}
  })}
}

function change(r: KJPlanarContour, k: Axis, from: number, to: number) {
  return relabel(r,k,x => x === from ? to : x)
}

function cuts(a: Vertex, b: Vertex, k: Axis, levels: Levels) {
  if (a[0] === b[0] || a[1] === b[1]) return []
  const low = Math.min(a[k],b[k]), high = Math.max(a[k],b[k])
  const inside = levels.filter(x => low < x && x < high)
  return a[k] < b[k] ? inside : inside.reverse()
}

function bends(r: KJPlanarContour, k: Axis, levels: Levels) {
  return r.vertices.some(({point},i) => cuts(point,r.vertices[(i+1)%r.vertices.length]!.point,k,levels).length)
}

// Intersect each oblique segment with every interior breakpoint. Both
// coordinates must be exact binary64 values. Preserve the order in which
// the directed edge crosses the levels, including its closing segment.
function splitLevels(rings: Rings, k: Axis, levels: Levels, grid: Grid, bracket: Bracket) {
  const other = k === 0 ? 1 : 0
  const result: KJPlanarContour[] = []
  let count = 0
  for (const ring of rings) {
    const vertices = []
    for (const [i,v] of ring.vertices.entries()) {
      const a = v.point, b = ring.vertices[(i+1)%ring.vertices.length]!.point
      vertices.push(v)
      for (const at of cuts(a,b,k,levels)) {
        const [u,w] = a[k] < b[k] ? [a,b] : [b,a]
        const d = grid(w[k])-grid(u[k])
        const n = grid(u[other])*d + (grid(at)-grid(u[k]))*(grid(w[other])-grid(u[other]))
        const x = bracket(n,d).find(candidate => grid(candidate)*d === n)
        if (x === undefined) return
        vertices.push({point:[k === 0 ? at : x,k === 1 ? at : x,0] as const,bulge:0})
      }
    }
    count += vertices.length
    if (count > 128) return
    result.push({...ring,vertices})
  }
  return result
}

// Alternatively, move vertices along one axis and keep edges straight
// throughout. For integer time t on this grid every signed
// edge/vertex determinant is D + t*S. This includes the vertices of
// both operands and the exact output, so an original cut must stay on
// its supporting lines. The monotone level order preserves betweenness.
function motionLimit(rings: Rings, k: Axis, grid: Grid, limit: bigint, velocity: (x: number) => bigint) {
  const rows = rings.map(r => r.vertices.map(({point}) => ({
    u:grid(point[k]), v:grid(point[k === 0 ? 1 : 0]), speed:velocity(point[k]),
  })))
  const points = rows.flat()
  for (const row of rows) for (const [i,a] of row.entries()) {
    const b = row[(i+1)%row.length]!
    const du = b.u-a.u, dv = b.v-a.v, speed = b.speed-a.speed
    for (const p of points) {
      if (!speed && p.speed === a.speed) continue
      const slope = speed*(p.v-a.v)-dv*(p.speed-a.speed)
      if (!slope) continue
      const det = du*(p.v-a.v)-dv*(p.u-a.u)
      if (!det) return 0n
      if ((det > 0n) === (slope > 0n)) continue
      // Strict inequality on integer ticks. Reaching the bound itself
      // could merge an edge with another even at equal filled area.
      const last = (abs(det)-1n)/abs(slope)
      if (last < limit) limit = last
      if (!limit) return 0n
    }
  }
  return limit
}

function* straightLevels(rings: Rings, k: Axis, [lo,m,hi]: Levels, grid: Grid, bracket: Bracket) {
  const origin = grid(m), left = origin-grid(lo), right = grid(hi)-origin
  const direction = right > left ? 1n : -1n
  const limit = motionLimit(rings,k,grid,(right > left ? right : left)-1n,x => x === m ? direction : 0n)
  if (!limit) return
  // Prefer an interior probe. If the ring is still too thin, even a
  // single representable level below the first new contact can suffice.
  let previous: number | undefined
  for (const step of [limit/2n,limit]) {
    const x = bracket(origin+direction*step,1n).find(candidate => {
      const distance = direction*(grid(candidate)-origin)
      return distance > 0n && distance <= step
    })
    if (x !== undefined && x !== previous) yield x
    previous = x
  }
}

// Simultaneous substitution avoids aliasing when a destination is
// another level's original value. Only output levels have an inverse.
function motion(sources: Rings, output: Rings, k: Axis, target: Set<number>,
  forward: Map<number,number>): LevelMapping {
  const at = (x: number) => forward.get(x) ?? x
  const inverse = new Map([...target].map(x => [at(x),x] as const))
  return {
    kind:'motion', expected:output,
    contours:sources.map(r => relabel(r,k,at)),
    mapped:output.map(r => relabel(r,k,at)),
    undo(native) {
      const actual = values(native,k)
      if (actual.size !== inverse.size || [...actual].some(x => !inverse.has(x))) return
      return native.map(r => relabel(r,k,x => inverse.get(x)!))
    },
  }
}

function compose(first: LevelMapping, second: LevelMapping): LevelMapping {
  return {
    ...second,expected:first.expected,
    undo(native) {
      const intermediate = second.undo(native)
      return intermediate && first.undo(intermediate)
    },
  }
}

// Parameterize every point by (1-t)P + tQ. A directed edge against
// a vertex then has determinant a(1-t)^2 + b(1-t)t + ct^2. Equal
// endpoint signs alone miss an interior tangency. An initial zero
// must remain identically zero, even on different contours.
function sameIncidences(before: Rings, after: Rings, grid: Grid) {
  const rows = before.map((ring,i) => ring.vertices.map(({point},j) => {
    const end = after[i]!.vertices[j]!.point
    return [grid(point[0]),grid(point[1]),grid(end[0]),grid(end[1])] as const
  }))
  // A shared vertex has one trajectory even if several directed cycles
  // visit it. Keep every edge, but test each trajectory only once.
  const points = [...new Map(rows.flat().map(p => [p.join(','),p])).values()]
  for (const row of rows) for (const [i,p] of row.entries()) {
    const q = row[(i+1)%row.length]!
    const u = q[0]-p[0], v = q[1]-p[1], s = q[2]-p[2], z = q[3]-p[3]
    for (const r of points) {
      const x = r[0]-p[0], y = r[1]-p[1], w = r[2]-p[2], h = r[3]-p[3]
      const a = u*y-v*x, c = s*h-z*w
      const b = u*h-v*w+s*y-z*x
      if (!a) {
        if (b || c) return false
      } else if (!c || (a > 0n) !== (c > 0n) ||
          (b && (a > 0n) !== (b > 0n) && 4n*a*c <= b*b)) return false
    }
  }
  return true
}

interface ContactFit {
  shared: readonly Vertex[]
  tolerance: number
  bracket: Bracket
}

function adjustContacts(sources: Rings, levels: Set<number>, k: Axis,
  changes: Map<number,number>, grid: Grid, {shared,tolerance,bracket}: ContactFit) {
  // Preserve relative spacing across an entire cluster. A binary64
  // multiplier alone may overflow when the smallest gap is subnormal.
  const near = (x: number) => x !== 0 && Math.abs(x) <= tolerance
  if (new Set(shared.map(p => p[k]).filter(near)).size >= 2) {
    const band = [...levels].filter(near)
    const radius = grid(Math.max(...band.map(Math.abs)))
    const factor = grid(tolerance)/(2n*radius)
    if (factor > 1n) {
      const shift = BigInt(factor.toString(2).length-1)
      for (const x of band) {
        const target = grid(x) << shift
        const y = bracket(target,1n).find(v => grid(v) === target)
        if (y === undefined) return false
        changes.set(x,y)
      }
    }
  }
  // Keep a contact at the same fraction of a moving oblique support.
  // Scaling just its remote ordinate can move it off that line. The
  // final joint motion test also checks every other incident support.
  const other = k === 0 ? 1 : 0
  for (const r of sources) for (const [i,{point:a}] of r.vertices.entries()) {
    const b = r.vertices[(i+1)%r.vertices.length]!.point
    if (a[k] === b[k] || a[other] === b[other] || (!changes.has(a[k]) && !changes.has(b[k]))) continue
    const [u,v] = a[k] < b[k] ? [a,b] : [b,a]
    const d = grid(v[k])-grid(u[k])
    const lo = grid(changes.get(u[k]) ?? u[k]), hi = grid(changes.get(v[k]) ?? v[k])
    for (const p of shared) {
      if (p[k] <= u[k] || p[k] >= v[k]) continue
      const t = grid(p[k])-grid(u[k])
      if ((grid(p[other])-grid(u[other]))*d !== (grid(v[other])-grid(u[other]))*t) continue
      const n = lo*d+(hi-lo)*t
      const y = bracket(n,d).find(x => grid(x)*d === n)
      if (y === undefined) return false
      changes.set(p[k],y)
    }
  }
  return true
}

// Moving only the remote coordinates together can preserve a diagonal
// contact that no succession of independent axis changes can preserve.
// Strict order at both endpoints implies strict order throughout.
export function contractOuterLevels(sources: Rings, output: Rings, limit: number,
  grid: Grid, clearance = 0, contacts?: ContactFit): LevelMapping | undefined {
  const all = [...sources,...output]
  if (!(limit > 0)) return
  // A frame admits 64 input and 128 directed output edges. Keep the
  // smaller joint motion budget for trials without shared contacts.
  const count = (rings: Rings) => rings.reduce((n,r) => n+r.vertices.length,0)
  if (count(all) > 128 && (!contacts || count(sources) > 64 || count(output) > 128)) return
  const axes = [values(all,0),values(all,1)] as const
  const extent = Math.max(...[...axes[0],...axes[1]].map(Math.abs))
  if (extent <= limit && !clearance && !contacts) return
  let factor = 1
  while (extent/factor > limit) factor *= 2
  if (!Number.isFinite(factor)) return
  let result: LevelMapping | undefined
  let widened = false
  for (const k of [0,1] as const) {
    const changes = new Map<number,number>()
    // A tiny intersection can need more clearance than the reserved
    // construction scale permits. Retain the closest event and widen
    // the outer level. Reject the whole move on any change of order,
    // incidence, or intermediate orientation, including other rings.
    const near = [...axes[k]].filter(x => x && Math.abs(x) <= clearance)
      .sort((a,b) => Math.abs(a)-Math.abs(b))
    const outer = near.length >= 2 ? near[near.length-1] : undefined
    for (const x of axes[k]) {
      let y = x
      if (x === outer) {
        y = Math.sign(x)*Math.max(8*clearance,Math.abs(x)*factor)
        widened = true
      } else if (Math.abs(x) > limit) {
        y = x/factor
        if (y*factor !== x) return
      }
      if (x !== y) changes.set(x,y)
    }
    if (contacts && !adjustContacts(sources,axes[k],k,changes,grid,contacts)) return
    if (!changes.size) continue
    let previous = -Infinity
    for (const x of [...axes[k]].sort((a,b) => a-b)) {
      const y = changes.get(x) ?? x
      if (!(y > previous) || Math.abs(y) > limit) return
      previous = y
    }
    const step = motion(result?.contours ?? sources,result?.mapped ?? output,k,values(output,k),changes)
    result = result ? compose(result,step) : step
  }
  if (clearance && !widened) return
  if (result && sameIncidences(all,[...result.contours,...result.mapped],grid)) return result
}

// Bring a long axis inside the range for native localization. A whole
// axis contraction can erase a subnormal coordinate. Keep such levels
// fixed and require strict order and every edge/vertex sign throughout.
function fitAxis(sources: Rings, output: Rings, k: Axis, limit: number, grid: Grid) {
  const all = [...sources,...output]
  const levels = [...values(all,k)].sort((a,b) => a-b)
  const extent = Math.max(...levels.map(Math.abs))
  if (extent <= limit) return
  let factor = 1
  while (extent/factor > limit) factor *= 2
  const forward = new Map<number,number>()
  let previous = -Infinity
  for (const x of levels) {
    const next = x/factor
    const y = next*factor === x ? next : x
    if (!(y > previous)) return
    forward.set(x,y)
    previous = y
  }
  if (!motionLimit(all,k,grid,1n,x => grid(forward.get(x)!)-grid(x))) return
  return motion(sources,output,k,values(output,k),forward)
}

// Move one axis at a time so every orientation stays linear along
// each path. The final coordinate maps commute, but an intermediate
// configuration can lose a contact in just one of the two orders.
export function fitOuterLevel(sources: Rings, output: Rings, limit: number,
  grid: Grid): LevelMapping | undefined {
  if (!(limit > 0) || [...sources,...output].reduce((n,r) => n+r.vertices.length,0) > 128) return
  let fallback: LevelMapping | undefined
  for (const k of [0,1] as const) {
    const first = fitAxis(sources,output,k,limit,grid)
    if (!first) continue
    fallback ??= first
    const second = fitAxis(first.contours,first.mapped,k === 0 ? 1 : 0,limit,grid)
    if (second) return compose(first,second)
  }
  return fallback
}

// Dilate a group of levels about a common centre. The bound on every
// adjacent gap enforces strict ordering, even across a stationary level.
// Integer shifts work even if the factor itself would overflow binary64.
function* dilations(all: Rings, levels: number[], offsets: Map<number,bigint>,
  k: Axis, grid: Grid, bracket: Bracket) {
  const speed = (x: number) => offsets.get(x) ?? 0n
  const bound = grid(1e9)
  let maximum = 2n*bound
  for (const [i,x] of levels.entries()) {
    const v = speed(x)
    if (v) {
      const last = ((v > 0n ? bound : -bound)-grid(x))/v
      if (last < maximum) maximum = last
    }
    if (!i) continue
    const prev = levels[i-1]!, closing = speed(prev)-v
    if (closing <= 0n) continue
    const last = (grid(x)-grid(prev)-1n)/closing
    if (last < maximum) maximum = last
  }
  if (maximum < 1n) return
  const limit = motionLimit(all,k,grid,maximum,speed)
  if (!limit) return
  const bits = BigInt((limit+1n).toString(2).length-1)
  for (const shift of [bits-1n,bits]) {
    if (!shift) continue
    const forward = new Map<number,number>()
    for (const [x,v] of offsets) {
      const n = grid(x)-v+(v<<shift)
      const y = bracket(n,1n).find(candidate => grid(candidate) === n)
      if (y === undefined) break
      forward.set(x,y)
    }
    if (forward.size === offsets.size) yield forward
  }
}

// Recompute all incidence constraints on the entire moved configuration
// before moving one interior level further within its new neighbours.
function* expanded(sources: Rings, output: Rings, k: Axis, target: Set<number>,
  forward: Map<number,number>, windows: Levels[], grid: Grid, bracket: Bracket) {
  const first = motion(sources,output,k,target,forward)
  yield first
  const all = [...first.contours,...first.mapped]
  const at = (x: number) => forward.get(x) ?? x
  for (const [lo,m,hi] of windows) {
    const window: Levels = [at(lo),at(m),at(hi)]
    for (const moved of straightLevels(all,k,window,grid,bracket))
      yield motion(sources,output,k,target,new Map(forward).set(m,moved))
  }
}

// Far from zero a group of subnormals can exhaust the available scale
// just on its common offset. First translate the group toward zero.
// Leave the closest level one tick from zero on its original side:
// snapping it to zero can create a collinearity with a remote edge.
function* recentered(all: Rings, levels: number[], near: number[], k: Axis,
  grid: Grid, bracket: Bracket) {
  const lo = grid(near[0]!), hi = grid(near[near.length-1]!)
  const nearest = lo > 0n ? lo : hi < 0n ? hi : 0n
  const normal = 1n << 52n
  if (abs(nearest) <= hi-lo || abs(lo) >= normal || abs(hi) >= normal) return
  const delta = (nearest > 0n ? 1n : -1n)-nearest
  const shifted = new Map<number,number>()
  for (const x of near) {
    const n = grid(x)+delta
    const y = bracket(n,1n).find(candidate => grid(candidate) === n)
    if (y === undefined) return
    shifted.set(x,y)
  }
  // The shifted levels remain ordered inside the same band. Check the
  // entire translation before recomputing the dilation bounds there.
  if (!motionLimit(all,k,grid,1n,x => shifted.has(x) ? delta : 0n)) return
  const at = (x: number) => shifted.get(x) ?? x
  const rows = all.map(r => relabel(r,k,at))
  const offsets = new Map(near.map(x => [at(x),grid(at(x))] as const))
  for (const map of dilations(rows,levels.map(at),offsets,k,grid,bracket))
    yield new Map(near.map(x => [x,map.get(at(x))!] as const))
}

// A second, source-only level can prevent the output level m from
// moving far enough. Move both relative to a fixed neighbour.
function* adjacentLevels(sources: Rings, output: Rings, tolerance: number,
  k: Axis, grid: Grid, bracket: Bracket): Generator<LevelMapping,void,unknown> {
  const input = values(sources,k), target = values(output,k)
  const levels = [...new Set([...input,...target])].sort((a,b) => a-b)
  let usedZeroAnchor = false
  for (const direction of [1,-1]) for (let i=1; i+1<levels.length; i++) {
    const m = levels[i]!, anchor = levels[i-direction]!, block = levels[i+direction]!
    const end = levels[i+2*direction]
    if (end === undefined || !input.has(m) || !target.has(m) || target.has(block) ||
        Math.abs(block-anchor) > tolerance) continue
    if (anchor === 0) usedZeroAnchor = true
    const offsets = new Map([[m,grid(m)-grid(anchor)],[block,grid(block)-grid(anchor)]])
    const window: Levels = [Math.min(anchor,block),m,Math.max(anchor,block)]
    for (const forward of dilations([...sources,...output],levels,offsets,k,grid,bracket))
      yield* expanded(sources,output,k,target,forward,[window],grid,bracket)
  }
  // A nonzero subnormal anchor can make anchor + 2^k * offset
  // unrepresentable. Include it and any further nearby levels in
  // a common dilation about zero.
  const near = levels.filter(x => Math.abs(x) <= tolerance)
  if (near.length < 3 || near.filter(x => target.has(x)).length < 2) return
  // Skip a band already covered by the fixed-anchor construction.
  if (near.length === 3 && usedZeroAnchor) return
  const windows: Levels[] = []
  for (let i=1; i+1<near.length; i++) {
    const m = near[i]!
    if (input.has(m) && target.has(m)) windows.push([near[i-1]!,m,near[i+1]!])
  }
  const all = [...sources,...output]
  for (const forward of recentered(all,levels,near,k,grid,bracket))
    yield* expanded(sources,output,k,target,forward,windows,grid,bracket)
  const offsets = new Map(near.map(x => [x,grid(x)] as const))
  for (const forward of dilations(all,levels,offsets,k,grid,bracket))
    yield* expanded(sources,output,k,target,forward,windows,grid,bracket)
}

/** Exact, reversible construction candidates for small output rings.
 * The caller certifies the native solve and the mapped-back original,
 * then compares every directed cycle before emitting the unsplit graph. */
export function* levelMappings(sources: Rings, output: Rings, tolerance: number,
  grid: Grid, bracket: Bracket): Generator<LevelMapping,void,unknown> {
  const all = [...sources,...output]
  if (all.reduce((n,r) => n+r.vertices.length,0) > 128) return
  for (const kind of ['affine','split','motion'] as const) for (const k of [0,1] as const) {
    const input = values(sources,k), target = values(output,k)
    const levels = [...new Set([...input,...target])].sort((a,b) => a-b)
    for (let i=1; i+1<levels.length; i++) {
      const lo = levels[i-1]!, m = levels[i]!, hi = levels[i+1]!
      if (!input.has(m) || !target.has(m) || Math.min(m-lo,hi-m) > tolerance) continue
      const middle = (lo+hi)/2
      if (!(lo < middle && middle < hi) || middle === m) continue
      const breaks: Levels = [lo,m,hi]
      const crosses = all.some(r => bends(r,k,breaks))
      if (kind === 'affine' ? crosses : !crosses) continue
      const partition = kind === 'split' ? splitLevels(all,k,breaks,grid,bracket) : all
      if (!partition) continue
      const expected = partition.slice(sources.length)
      const choices = kind === 'motion' ? straightLevels(all,k,breaks,grid,bracket) : [middle]
      for (const moved of choices) {
        yield {
          kind, expected,
          contours:partition.slice(0,sources.length).map(r => change(r,k,m,moved)),
          mapped:expected.map(r => change(r,k,m,moved)),
          undo(native) {
            const actual = values(native,k)
            if (!actual.has(moved)) return
            for (const x of actual) if (lo < x && x < hi && x !== moved) return
            if (kind !== 'motion' && native.some(r => bends(r,k,[lo,moved,hi]))) return
            return native.map(r => change(r,k,moved,m))
          },
        }
      }
    }
  }
  for (const k of [0,1] as const) yield* adjacentLevels(sources,output,tolerance,k,grid,bracket)
  // A tiny rectangle can stay below the area threshold after every
  // single-axis expansion. Try moving both levels together even if
  // the operands are already inside the native coordinate range.
  const limit = Math.min(1e9,tolerance/(32*Number.EPSILON))
  const wider = contractOuterLevels(sources,output,limit,grid,tolerance)
  if (wider) yield wider
}
