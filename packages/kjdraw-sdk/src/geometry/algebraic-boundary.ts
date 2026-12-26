import { AngularCuts, RefineAngle, type Trim } from './angular-cuts.js'
import { eventRunner, type KJContourBackendOptions } from './contour-wasm.js'
import { KJValidationError } from '../errors.js'
import { deepFreeze } from '../utils.js'
import type { KJPlanarContour, KJPlanarContourRequest } from '../planar-contours.js'
import { dyadic } from './planar-certificate.js'
import {
  at, between, compare, covers, endpoint, floorRoot, intersections, overlaps,
  piece, radical, sign, slice, type Hit, type Piece, type Point, type Value,
} from './arc-certificate.js'

/** JSON-safe common-radical point, in units of 2^exponent.
 * Coordinates are (x + u sqrt(r))/w and (y + v sqrt(r))/w. */
export interface KJAlgebraicPoint {
  readonly x: string
  readonly y: string
  readonly u: string
  readonly v: string
  readonly r: string
  readonly w: string
}

/** Directed interval of the outgoing edge at sources[ring].vertices[index].
 * On a circle, index 0 follows its left-to-right half and 1 the return half. */
export interface KJAlgebraicEdge {
  readonly from: number
  readonly to: number
  readonly ring: number
  readonly index: number
  readonly reverse: boolean
}

export interface KJAlgebraicBoundary {
  readonly schema: 'kjdraw.algebraic-boundary.v1'
  readonly operation: 'union' | 'intersection' | 'difference'
  readonly sources: readonly KJPlanarContour[]
  readonly exponent: number
  readonly points: readonly KJAlgebraicPoint[]
  readonly edges: readonly KJAlgebraicEdge[]
  /** Ordered edge indices. Filled material is on the left. */
  readonly loops: readonly (readonly number[])[]
  /** Winding of each loop, in loops order. */
  readonly holes: readonly boolean[]
}

/** A full circle in world coordinates. Its horizontal diameter need
 * not have representable binary64 endpoints. */
export interface KJAlgebraicCircle {
  readonly center: readonly [number,number,number]
  readonly radius: number
  readonly clockwise: boolean
}

export type KJRegionSource = KJPlanarContour | KJAlgebraicCircle
export type KJRegionFillRule = 'evenodd' | 'nonzero'
export type KJRegionOperation = KJAlgebraicBoundary['operation'] | 'xor'

/** A collection of closed walks. Winding is accumulated across all of them. */
export interface KJRegionOperand {
  readonly fillRule: KJRegionFillRule
  readonly contours: readonly KJRegionSource[]
}

export interface KJAlgebraicRegionRequest {
  readonly operation: KJRegionOperation
  readonly operands: readonly [KJRegionOperand, KJRegionOperand]
}

export interface KJAlgebraicRegion extends Omit<KJAlgebraicBoundary,'schema'|'operation'|'sources'> {
  readonly sources: readonly KJRegionSource[]
  readonly schema: 'kjdraw.algebraic-region.v1'
  readonly operation: KJRegionOperation
  /** Ring counts partition the flat sources array in operand order. */
  readonly operands: readonly {readonly fillRule: KJRegionFillRule; readonly count: number}[]
}

/** Reference operands first, then previous results in evaluation order. */
export interface KJRegionStep {
  readonly operation: KJRegionOperation
  readonly left: number
  readonly right: number
}

export interface KJAlgebraicSequenceRequest {
  readonly operands: readonly KJRegionOperand[]
  readonly steps: readonly KJRegionStep[]
}

export interface KJAlgebraicSequence extends Omit<KJAlgebraicRegion,'schema'|'operation'> {
  readonly schema: 'kjdraw.algebraic-sequence.v1'
  readonly steps: readonly KJRegionStep[]
}

type Program = {
  owners: number[]
  count: number
  filled: (winding: number[])=>boolean
}

export interface KJNetworkCurve {
  readonly start: readonly [number,number,number]
  readonly end: readonly [number,number,number]
  readonly bulge: number
}

/** A partial sweep measured in SDK radians, with 2*Math.PI per turn. */
export interface KJNetworkArc extends KJAlgebraicCircle {
  readonly startAngle: number
  readonly endAngle: number
  /** When present, use the original DXF degrees divided by 360 for this phase.
   * Its conversion to SDK radians must match the corresponding angle. */
  readonly startAngleDegrees?: number
  readonly endAngleDegrees?: number
}
export interface KJArcEndpointBounds {
  readonly source: number
  /** Vertex indices in source traversal order. */
  readonly start: number
  readonly end: number
  /** Non-exact tips lie within radius * 2^(3-bits) of the intended tip. */
  readonly bits: number
  /** Tighter bounds when two ordinary endpoints need different precisions. */
  readonly startBits?: number
  readonly endBits?: number
  readonly startExact: boolean
  readonly endExact: boolean
}
export type KJNetworkSource = KJNetworkCurve | KJAlgebraicCircle | KJNetworkArc
export interface KJNetworkUse {
  readonly source: number
  readonly reverse: boolean
  /** Present for center-based circles and arcs. Matches KJAlgebraicEdge.index. */
  readonly half?: 0 | 1
}

export interface KJAlgebraicNetwork {
  readonly schema: 'kjdraw.algebraic-network.v1'
  readonly sources: readonly KJNetworkSource[]
  /** One entry per angle-based ARC, omitted if none are present. */
  readonly angleBounds?: readonly KJArcEndpointBounds[]
  readonly exponent: number
  readonly points: readonly KJAlgebraicPoint[]
  readonly edges: readonly {
    readonly from: number
    readonly to: number
    readonly uses: readonly KJNetworkUse[]
  }[]
  /** Half-edge 2*i follows edge i, 2*i+1 traverses it backwards. */
  readonly walks: readonly (readonly number[])[]
  /** Faces reference walks. Face zero is unbounded. A tree contributes
   * an inner walk to its containing face without removing any area. */
  readonly faces: readonly {readonly shell: number | null; readonly holes: readonly number[]}[]
}

type SharedCuts = {points:Point[];position:Map<Point,number>}
type Source = Piece & { raw: number[]; disk?: boolean; trim?: Trim; box: Box; index: number; cuts: Point[]; sharedCuts?:SharedCuts }
type Span = { source: Source; lo: Value; hi: Value; reverse: boolean }
type Atom = Span & { a: number; b: number }
const zero: Value = {a:0n,b:0n,r:0n,w:1n}
const one: Value = {...zero,a:1n}
const X = (p: Point): Value => ({a:p.x,b:p.u,r:p.r,w:p.w})
const Y = (p: Point): Value => ({a:p.y,b:p.v,r:p.r,w:p.w})
const cmp = (a: Point,b: Point) => compare(X(a),X(b)) || compare(Y(a),Y(b))
function reject(reason: string, code = 'invalid_input'): never {
  throw new KJValidationError('Algebraic Boolean refused: '+reason,{status:'refused',code,reason})
}

// Invert the rational arc parametrization. In the chord basis let
// X = dot(P-A,D), Y = cross(D,P-A), k = m/n. The strictly increasing
// parameter is (2kX+(1-k²)Y)/(2kX-2k²Y). It works across a major arc
// even when projection on the chord changes direction twice.
function parameter(e: Piece,p: Point): Value {
  const x = p.x-e.a.x*p.w, y = p.y-e.a.y*p.w
  const a = e.dx*x+e.dy*y, b = e.dx*p.u+e.dy*p.v
  if (!e.m) return {a,b,r:p.r,w:p.w*(e.dx*e.dx+e.dy*e.dy)}
  if (!radical(x,p.u,p.r) && !radical(y,p.v,p.r)) return zero
  const c = e.dx*y-e.dy*x, d = e.dx*p.v-e.dy*p.u
  const m = e.m, n = e.n, h = n*n-m*m, k = 2n*m*n
  const A = k*a+h*c, B = k*b+h*d, C = k*a-2n*m*m*c, D = k*b-2n*m*m*d
  const r = p.r, den = C*C-D*D*r
  if (!den) {
    // The conjugate denominator can be zero for a rational point.
    const root = floorRoot(r), w = C+D*root
    if (!w || root*root !== r) reject('singular parameter','validation_failed')
    return {...zero,a:w<0n?-(A+B*root):A+B*root,w:w<0n?-w:w}
  }
  const s = den < 0n ? -1n : 1n
  return {a:s*(A*C-B*D*r),b:s*(B*C-A*D),r,w:s*den}
}

function probe(s: Span): Point {
  const t = between(s.lo,s.hi)
  if (!t) reject('span isolation budget','precision_exhausted')
  const {m,n,dx,dy,a} = s.source
  const u = t.x, v = t.d-u
  const w = n*n*t.d*t.d + m*m*(u-v)*(u-v)
  const along = u*(n*n*t.d+m*m*(u-v)), normal = 2n*m*n*u*v
  return {x:a.x*w+along*dx+normal*dy,y:a.y*w+along*dy-normal*dx,u:0n,v:0n,r:0n,w}
}

// Integer upper bounds. Minor arcs remain inside the swept chord
// strip, major arcs inside a disk about the midpoint of radius equal
// to the sagitta. Use the L1 chord length and round the pad upward.
type Box = { left: bigint; right: bigint; low: bigint; high: bigint }
// Bounds on doubled centers and diameters for subtrees consisting
// solely of center-based disks and ARC trims. All values are integral.
type DiskBounds = {x0:bigint;x1:bigint;y0:bigint;y1:bigint;small:bigint;large:bigint}
type Tree = Box & {family?: AngularCuts | undefined;disks?: DiskBounds | undefined} & ({ leaf: Source } | { children: [Tree, Tree] })
const min = (a: bigint,b: bigint) => a<b?a:b
const max = (a: bigint,b: bigint) => a>b?a:b
const abs = (a: bigint) => a<0n?-a:a
function bounds(e: Piece): Box {
  const {a,b,dx,dy,m,n} = e
  const pad = (abs(m)*(abs(dx)+abs(dy))+2n*n-1n)/(2n*n)
  return {left:min(a.x,b.x)-pad,right:max(a.x,b.x)+pad,
    low:min(a.y,b.y)-pad,high:max(a.y,b.y)+pad}
}

// Use a finer integer lattice only for network searches. All rounding
// is outward. Its precision affects pruning efficiency, never incidence.
const trimUnit=1n<<64n
const sqrt2Scaled=floorRoot(2n*trimUnit*trimUnit)
const sqrt3Scaled=floorRoot(3n*trimUnit*trimUnit)
function floorQuotient(n:bigint,d:bigint) { return n<0n ? -((-n+d-1n)/d) : n/d }
// Eighth turns use sqrt(2), while exact 30/60 degree tips use sqrt(3).
// Rational proxies and the true tips are within the certified
// angular displacement. Exact tips require no displacement.
function tipBox(p:Point,r:bigint,owner:AngularCuts):Box {
  // Individual near-quadrant endpoints can have tighter enclosures.
  const bits=owner.proxyBits(p)
  const pad=bits ? -floorQuotient(-r*trimUnit,1n<<BigInt(bits-3)) : 0n
  const root=!p.r ? 0n : p.r===2n ? sqrt2Scaled : p.r===3n ? sqrt3Scaled : floorRoot(p.r*trimUnit*trimUnit)
  const x=p.x*trimUnit+p.u*root,y=p.y*trimUnit+p.v*root
  return {left:floorQuotient(x+min(p.u,0n),p.w)-pad,right:-floorQuotient(-x-max(p.u,0n),p.w)+pad,
    low:floorQuotient(y+min(p.v,0n),p.w)-pad,high:-floorQuotient(-y-max(p.v,0n),p.w)+pad}
}

// A possible contact with a proxy interval must be on the circle of
// the other source, even if far outside that source's actual trim.
// DiskBounds stores doubled centers and diameters. Align these to the
// finer grid and bound both extremes of squared distance between the
// two rectangles. Strict tests retain exact and near tangencies.
function mayReachTip(box:Box,d:DiskBounds) {
  const scale=trimUnit/2n
  const x0=d.x0*scale-box.right, x1=d.x1*scale-box.left
  const y0=d.y0*scale-box.high, y1=d.y1*scale-box.low
  const dx=max(0n,max(x0,-x1)),dy=max(0n,max(y0,-y1))
  const large=d.large*scale
  if (dx*dx+dy*dy>large*large) return false
  const ux=max(x1,-x0),uy=max(y1,-y0),small=d.small*scale
  return ux*ux+uy*uy>=small*small
}

// Adjacent enclosures on each half are disjoint after orderedHalf.
// Binary search either certifies the order or requests refinement.
function checkTrimSupports(edges:Source[],retry?:TipRequests,representatives=edges) {
  type Half={source:Source;tips:Point[]}
  const halves=new Map<number,Half>()
  for (const s of edges) {
    const trim=s.trim
    if (!trim) continue
    const id=2*trim.owner.group+Number(sign(s.m)===sign(s.dx))
    let h=halves.get(id)
    if (!h) {
      h={source:s,tips:[]}
      halves.set(id,h)
    }
    if (trim.owner.proxyBits(trim.start)) h.tips.push(trim.start)
    if (trim.owner.proxyBits(trim.end)) h.tips.push(trim.end)
  }
  const rows=[...halves.values()]
  if (rows.length<2 && !retry) return
  const lookup=new Map<Source,Half>()
  for (const h of rows) {
    if (h.tips.length>1) h.tips=[...new Set(h.tips)].sort(cmp)
    lookup.set(h.source,h)
  }
  function check(h:Half,p:Point) {
    const owner=h.source.trim!.owner
    try {
      let lo=0,hi=h.tips.length
      while (lo<hi) {
        const k=(lo+hi)>>>1
        if (owner.order(h.tips[k]!,p)<0) lo=k+1
        else hi=k
      }
    } catch (error) {
      if (!retry || !(error instanceof RefineAngle)) throw error
      requestPrecision(retry,error)
    }
  }
  // On a retry, collect the ambiguous orders on *all* supports in
  // one pass. Ordinary curves already have conservative boxes on the
  // fine grid. Coincident bulge arcs can supply either endpoint.
  if (retry) {
    const ordinary=representatives.filter(e=>!e.trim)
    if (ordinary.length) {
      const index=tree(ordinary)
      for (const h of rows) {
        const a=h.source,r=abs(a.dx)/2n
        // Each candidate supplies all its roots, and check searches
        // every uncertain tip on this half. Query the pair only once.
        const visited=new Set<Source>()
        for (const tip of h.tips) {
          const box=tipBox(tip,r,a.trim!.owner)
          function scan(node:Tree) {
            if (node.right<box.left || node.left>box.right || node.high<box.low || node.low>box.high) return
            if ('leaf' in node) {
              const b=node.leaf
              if (visited.has(b)) return
              visited.add(b)
              for (const p of intersections(a,b)??[at(b.a),at(b.b)])
                if (covers(a,p) && covers(b,p)) check(h,p)
            } else for (const child of node.children) scan(child)
          }
          scan(index)
        }
      }
    }
    if (rows.length<2) return
  }
  // The half-diameter representatives share the same supports as
  // their trims. Reuse a common radical axis for this pass too, or a
  // single duplicated trim could force a quadratic support scan.
  const sources=rows.map(h=>h.source),pencil=circlePencil(sources,true)
  if (pencil) for (const {p,incident} of pencil.contacts)
    for (const e of incident) check(lookup.get(e)!,p)
  if (pencil && !pencil.other) return
  const index=tree(sources)
  function visit(node:Tree,h:Half,box:Box,visited:Set<AngularCuts>) {
    const a=h.source
    if (node.family===a.trim!.owner || !mayReachTip(box,node.disks!)) return
    if ('leaf' in node) {
      const b=node.leaf,owner=b.trim!.owner
      if (visited.has(owner)) return
      visited.add(owner)
      // Certify against the whole opposing support. Its occupied half
      // matters for subdivision, but cannot change proxy ordering.
      for (const p of intersections(a,b)??[]) if (covers(a,p)) check(h,p)
    } else {
      for (const child of node.children) visit(child,h,box,visited)
    }
  }
  // Directed queries. Even a half with no proxies must remain in the
  // index as a potential support for another half's uncertain tips.
  for (const h of rows) {
    const a=h.source,search=pencil?.members.has(a) ? pencil.other : index
    if (!search || !h.tips.length) continue
    const owner=a.trim!.owner,r=abs(a.dx)/2n
    // A box spanning distant trims includes the empty space between
    // them. Query individual tips, then test both roots once per circle.
    const visited=new Set<AngularCuts>()
    for (const tip of h.tips) visit(search,h,tipBox(tip,r,owner),visited)
  }
}

function boundTrims(edges:Source[]) {
  for (const e of edges) {
    const t=e.trim
    if (!t) {
      // Recompute on every retry. Non-angular rows may be reused.
      const b=bounds(e)
      e.box={left:b.left*trimUnit,right:b.right*trimUnit,low:b.low*trimUnit,high:b.high*trimUnit}
      continue
    }
    const r=abs(e.dx)/2n, owner=t.owner
    const cx=e.a.x+e.dx/2n
    const a=tipBox(t.start,r,owner),b=tipBox(t.end,r,owner)
    const left=min(a.left,b.left),right=max(a.right,b.right)
    let low=min(a.low,b.low),high=max(a.high,b.high)
    // Horizontal diameter splits make x monotone. Only y can have
    // an interior extremum and it must occur on the vertical diameter.
    if (left<=cx*trimUnit && cx*trimUnit<=right) {
      if (sign(e.m)===sign(e.dx)) low=(e.a.y-r)*trimUnit
      else high=(e.a.y+r)*trimUnit
    }
    e.box={left,right,low,high}
  }
}

function tree(ring: Source[]): Tree {
  if (ring.length===1) {
    const leaf=ring[0]!
    const node: Tree={...leaf.box,leaf,family:leaf.trim?.owner}
    if (leaf.disk) {
      const x=leaf.a.x+leaf.b.x,y=2n*leaf.a.y,d=abs(leaf.dx)
      node.disks={x0:x,x1:x,y0:y,y1:y,small:d,large:d}
    }
    return node
  }
  const box = ring.reduce(({left,right,low,high},{box:b})=>({
    left:min(left,b.left),right:max(right,b.right),low:min(low,b.low),high:max(high,b.high)
  }),ring[0]!.box)
  const horizontal = box.right-box.left >= box.high-box.low
  const center = ({box:b}:Source) => horizontal ? b.left+b.right : b.low+b.high
  // Tie-break on diameter for concentric supports regardless of input
  // order. Keep the source order for non-disk trees.
  const disksOnly=ring.every(s=>s.disk)
  const sorted = ring.slice().sort((a,b)=>sign(center(a)-center(b)) ||
    (disksOnly ? sign(abs(a.dx)-abs(b.dx)) : 0))
  const mid = sorted.length>>1
  const a=tree(sorted.slice(0,mid)),b=tree(sorted.slice(mid))
  const l=a.disks,r=b.disks
  const disks=l && r ? {
    x0:min(l.x0,r.x0),x1:max(l.x1,r.x1),y0:min(l.y0,r.y0),y1:max(l.y1,r.y1),
    small:min(l.small,r.small),large:max(l.large,r.large),
  } : undefined
  return {...box,children:[a,b],family:a.family===b.family?a.family:undefined,disks}
}

// An upper bound on every center distance below this node can prove
// strict containment in either direction. Equality may be an internal
// tangency. Never use this rejection in a winding or face query.
function strictlyNested(e: Source,d: DiskBounds) {
  const diameter=abs(e.dx)
  const gap=max(d.small-diameter,diameter-d.large)
  if (gap<=0n) return false
  const x=e.a.x+e.b.x,y=2n*e.a.y
  const dx=max(x-d.x0,d.x1-x),dy=max(y-d.y0,d.y1-y)
  return dx*dx+dy*dy<gap*gap
}

function boxesMeet(a:Box,b:Box) {
  return a.right>=b.left && a.left<=b.right && a.high>=b.low && a.low<=b.high
}

function candidates(index: Tree,e: Source,result: Source[]) {
  const family=e.trim?.owner
  // Trims on this circle already have all their shared endpoints.
  if (family && index.family===family) return
  if (!boxesMeet(index,e.box)) return
  if ('leaf' in index) result.push(index.leaf)
  else {
    if (e.disk && index.disks && strictlyNested(e,index.disks)) return
    for (const child of index.children) candidates(child,e,result)
  }
}

function ray(index: Tree,p: Point,result: Source[],vertical: boolean) {
  if (p.x>index.right*p.w || p.y>index.high*p.w ||
      (vertical ? p.x<index.left*p.w : p.y<index.low*p.w)) return
  if ('leaf' in index) result.push(index.leaf)
  else for (const child of index.children) ray(child,p,result,vertical)
}

// Evaluate both local sides of a span, including every incident copy
// of coincident edges. A probe is strictly between consecutive contacts.
// Pick a coordinate axis transverse to its tangent. The orthogonal axis
// at order epsilon^2 breaks ties at remote chord and endpoint events.
function sides(atom: Atom, index: Tree, program: Program) {
  const p = probe(atom), e = atom.source, c = e.circle
  const dx = c ? BigInt(sign(e.m))*(c.y*p.w-c.w*p.y) : e.dx
  const dy = c ? BigInt(sign(e.m))*(c.w*p.x-c.x*p.w) : e.dy
  const nx = dx ? 0n : BigInt(-sign(dy)), ny = BigInt(sign(dx))
  if (!nx && !ny) reject('undefined tangent','validation_failed')
  const vertical = index.high-index.low < index.right-index.left
  const near: Source[] = []
  ray(index,p,near,vertical)
  // Direction is (nx,ny) in world coordinates. Primary and secondary
  // displacements both change sign for the opposite side. In the rotated
  // frame (y,-x) cast the same positive horizontal ray.
  const sy = vertical ? -nx || ny : ny || nx
  const left = Array<number>(program.count).fill(0), right = Array<number>(program.count).fill(0)
  for (const f of near) {
    const i = program.owners[f.ring]!
    const x = p.x-p.w*f.a.x, y = p.y-p.w*f.a.y
    const cross = f.dx*y-f.dy*x
    const delta = f.dx*ny-f.dy*nx || f.dx*nx+f.dy*ny
    const l = cross ? cross>0n : delta>0n
    const r = cross ? cross>0n : delta<0n
    const h = vertical ? -x : y, d = vertical ? -f.dx : f.dy
    if (d) {
      const end = h-d*p.w
      if (((h || sy)<0n)!==((end || sy)<0n) && l===(d>0n)) left[i]! += sign(d)
      if (((h || -sy)<0n)!==((end || -sy)<0n) && r===(d>0n)) right[i]! += sign(d)
    }
    const circle = f.circle
    if (!circle) continue
    // A circular segment adds its signed cap to the oriented chord.
    // On its supporting circle use the directional derivative. A zero
    // derivative on the active arc would contradict transverse probing.
    const power = circle.w*(p.x*p.x+p.y*p.y)-2n*p.w*(circle.x*p.x+circle.y*p.y)+circle.c*p.w*p.w
    const grad = power || (circle.w*p.x-circle.x*p.w)*nx+(circle.w*p.y-circle.y*p.w)*ny
    if (!grad && covers(f,p)) reject('unresolved transverse probe','validation_failed')
    if (grad<0n && l===(f.m<0n)) left[i]! += sign(f.m)
    if ((power || -grad)<0n && r===(f.m<0n)) right[i]! += sign(f.m)
  }
  return {left,right}
}

// The lowest crossing of a CCW loop goes right. Use a rational
// abscissa between critical values to avoid vertex and tangent ties.
function clockwise(spans: Span[],points: Point[]): boolean {
  const xs = points.map(X)
  for (const {source,lo,hi} of spans) {
    const c=source.circle
    if (!c) continue
    for (const b of [-1n,1n]) {
      const p={x:c.x,y:c.y,u:b,v:0n,r:c.rr,w:c.w}
      if (!covers(source,p)) continue
      const t=parameter(source,p)
      if (compare(t,lo)>0 && compare(t,hi)<0) xs.push(X(p))
    }
  }
  xs.sort(compare)
  for (let i=1;i<xs.length;i++) {
    const l = xs[i-1]!, r = xs[i]!
    if (!compare(l,r)) continue
    const q = between(l,r)
    if (!q) reject('orientation isolation budget','precision_exhausted')
    let lowest: Hit | undefined, winding = 0, total = 0
    for (const s of spans) {
      const hits: Hit[] = []
      slice(s.source,q.x,q.d,hits)
      for (const h of hits) {
        const t = parameter(s.source,{x:q.x*(h.w/q.d),y:h.a,u:0n,v:h.b,w:h.w,r:h.r})
        if (compare(s.lo,t)>=0 || compare(s.hi,t)<=0) continue
        const delta = s.reverse ? -h.delta : h.delta
        total += delta
        if (!lowest || compare(h,lowest)<0) { lowest=h; winding=delta }
      }
    }
    if (total) reject('unbalanced loop','validation_failed')
    if (lowest) return winding<0
  }
  return reject('empty interior')
}

function sources(rings: readonly KJRegionSource[],simple: boolean,open=false) {
  // Lift the radius separately. Adding it to the center in binary64,
  // even only to find the seam, can collapse a disk to a point.
  let exponent = 0
  const include = (v: number) => { exponent=Math.min(exponent,dyadic(v)[1]) }
  for (const r of rings) {
    if ('center' in r) {
      include(r.center[0]); include(r.center[1]); include(r.radius)
    } else for (const {point} of r.vertices) {
      include(point[0]); include(point[1])
    }
  }
  const lift = (value: number) => {
    const [m,e]=dyadic(value)
    return m<<BigInt(e-exponent)
  }
  const inputs = rings.map((ring,id) => {
    if ('center' in ring) {
      const [cx,cy] = ring.center
      const x=lift(cx), y=lift(cy), r=lift(ring.radius)
      const turn=ring.clockwise ? -1 : 1
      const ends=[{x:x-r,y},{x:x+r,y}]
      return ends.map((a,index): Source=>{
        const b=ends[1-index]!
        const e=piece(a,b,id,BigInt(turn),1n)
        const raw=[cx,cy,ring.radius,turn,index]
        return {...e,raw,disk:true,box:bounds(e),index,cuts:[at(a),at(b)]}
      })
    }
    const vs=ring.vertices
    const points = vs.map(({point:[x,y]})=>({x:lift(x),y:lift(y)}))
    if (simple && new Set(points.map(p => p.x+','+p.y)).size!==points.length) reject('repeated vertex')
    return points.flatMap((a,index): Source[] => {
      if (open && index===points.length-1) return []
      const b = points[(index+1)%points.length]!
      const [k,t] = dyadic(vs[index]!.bulge ?? 0)
      // Explicit closure and repeated straight vertices change neither
      // winding nor support. Keep the original outgoing edge indices.
      if (a.x===b.x && a.y===b.y) {
        if (k) reject('zero-length circular chord')
        return []
      }
      const e=piece(a,b,id,k<<BigInt(Math.max(t,0)),1n<<BigInt(Math.max(-t,0)))
      const p=vs[index]!, q=vs[(index+1)%vs.length]!
      const raw=[p.point[0],p.point[1],p.bulge??0,q.point[0],q.point[1]]
      return [{...e,raw,box:bounds(e),index,cuts:[at(a),at(b)]}]
    })
  })
  return {inputs,exponent}
}

// Dyadics arrive from the native intersection predicate before rounding.
// Move the odd bit of the radical exponent under the square root and
// lift all the remaining powers of two to one common positive denominator.
function nativePoint(row: unknown, exponent: number): Point {
  if (!Array.isArray(row) || row.length!==6) return reject('native root','validation_failed')
  function read(v: unknown): [bigint,number] {
    if (!Array.isArray(v) || v.length!==2 || typeof v[0]!=='string' || v[0].length>16384 ||
        !/^-?[0-9a-f]+$/.test(v[0]) || !Number.isInteger(v[1]) || Math.abs(v[1])>32768)
      return reject('native dyadic','validation_failed')
    const h = v[0]
    return [h.startsWith('-') ? -BigInt('0x'+h.slice(1)) : BigInt('0x'+h),v[1]]
  }
  const x=read(row[0]), y=read(row[1]), u=read(row[2]), v=read(row[3])
  const [delta,t]=read(row[4]), w=read(row[5])
  if (delta<0n || w[0]<=0n) return reject('native radical','validation_failed')
  const power=Math.floor(t/2)
  const base=Math.min(w[1],x[1]-exponent,y[1]-exponent,u[1]+power-exponent,v[1]+power-exponent)
  const lift=([k,e]: [bigint,number], shift=0) => k<<BigInt(e+shift-exponent-base)
  return { x:lift(x), y:lift(y), u:lift(u,power), v:lift(v,power),
    r:delta<<BigInt(t-2*power), w:lift(w,exponent) }
}

// Recompute the support intersections by implicit elimination. Compare
// the complete trimmed set, including multiplicity, before using the
// native algebraic coordinates. No binary64 rounding or epsilon here.
function decodeEvents(e: Source,f: Source,row: unknown,exponent: number) {
  const reference=intersections(e,f)?.filter(p=>covers(e,p) && covers(f,p))
  if (row===null && !reference) return undefined
  if (!reference || !Array.isArray(row) || row.length!==reference.length)
    return reject('native contact count','validation_failed')
  const roots=row.map(r=>nativePoint(r,exponent)).sort(cmp)
  reference.sort(cmp)
  if (roots.some((p,i)=>cmp(p,reference[i]!))) reject('native contact disagreement','validation_failed')
  return roots
}

// The native event API sees only a compact table for the current
// batch of pairs. The whole arrangement is bounded by its source
// intervals after splitting, including repeated uses.
export const arrangementSpanLimit=131072

// Repeated proper crossings can have arbitrarily high valence. When
// both directed intervals already have the same rational parameter
// scheduled, the pair adds no cut. Strict interior parameters ensure
// that endpoint ownership cannot suppress either earlier insertion.
type LineCut = { n: bigint; d: bigint }
function lineEvents(e: Source,f: Source,last: Map<Source,LineCut> | null) {
  const d=e.dx*f.dy-e.dy*f.dx
  if (d && sharedTip(e,f)) return false
  const x=f.a.x-e.a.x,y=f.a.y-e.a.y
  const a=x*f.dy-y*f.dx,b=x*e.dy-y*e.dx
  if (!d) return !b // retain collinear overlaps and endpoint contacts
  const lo=min(0n,d), hi=max(0n,d)
  if (a<lo || a>hi || b<lo || b>hi) return false
  // A T-junction still needs a cut on one edge. A same-ring crossing
  // in simple mode must be diagnosed even if both cuts already exist.
  if (!last || !a || a===d || !b || b===d) return true
  const seen=(edge: Source,n: bigint)=>{
    const prev=last.get(edge)
    if (prev && prev.n*d===n*prev.d) return true
    last.set(edge,{n,d})
    return false
  }
  const first=seen(e,a), second=seen(f,b)
  return !first || !second
}

type Direction = { x: bigint; y: bigint; w: bigint }

// For a full disk the doubled center and diameter are already integral.
// At tangency, the direction from each center to the contact is rational.
// Keep at most one previously scheduled direction per half. Forgetting
// it only costs an extra event. A hit on both halves means both cuts
// will already be delivered by earlier pairs in this partition.
function diskEvents(e: Source,f: Source,last: Map<Source,Direction>) {
  const x=(f.a.x+f.b.x)-(e.a.x+e.b.x), y=2n*(f.a.y-e.a.y)
  const r=abs(e.dx), s=abs(f.dx)
  if (!x && !y) return r===s
  const d=x*x+y*y, inner=(r-s)*(r-s), outer=(r+s)*(r+s)
  if (d<inner || d>outer) return false
  if ((d!==inner && d!==outer) || e.trim || f.trim) return true
  if (!y) return false // existing diameter endpoints on both circles
  const a=d===inner ? r-s : r+s, b=d===inner ? a : -a
  if (sign(e.m)*sign(e.dx)*sign(y)*sign(a)>0 ||
      sign(f.m)*sign(f.dx)*sign(y)*sign(b)>0) return false
  const seen=(edge: Source,w: bigint)=>{
    const prev=last.get(edge)
    if (prev && x*prev.w===prev.x*w && y*prev.w===prev.y*w) return true
    last.set(edge,{x,y,w})
    return false
  }
  const first=seen(e,a), second=seen(f,b)
  return !first || !second
}

// Parameterize the line segment by t in [0,1]. Its power with
// respect to the supporting circle is an upward quadratic. Strict
// endpoint signs and the location of its minimum can rule out a
// contact without evaluating any radical. Preserve tangent roots.
function lineArcEvents(line: Source,arc: Source) {
  const c=arc.circle!
  const x=c.w*line.a.x-c.x,y=c.w*line.a.y-c.y
  const h=x*line.dx+y*line.dy, length=line.dx*line.dx+line.dy*line.dy
  const a=x*x+y*y-c.rr,b=a+c.w*(2n*h+c.w*length)
  if (a<0n && b<0n) return false
  if (a>0n && b>0n) return h<0n && -h<c.w*length && a*length<=h*h
  if (!arc.trim && sharedTip(line,arc)) {
    // One root is at the shared tip. Retain the other root if it
    // lies on the segment, including an endpoint on the open arc.
    if (!a && !b) return true
    return !a ? b>0n && h<0n : a>0n && h+c.w*length>0n
  }
  return true
}

// A box overlap is only a broad-phase hit. The tests below must prove
// that no new cut or overlap is possible. Never prune from the winding
// or section trees: a containing circle still changes the face labels.
function needsEvents(e: Source,f: Source,last: Map<Source,Direction>,lines: Map<Source,LineCut> | null) {
  // Distinct circular supports meet at most twice. When the same
  // chord exhausts both contacts neither arc needs another vertex.
  // Keep coincident supports for overlap and simple-ring checks.
  if (e.circle && f.circle && !e.trim && !f.trim) {
    if (e.a.x===f.a.x && e.a.y===f.a.y && e.b.x===f.b.x && e.b.y===f.b.y &&
        e.m*f.n!==f.m*e.n) return false
    if (e.a.x===f.b.x && e.a.y===f.b.y && e.b.x===f.a.x && e.b.y===f.a.y &&
        e.m*f.n!==-f.m*e.n) return false
  }
  if (e.disk && f.disk) return diskEvents(e,f,last)
  const c=e.circle,d=f.circle
  if (c && d) {
    // With denominator (c.w*d.w)^2, A and B are squared radii and
    // D is the squared center separation. Intersections require
    // (sqrt(A)-sqrt(B))^2 <= D <= (sqrt(A)+sqrt(B))^2.
    const x=c.x*d.w-d.x*c.w, y=c.y*d.w-d.y*c.w
    const a=c.rr*d.w*d.w, b=d.rr*c.w*c.w
    if (!x && !y) return a===b
    const delta=x*x+y*y-a-b
    const disc=4n*a*b-delta*delta
    if (disc<0n) return false
    if (disc || e.trim || f.trim) return true
    // Distinct tangent circles have exactly one contact. When it is
    // already an endpoint of both arcs, it will be interned with all
    // other cuts without a new root. Trims require angular ordering.
    return !sharedTip(e,f)
  }
  if (c) return lineArcEvents(f,e)
  if (d) return lineArcEvents(e,f)
  return lineEvents(e,f,lines)
}
function sharedTip(e: Piece,f: Piece) {
  return (e.a.x===f.a.x && e.a.y===f.a.y) || (e.a.x===f.b.x && e.a.y===f.b.y) ||
    (e.b.x===f.a.x && e.b.y===f.a.y) || (e.b.x===f.b.x && e.b.y===f.b.y)
}

// After a low-yield run of candidate pairs, reserve only genuinely
// new cuts. The reservation coordinates never enter the output: the
// native batch must still supply and validate each selected event.
// Source-local ordering includes earlier batches and pending requests.
function cutPlanner(edges: Source[],spans: number,simple: boolean,
    ends: (e: Source)=>Point[],active: (e: Source,p: Point)=>boolean) {
  const planned=new Map(edges.map(e=>[e,e.cuts.slice().sort(cmp)] as const))
  function reserve(e: Source,p: Point) {
    const points=planned.get(e)!
    let l=0,r=points.length
    while (l<r) {
      const i=(l+r)>>>1
      const order=cmp(points[i]!,p)
      if (!order) return false
      if (order<0) l=i+1
      else r=i
    }
    if (++spans>arrangementSpanLimit) reject('subdivision budget','unsupported_geometry')
    points.splice(l,0,p)
    return true
  }

  // For a fixed circle, a radical axis determines the entire pair of
  // possible contacts. Cache an axis only after every active root on
  // that source is covered. Two halves of a disk may see different
  // roots. Equal axes alone do not imply a shared cut on either half.
  type Axis = {x:bigint;y:bigint;c:bigint}
  const complete=new Map<Source,Axis>()
  function matches(e: Source,a: Axis) {
    const b=complete.get(e)
    if (!b || a.x*b.y!==b.x*a.y) return false
    return a.x ? a.x*b.c===b.x*a.c : a.y*b.c===b.y*a.c
  }
  const needsCut=(e: Source,f: Source)=>{
    const same=simple && e.ring===f.ring
    let axis: Axis | undefined
    const a=e.circle,b=f.circle
    if (a && b && !same) {
      const x=a.x*b.w-b.x*a.w,y=a.y*b.w-b.y*a.w
      if (x || y) {
        axis={x,y,c:b.c*a.w-a.c*b.w}
        if (matches(e,axis) && matches(f,axis)) return false
      }
    }
    const roots=intersections(e,f)
    if (same && !roots && overlaps(e,f)) reject('overlapping edges')
    let readyE=true,readyF=true,fresh=false
    for (const p of roots ?? [...ends(e),...ends(f)]) {
      // Only compare angular tips with events on both untrimmed spans,
      // just as the native batch does. An irrelevant root can be
      // arbitrarily close to a tip on the other supporting circle.
      if (roots && (e.trim || f.trim) && (!covers(e,p) || !covers(f,p))) {
        readyE=readyF=false
        continue
      }
      const left=active(e,p),right=active(f,p)
      if (left && right) {
        if (same) {
          if (!endpoint(e,p) || !endpoint(f,p)) reject('self-intersection')
        } else {
          const newE=reserve(e,p),newF=reserve(f,p)
          if (newE || newF) fresh=true
        }
      } else if (left) readyE=false
      else if (right) readyF=false
    }
    if (axis && readyE) complete.set(e,axis)
    if (axis && readyF) complete.set(f,axis)
    return fresh
  }
  function verify() {
    for (const [e,expected] of planned) {
      const actual=e.cuts.length===2 ? e.cuts.slice().sort(cmp) : e.cuts
      if (actual.length!==expected.length || actual.some((p,i)=>cmp(p,expected[i]!)))
        reject('incomplete reserved cuts','validation_failed')
    }
  }
  return {needsCut,verify}
}

// A large pencil of lines has quadratic box overlap but only one
// junction. Sampling only proposes a hub. Membership and every cut
// are certified separately. Keep one segment per unoriented support,
// so all pairs within the selected set meet exactly at that point.
// Collinear segments left out of the set still use the full event path.
function lineJunction(edges: Source[],minimum=512) {
  if (edges.length<minimum) return
  const lines=edges.filter(e=>!e.circle)
  if (lines.length<minimum) return
  const on=(e:Source,p:Point)=>{
    const x=p.x-e.a.x*p.w,y=p.y-e.a.y*p.w
    return e.dx*y===e.dy*x && covers(e,p)
  }
  function* proposals() {
    const sample=Array.from({length:16},(_,i)=>lines[Math.floor(i*lines.length/16)]!)
    for (const [i,a] of sample.entries()) {
      const b=sample[(i+1)%sample.length]!
      const p=intersections(a,b)?.[0]
      if (p && on(a,p) && on(b,p) && sample.filter(e=>on(e,p)).length>=8) {
        yield p
        break
      }
    }
    // Outliers can occupy every sample position. Pair disjoint input
    // slots and cancel unequal rational intersections. A strict majority
    // among the pairs survives cancellation regardless of input order.
    let candidate:Point|undefined, votes=0
    for (let i=1;i<lines.length;i+=2) {
      const a=lines[i-1]!, b=lines[i]!, p=intersections(a,b)?.[0]
      if (!p || !on(a,p) || !on(b,p)) continue
      if (!votes) candidate=p
      votes+=cmp(candidate!,p) ? -1 : 1
    }
    if (candidate && votes) yield candidate
  }
  for (const p of proposals()) {
    const members=new Set<Source>(), directions=new Set<string>()
    const cuts: Source[]=[]
    for (const e of lines) {
      if (!on(e,p)) continue
      let u=abs(e.dx),v=abs(e.dy)
      while (v) [u,v]=[v,u%v]
      const d=(e.dx || e.dy)<0n ? -u : u
      const key=(e.dx/d)+','+(e.dy/d)
      if (directions.has(key)) continue
      directions.add(key)
      members.add(e)
      if (!endpoint(e,p)) cuts.push(e)
    }
    if (members.size<lines.length/4) continue
    const other=edges.filter(e=>!members.has(e))
    // Pair interior segments once each. For an odd count use a
    // different member as the final witness. Two already shared
    // endpoints need no construction. All other selected roots still
    // come from WASM and must pass the same independent comparison.
    const required=cuts.length
    if (required%2) {
      for (const e of members) if (e!==cuts.at(-1)) { cuts.push(e); break }
    }
    return {members,cuts,required,siblings:undefined,other:other.length ? tree(other) : undefined}
  }
}

// Parallel lines and concentric arcs can have pairwise overlapping
// boxes but disjoint supports. Find a dominant direction or center by
// cancellation. Only certified members may skip cross-support queries.
function supportGroups(edges:Source[],mixed=false) {
  function related(a:Source,b:Source) {
    const c=a.circle,d=b.circle
    if (!c || !d) return !c && !d && a.dx*b.dy===a.dy*b.dx
    return c.x*d.w===d.x*c.w && c.y*d.w===d.y*c.w
  }
  let anchor=edges[0]!, votes=0
  for (const e of edges) {
    if (!votes) anchor=e
    votes+=related(anchor,e) ? 1 : -1
  }
  if (!votes) return
  const c=anchor.circle
  const groups=new Map<string,Source[]>()
  for (const e of edges) {
    if (!related(anchor,e)) continue
    // All radii use one denominator, including arbitrary bulge arcs.
    // A signed offset distinguishes opposite parallel lines.
    const key=c ? (e.a.x*c.w-c.x)**2n+(e.a.y*c.w-c.y)**2n
      : anchor.dx*e.a.y-anchor.dy*e.a.x
    const id=key.toString()
    const group=groups.get(id)??[]
    group.push(e)
    groups.set(id,group)
  }
  const index=supportIndex([...groups.values()],mixed)
  if (index.members.size<edges.length/4) return
  return {anchor,...index}
}

function supportIndex(groups:Source[][],mixed:boolean) {
  const index=new Map<Source,Source[]|Tree>()
  for (const group of groups) {
    // As in candidates(), trims with a common owner already share
    // every endpoint. Keep even long chains in the mixed sweep without
    // enumerating their internal pairs. Bulge copies still need events.
    const owner=group[0]!.trim?.owner
    const shared=owner && group.every(e=>e.trim?.owner===owner)
    if (!mixed && !shared && (groups.length<16 || group.length>8)) continue
    // In a mixed sweep, a long chain must still participate in queries
    // against the other supports. Index its own overlaps independently.
    const same=shared ? [] : group.length>8 ? tree(group) : group
    for (const e of group) index.set(e,same)
  }
  const siblings={get(e:Source) {
    const group=index.get(e)!
    if (Array.isArray(group)) return group
    const near:Source[]=[]
    candidates(group,e,near)
    return near
  }}
  return {members:new Set(index.keys()),siblings}
}

function separatedSupports(edges:Source[]) {
  if (edges.length<bundleSize) return
  const group=supportGroups(edges)
  if (!group) return
  const {members,siblings}=group
  const rest=edges.filter(e=>!members.has(e))
  return {members,siblings,cuts:[],required:0,other:rest.length ? tree(rest) : undefined}
}

// The two roots on a line lie on opposite sides of the perpendicular
// foot. Keep separate offset intervals so the line and the arc must
// admit the same root. A tangent belongs to both closed half-circles.
const backRoot=1,frontRoot=2
type Offsets={lo:bigint;hi:bigint}
function arcOffsets(e:Source,axis:Pick<Source,'dx'|'dy'>,norm:bigint) {
  const {dx,dy}=axis,c=e.circle!,t=e.trim
  let back:Offsets|undefined,front:Offsets|undefined
  const extend=(a:Offsets|undefined,b:Offsets)=>a ? {lo:min(a.lo,b.lo),hi:max(a.hi,b.hi)} : b
  // Parallel lines have integer offsets along N=(-dy,dx). A tip box
  // straddling the normal contributes to both branches, including the
  // proxy and its certified displacement from the true tip.
  function tip({left,right,low,high}:Box,unit:bigint) {
    const lo=min(dx*low,dx*high)-max(dy*left,dy*right)
    const hi=max(dx*low,dx*high)-min(dy*left,dy*right)
    const range={lo:-floorQuotient(-lo,unit),hi:floorQuotient(hi,unit)}
    const center=(dx*c.x+dy*c.y)*unit
    if ((min(dx*left,dx*right)+min(dy*low,dy*high))*c.w<=center) back=extend(back,range)
    if ((max(dx*left,dx*right)+max(dy*low,dy*high))*c.w>=center) front=extend(front,range)
  }
  if (t) {
    for (const p of [t.start,t.end]) tip(tipBox(p,abs(e.dx)/2n,t.owner),trimUnit)
  } else {
    for (const p of [e.a,e.b]) tip({left:p.x,right:p.x,low:p.y,high:p.y},1n)
  }
  // Between tips, a branch can begin or end only at C +/- N*r/|N|.
  const x=c.x*norm,y=c.y*norm,w=c.w*norm,r=c.rr*norm
  function reaches(side:bigint) {
    const u=-side*dy,v=side*dx
    if (!covers(e,{x,y,w,r,u,v})) return false
    // A native trim is x-monotone on its horizontal half-circle.
    return !t || (radical(x*trimUnit-e.box.left*w,u*trimUnit,r)>=0 &&
      radical(x*trimUnit-e.box.right*w,u*trimUnit,r)<=0)
  }
  // The numerator of a line offset over c.w is integral. Flooring
  // the square root before division therefore preserves equality.
  const center=dx*c.y-dy*c.x, radius=floorRoot(r)
  function extremum(k:bigint) {
    back=extend(back,{lo:k,hi:k})
    front=extend(front,{lo:k,hi:k})
  }
  if (reaches(-1n)) extremum(-floorQuotient(radius-center,c.w))
  if (reaches(1n)) extremum(floorQuotient(center+radius,c.w))
  // A major arc can occupy two disjoint intervals on one branch.
  // Strictly between the chord offsets, the line crosses the chord
  // inside the disk. Its roots are on opposite sides of the chord.
  // Along +axis the signed chord predicate in covers() increases
  // with sign(m)*(a-b), so only the other root can be on this arc.
  const a=dx*e.a.y-dy*e.a.x,b=dx*e.b.y-dy*e.b.x
  const inside=sign(e.m)*sign(a-b)>0 ? backRoot : frontRoot
  return {back,front,inside,gapLo:min(a,b),gapHi:max(a,b)}
}

// Use the same center denominator even when bulges differ. Squared
// distances are scaled by w²*norm so a perpendicular foot costs no
// division. Otherwise the nearer endpoint gives the minimum.
function segmentRadii(e:Source,axis:Source,c:NonNullable<Piece['circle']>,norm:bigint) {
  const {dx,dy}=axis
  const x=e.a.x*c.w-c.x,y=e.a.y*c.w-c.y,u=e.b.x*c.w-c.x,v=e.b.y*c.w-c.y
  const a=(x*x+y*y)*norm,b=(u*u+v*v)*norm
  const s=sign(dx*x+dy*y),t=sign(dx*u+dy*v)
  // A segment crossing its foot reaches both roots at the minimum
  // radius, then loses each independently at the respective endpoint.
  const lo=s*t<0 ? (dx*y-dy*x)**2n : min(a,b)
  const back=s<0 ? t<0 ? max(a,b) : a : t<0 ? b : undefined
  const front=s>0 ? t>0 ? max(a,b) : a : t>0 ? b : undefined
  return {e,k:dx*e.a.y-dy*e.a.x,lo,back,front}
}

function radiusOrder(e:Source,f:Source) {
  const a=e.circle!,b=f.circle!
  return sign(a.rr*b.w*b.w-b.rr*a.w*a.w)
}

// Compare the implicit circles on a common denominator. Checking
// adjacent levels suffices by transitivity. If nonadjacent circles
// touch, every intervening disk must share that same boundary point.
function nestedSupports(arcs:Source[]) {
  function supportOrder(e:Source,f:Source) {
    const a=e.circle!,b=f.circle!
    return radiusOrder(e,f) || sign(a.x*b.w-b.x*a.w) || sign(a.y*b.w-b.y*a.w)
  }
  const sorted=arcs.slice().sort(supportOrder)
  const levels:{group:Source[];weight:number;touch:Point|undefined}[]=[]
  // A conflicting pair costs at least one support in any nested chain.
  // Cancel equal weights so one stray arc cannot evict an entire chain
  // of trims on a single circle. All omitted rows use the ordinary tree.
  for (let i=0;i<sorted.length;) {
    const e=sorted[i]!,b=e.circle!
    let j=i+1
    while (j<sorted.length && !supportOrder(e,sorted[j]!)) j++
    let weight=j-i,touch:Point|undefined
    while (weight && levels.length) {
      const top=levels.at(-1)!,f=top.group[0]!,a=f.circle!
      const d=(a.x*b.w-b.x*a.w)**2n+(a.y*b.w-b.y*a.w)**2n
      const r=a.rr*b.w*b.w,s=b.rr*a.w*a.w
      // sqrt(s) >= sqrt(r) + sqrt(d), without approximate roots.
      const gap=s-r-d,disc=gap*gap-4n*r*d
      if (gap>0n && disc>=0n) {
        if (!disc) touch=intersections(f,e)![0]!
        break
      }
      const cost=Math.min(weight,top.weight)
      weight-=cost
      top.weight-=cost
      if (!top.weight) levels.pop()
    }
    if (weight) levels.push({group:sorted.slice(i,j),weight,touch})
    i=j
  }
  const groups=levels.map(l=>l.group),order=groups.flat()
  if (8*(arcs.length-order.length)>arcs.length) return
  const contacts:{p:Point;first:number;last:number}[]=[]
  for (const [i,{touch:p}] of levels.entries()) {
    if (!p) continue
    const prev=contacts.at(-1)
    if (prev && prev.last===i-1 && !cmp(prev.p,p)) prev.last++
    else contacts.push({p,first:i-1,last:i})
  }
  return {order,groups,contacts,...supportIndex(groups,true)}
}

// Intersecting a line with nested disks gives nested closed intervals.
// After the first disk meeting the segment, the back root can only move
// backward and the front root forward, even if the foot moves. Each
// root remains on the segment until it passes the corresponding tip.
function nestedRange(e:Source,axis:Source,order:Source[],norm:bigint) {
  function first(start:number,test:(row:ReturnType<typeof segmentRadii>,r:bigint)=>boolean) {
    let end=order.length
    while (start<end) {
      const mid=(start+end)>>>1,c=order[mid]!.circle!
      if (test(segmentRadii(e,axis,c,norm),c.rr*norm)) end=mid
      else start=mid+1
    }
    return start
  }
  const i=first(0,(row,r)=>row.lo<=r)
  function last(side:'back'|'front') {
    const end=first(i,(row,r)=>row[side]===undefined || row[side]<r)
    return end===i ? undefined : BigInt(end-1)
  }
  return {e,k:axis.dx*e.a.y-axis.dy*e.a.x,lo:BigInt(i),back:last('back'),front:last('front')}
}

type SweepRow=ReturnType<typeof segmentRadii>
type SweepQuery={source:Source;key:bigint}
type SweepBounds=ReturnType<typeof arcOffsets>|{back:Offsets;front:undefined}

// Active leaves are finite segments ordered by signed offset. A query
// can be an arc at the current disk level, or a transverse line at the
// current offset along the other family's normal.
function sweepPairs(rows:SweepRow[],queries:SweepQuery[],bounds:(e:Source)=>SweepBounds,
    add:(a:Source,b:Source)=>boolean) {
  rows.sort((a,b)=>sign(a.k-b.k))
  const starts=rows.map((_,i)=>i).sort((a,b)=>sign(rows[a]!.lo-rows[b]!.lo))
  const ends:{i:number;hi:bigint;side:number}[]=[]
  for (const [i,{back,front}] of rows.entries()) {
    if (back!==undefined) ends.push({i,hi:back,side:backRoot})
    if (front!==undefined) ends.push({i,hi:front,side:frontRoot})
  }
  ends.sort((a,b)=>sign(a.hi-b.hi))
  const base=2**Math.ceil(Math.log2(rows.length))
  const active=new Uint8Array(2*base)
  function update(i:number,mask:number) {
    active[base+i]=mask
    for (let j=(base+i)>>1;j;j>>=1) active[j]=active[2*j]!|active[2*j+1]!
  }
  let start=0,end=0
  for (const {source,key} of queries) {
    while (start<rows.length && rows[starts[start]!]!.lo<=key) {
      const i=starts[start++]!,{back,front}=rows[i]!
      update(i,(back===undefined ? 0 : backRoot)|(front===undefined ? 0 : frontRoot))
    }
    while (end<ends.length && ends[end]!.hi<key) {
      const {i,side}=ends[end++]!
      update(i,active[base+i]! & ~side)
    }
    if (!active[1]) continue
    const range=bounds(source),{back,front}=range
    function visit(node:number,i:number,j:number):boolean {
      let mask=active[node]!
      if (!mask) return true
      const lo=rows[i]!.k,hi=rows[Math.min(j,rows.length)-1]!.k
      if ('inside' in range && range.gapLo<lo && hi<range.gapHi) mask &= range.inside
      if (!((mask & backRoot) && back && lo<=back.hi && hi>=back.lo) &&
          !((mask & frontRoot) && front && lo<=front.hi && hi>=front.lo)) return true
      if (j-i===1) return add(rows[i]!.e,source)
      const mid=(i+j)>>>1
      return visit(node*2,i,mid) && visit(node*2+1,mid,j)
    }
    if (!visit(1,0,base)) return false
  }
  return true
}

// Cancellation with several slots retains distinct frequent directions
// even when two equally large bundles would cancel each other. Verify
// each member by a cross product. Other directions can still use the
// disk order when each finite segment meets few supports.
function parallelFamilies(lines:Source[]) {
  const slots:{axis:Source;votes:number;part:Source[]}[]=[]
  const match=(e:Source)=>slots.find(({axis})=>axis.dx*e.dy===axis.dy*e.dx)
  for (const e of lines) {
    const slot=match(e)
    if (slot) slot.votes++
    else if (slots.length<4) slots.push({axis:e,votes:1,part:[]})
    else for (let i=slots.length-1;i>=0;i--) {
      if (--slots[i]!.votes===0) slots.splice(i,1)
    }
  }
  for (const e of lines) match(e)?.part.push(e)
  return slots.filter(s=>s.part.length>=8).map(s=>supportGroups(s.part,true)!)
}

// Coordinates in the two independent normals turn both families into
// axis-aligned segments. The closed sweep keeps endpoint contacts and
// excludes crossings of extensions beyond either finite segment.
function transversePairs(a:NonNullable<ReturnType<typeof supportGroups>>,
    b:NonNullable<ReturnType<typeof supportGroups>>,add:(x:Source,y:Source)=>boolean) {
  const offset=(e:Source,d:Source)=>d.dx*e.a.y-d.dy*e.a.x
  function range(e:Source,d:Source) {
    const lo=offset(e,d),hi=d.dx*e.b.y-d.dy*e.b.x
    return {lo:min(lo,hi),hi:max(lo,hi)}
  }
  const rows=Array.from(a.members,e=>{
    const {lo,hi}=range(e,b.anchor)
    return {e,k:offset(e,a.anchor),lo,back:hi,front:undefined}
  })
  const queries=Array.from(b.members,source=>({source,key:offset(source,b.anchor)}))
  queries.sort((u,v)=>sign(u.key-v.key))
  return sweepPairs(rows,queries,e=>({back:range(e,a.anchor),front:undefined}),add)
}

function parallelArcs(edges:Source[]) {
  const arcs=edges.filter(e=>e.circle)
  if (arcs.length<16) return
  const straight=edges.filter(e=>!e.circle),families=parallelFamilies(straight)
  const c=arcs[0]!.circle!
  const concentric=arcs.every(({circle:d})=>c.x*d!.w===d!.x*c.w && c.y*d!.w===d!.y*c.w)
  // A chain of internally tangent disks can have quadratic box overlap
  // even when no lines are present. Keep the pure pencil path for
  // non-nested supports with only a few lines.
  const nested=!concentric && nestedSupports(arcs)
  if (!nested && straight.length<16) return
  const circles=nested || supportGroups(arcs,true)
  if (!circles) return
  const pairs=new Map<Source,Source[]>()
  let budget=Math.min(arrangementSpanLimit,16*edges.length)
  // Transverse segment pairs have already intersected in both closed
  // coordinates. A dense grid must not exhaust the arc search budget.
  let lineBudget=arrangementSpanLimit
  function add(a:Source,b:Source) {
    if (!boxesMeet(a.box,b.box)) return true
    if ((a.circle || b.circle ? --budget : --lineBudget)<0) return false
    const later=a.ring>b.ring ? a : b
    const row=pairs.get(later)??[]
    row.push(later===a ? b : a)
    pairs.set(later,row)
    return true
  }
  // For a full tangent pencil preserve the established native witness
  // order, including the sign of the coefficients of a zero radical.
  const contact=nested && nested.order.length===arcs.length && nested.contacts.length===1 && nested.contacts[0]
  const pencil=contact && contact.first===0 && contact.last===nested.groups.length-1
    ? circleJunction(arcs,active,tip) : undefined
  const cuts=pencil?.members.size===arcs.length ? pencil.cuts : undefined
  if (!cuts && 'contacts' in circles) for (const {p,first,last} of circles.contacts) {
    // An intermediate trim can omit the contact. Give each incident
    // arc one witness on a different support, even across such gaps.
    // Restore source order, since the first incident pair determines
    // the integer representation of a shared point.
    const live=circles.groups.slice(first,last+1).flatMap((group,id)=>
      group.filter(e=>active(e,p)).map(e=>({e,id})))
    live.sort((a,b)=>a.e.ring-b.e.ring || a.e.index-b.e.index)
    const head=live[0]
    if (!head) continue
    const second=live.find(q=>q.id!==head.id)
    if (!second) continue
    for (let i=1;i<live.length;i++) {
      const {e,id}=live[i]!
      if (!add(e,id===head.id ? second.e : head.e)) return
    }
  }
  const members=circles.members
  const owners=new Map<Source,{get(e:Source):Source[]|undefined}>()
  for (const [i,family] of families.entries()) {
    const axis=family.anchor,norm=axis.dx*axis.dx+axis.dy*axis.dy
    for (let j=0;j<i;j++) if (!transversePairs(families[j]!,family,add)) return
    let rows:SweepRow[],queries:SweepQuery[]
    if ('order' in circles) {
      const order=circles.order
      rows=Array.from(family.members,e=>nestedRange(e,axis,order,norm))
      queries=order.map((source,i)=>({source,key:BigInt(i)}))
    } else {
      // A common center gives the entire active interval directly.
      const d=circles.anchor.circle!
      rows=Array.from(family.members,e=>segmentRadii(e,axis,d,norm))
      queries=Array.from(circles.members,source=>{
        const x=source.a.x*d.w-d.x,y=source.a.y*d.w-d.y
        return {source,key:(x*x+y*y)*norm}
      }).sort((u,v)=>sign(u.key-v.key))
    }
    if (!sweepPairs(rows,queries,e=>arcOffsets(e,axis,norm),add)) return
    for (const e of family.members) owners.set(e,family.siblings)
  }
  // For short segments every direction can be different. Intersect
  // their radial ranges with the disk order directly when sparse.
  // Do not replace a useful bundle index if one long outlier would
  // expand to a dense table: leave those lines in the ordinary tree.
  const otherLines=straight.filter(e=>!owners.has(e))
  if (otherLines.length) {
    const order='order' in circles ? circles.order : [...circles.members].sort(radiusOrder)
    const ranges=[]
    let available=budget
    for (const e of otherLines) {
      const {lo,back,front}=nestedRange(e,e,order,e.dx*e.dx+e.dy*e.dy)
      const start=Number(lo),end=Number(max(back??-1n,front??-1n))
      if ((available-=Math.max(0,end-start+1))<0) break
      ranges.push({e,start,end})
    }
    if (available>=0) {
      // With no parallel bundles, reuse the slab index for all the
      // straight segments. Otherwise only the outliers query the tree.
      const axis=straight.every(e=>e.dx) ? 'x' : straight.every(e=>e.dy) ? 'y' : undefined
      const slab=!families.length && axis && orderedLines(straight,straight,axis)
      if (!slab) {
        const index=tree(straight)
        for (const e of otherLines) {
          const near:Source[]=[]
          candidates(index,e,near)
          for (const f of near) {
            if (e.ring<=f.ring && !owners.has(f)) continue
            if (!add(e,f)) return
          }
        }
      }
      const same=slab ? slab.siblings : new Map<Source,Source[]>()
      for (const {e,start,end} of ranges) {
        for (let j=start;j<=end;j++) if (!add(e,order[j]!)) return
        owners.set(e,same)
      }
    } else if (owners.size<straight.length/4) return
  }
  for (const e of owners.keys()) members.add(e)
  const siblings={get(e:Source) {
    const same=(owners.get(e)??circles.siblings).get(e)??[]
    const cross=pairs.get(e)
    return cross ? same.concat(cross) : same
  }}
  const rest=edges.filter(e=>!members.has(e))
  return {members,siblings,cuts:cuts??[],required:0,other:rest.length ? tree(rest) : undefined}
}

const bundleSize=64
function lineBundle(edges:Source[]) {
  const lines=edges.filter(e=>!e.circle && e.dx && e.dy)
  if (lines.length<bundleSize || lines.length<edges.length/4) return
  const first=lines[0]!
  if (lines.every(e=>first.dx*e.dy===first.dy*e.dx)) return
  let width=0n,height=0n
  for (const e of lines) { width+=abs(e.dx); height+=abs(e.dy) }
  const x=width>=height ? 'x' as const : 'y' as const
  return {lines,x}
}

// Many crossings between two internally ordered families need not be
// stored as a list of pairs. Split the left-sorted rows into runs whose
// supports are strictly ordered over the actual extent of each run.
// Rechecking that extent also excludes intersections of extensions past
// a short segment, even when another segment makes the global slab long.
function lineRuns(sources:Source[],x:'x'|'y') {
  const y=x==='x'?'y':'x'
  const rows=sources.map(source=>{
    const {a,b}=source
    const d=abs(b[x]-a[x]),rise=b[x]>a[x]?b[y]-a[y]:a[y]-b[y]
    return {source,d,rise,offset:a[y]*d-a[x]*rise,lo:min(a[x],b[x]),hi:max(a[x],b[x]),run:-1}
  })
  type Row=typeof rows[number]
  type Node={first:Row;last:Row;earliest:number;lo:bigint;hi:bigint;children?:[Node,Node]}
  const compareAt=(a:Row,b:Row,t:bigint)=>
    sign((a.offset+a.rise*t)*b.d-(b.offset+b.rise*t)*a.d)
  const runs:Node[]=[]
  function build(i:number,j:number,reverse:boolean):Node {
    const first=rows[reverse?j-1:i]!,last=rows[reverse?i:j-1]!
    if (j-i===1) {
      first.run=runs.length
      return {first,last,earliest:first.source.ring,lo:first.lo,hi:first.hi}
    }
    const mid=(i+j)>>>1,a=build(i,mid,reverse),b=build(mid,j,reverse)
    return {first,last,earliest:Math.min(a.earliest,b.earliest),children:[a,b],
      lo:min(a.lo,b.lo),hi:max(a.hi,b.hi)}
  }
  // Bound the number of roots visited per line. Dense pencils that
  // cannot be separated here still go through junction detection.
  const limit=2*Math.ceil(Math.log2(rows.length))
  for (let i=0;i<rows.length;) {
    if (runs.length>=limit) return
    let lo=rows[i]!.lo,hi=rows[i]!.hi,j=i+1,order=0
    let lower:LineCut|undefined,upper:LineCut|undefined
    for (;j<rows.length;j++) {
      const a=rows[j-1]!,b=rows[j]!
      lo=min(lo,b.lo)
      hi=max(hi,b.hi)
      // A shorter run can lie beyond the intersections that reversed
      // its global order. Accept either direction, but never a tie.
      if (!order) order=compareAt(a,b,lo)
      if (!order) break
      const low=order<0?a:b,high=order<0?b:a
      // low(t) < high(t) iff d*t > n. Intersect these open half-lines
      // for every adjacent pair. A longer segment must respect *all*
      // previous constraints over the enlarged slab, not just its own.
      const d=high.rise*low.d-low.rise*high.d
      const n=low.offset*high.d-high.offset*low.d
      if (!d && n>=0n) break
      if (d>0n && (!lower || n*lower.d>lower.n*d)) lower={n,d}
      if (d<0n && (!upper || -n*upper.d<upper.n*(-d))) upper={n:-n,d:-d}
      if ((lower && lo*lower.d<=lower.n) || (upper && hi*upper.d>=upper.n)) break
    }
    runs.push(build(i,j,order>0))
    i=j
  }
  const lookup=new Map(rows.map(r=>[r.source,r]))
  return {get(e:Source) {
    const row=lookup.get(e)!,near:Source[]=[]
    function visit(node:Node) {
      if (node.earliest>=e.ring) return
      const lo=max(node.lo,row.lo),hi=min(node.hi,row.hi)
      if (lo>hi) return
      // At every coordinate in the joint slab, first and last enclose
      // the whole subtree. Only a strict gap at both ends proves a miss.
      if (compareAt(row,node.first,lo)<0 && compareAt(row,node.first,hi)<0) return
      if (compareAt(row,node.last,lo)>0 && compareAt(row,node.last,hi)>0) return
      if (node.children) for (const child of node.children) visit(child)
      else near.push(node.first.source)
    }
    for (let i=0;i<runs.length;i++) if (i!==row.run) visit(runs[i]!)
    return near
  }}
}

type SlabRow={source:Source;d:bigint;left:bigint;right:bigint}
const rightOrder=(a:SlabRow,b:SlabRow)=>sign(a.right*b.d-b.right*a.d)

// Insertion sort visits each inversion once. Discard the partial
// table before building an index if it grows beyond the work limit.
function sparseLinePairs(rows:SlabRow[]) {
  const sparse=new Map<Source,Source[]>()
  const sorted=rows.slice()
  let budget=Math.min(arrangementSpanLimit,16*rows.length)
  for (let i=1;i<rows.length;i++) {
    const row=rows[i]!
    let j=i
    while (j && rightOrder(sorted[j-1]!,row)>=0) {
      if (--budget<0) return
      const a=sorted[j-1]!.source,b=row.source
      // A network has one straight segment per line source. Only the
      // later source visits the pair in the event loop.
      const later=a.ring>b.ring?a:b
      const neighbors=sparse.get(later)??[]
      neighbors.push(later===a?b:a)
      sparse.set(later,neighbors)
      sorted[j]=sorted[j-1]!
      j--
    }
    sorted[j]=row
  }
  return sparse
}

// Strict order on both sides of a slab implies strict order throughout
// by linearity. Each inversion or tie is a candidate, not necessarily
// a segment hit. Reverse ties on the left and swap ties on the right
// so both boundary contacts and coincident supports remain candidates.
function orderedLines(edges:Source[],lines:Source[],x:'x'|'y') {
  const y=x==='x'?'y':'x'
  let lo=lines[0]!.a[x],hi=lo
  for (const {a,b} of lines) {
    lo=min(lo,min(a[x],b[x]))
    hi=max(hi,max(a[x],b[x]))
  }
  const rows=lines.map(source=>{
    const {a,b}=source
    const d=abs(b[x]-a[x]), rise=b[x]>a[x] ? b[y]-a[y] : a[y]-b[y]
    return {source,d,left:a[y]*d+(lo-a[x])*rise,right:a[y]*d+(hi-a[x])*rise}
  })
  rows.sort((a,b)=>sign(a.left*b.d-b.left*a.d) || rightOrder(b,a))
  const siblings=sparseLinePairs(rows)??lineRuns(rows.map(r=>r.source),x)
  if (!siblings) return
  const members=new Set(lines),rest=edges.filter(e=>!members.has(e))
  return {members,siblings,cuts:[] as Source[],required:0,other:rest.length ? tree(rest) : undefined}
}

// A coaxial family has a single radical axis. After dividing each
// implicit circle equation by its positive leading coefficient,
// F_i = F_anchor + lambda_i L. Distinct lambda values give precisely
// the roots of F_anchor on L, even for tangency or disjoint circles.
// Equal supports still need the ordinary overlap path.
function circlePencil(edges: Source[],supportOrder=false) {
  if (edges.length<512) return
  const arcs=edges.filter(e=>e.circle)
  if (arcs.length<512) return
  const sample=Array.from({length:16},(_,i)=>arcs[Math.floor(i*arcs.length/16)]!)
  for (const [i,anchor] of sample.entries()) {
    const other=sample[(i+1)%sample.length]!
    const a=anchor.circle!,b=other.circle!
    const x=a.x*b.w-b.x*a.w,y=a.y*b.w-b.y*a.w,c=b.c*a.w-a.c*b.w
    if (!x && !y) continue
    function belongs(e:Source) {
      const d=e.circle!
      const u=a.x*d.w-d.x*a.w,v=a.y*d.w-d.y*a.w,k=d.c*a.w-a.c*d.w
      return u*y===v*x && (x ? x*k===u*c : y*k===v*c)
    }
    if (sample.filter(belongs).length<8) continue
    const groups=new Map<string,Source[]>(),siblings=new Map<Source,Source[]>()
    const members=new Set<Source>()
    for (const e of arcs) {
      if (!belongs(e)) continue
      // One varying center coordinate identifies a support in this family.
      const d=e.circle!,n=x ? d.x : d.y
      let u=abs(n),v=d.w
      while (v) [u,v]=[v,u%v]
      const key=(n/u)+'/'+(d.w/u)
      const group=groups.get(key)??[]
      // Bound local same-support work. Further copies use the full tree.
      if (group.length>=8) continue
      group.push(e)
      groups.set(key,group)
      siblings.set(e,group)
      members.add(e)
    }
    if (groups.size<32 || members.size<arcs.length/4) continue
    const rest=edges.filter(e=>!members.has(e))
    const contacts: {p:Point;incident:Source[]}[]=[]
    for (const p of intersections(anchor,other)!) {
      // Ordering needs every root on the queried half. Subdivision
      // still requires incident halves from distinct supports.
      const incident=[...members].filter(e=>covers(e,p))
      if (supportOrder || incident.some(e=>siblings.get(e)!==siblings.get(incident[0]!)))
        contacts.push({p,incident})
    }
    return {members,siblings,contacts,other:rest.length ? tree(rest) : undefined}
  }
}

function circleJunction(edges: Source[],active:(e:Source,p:Point)=>boolean,tip:(e:Source,p:Point)=>boolean) {
  const family=circlePencil(edges)
  if (!family) return
  const {members,siblings,contacts,other}=family,cuts:Source[]=[]
  for (const {p,incident} of contacts) {
    const live=incident.filter(e=>active(e,p))
    const first=live[0]
    if (!first) continue
    const second=live.find(e=>siblings.get(e)!==siblings.get(first))
    if (!second) continue
    for (const e of live) if (!tip(e,p))
      cuts.push(e,siblings.get(e)===siblings.get(first) ? second : first)
  }
  return {members,cuts,required:0,siblings,other}
}

// Two oblique bundles can overlap on both coordinate axes. Orient the
// chords consistently along their wider axis before summing them. The
// resulting normal only proposes a direction; the interval sweep below
// certifies every separation, regardless of the quality of this guess.
function bundleNormal(lines:Source[],axis:'x'|'y') {
  let x=0n,y=0n
  for (const e of lines) {
    const reverse=(axis==='x' ? e.dx : e.dy)<0n
    x+=reverse ? e.dy : -e.dy
    y+=reverse ? -e.dx : e.dx
  }
  if (x && y) return {x,y}
}

function projectedRange(e:Source,normal:{x:bigint;y:bigint}) {
  // The boxes already share a grid, including when boundTrims has
  // switched to finer units. A line occupies one diagonal of its box.
  // An ARC can bow past its chord, so enclose all four corners instead.
  const {left,right,low,high}=e.box
  const a=normal.x*left,b=normal.x*right,c=normal.y*low,d=normal.y*high
  if (e.circle) return {source:e,lo:min(a,b)+min(c,d),hi:max(a,b)+max(c,d)}
  const rising=(e.dx<0n)===(e.dy<0n)
  const u=a+(rising?c:d),v=b+(rising?d:c)
  return {source:e,lo:min(u,v),hi:max(u,v)}
}

function addCandidate(siblings:Map<Source,Source[]>,e:Source,f:Source) {
  if (!boxesMeet(e.box,f.box) || (e.trim && e.trim.owner===f.trim?.owner)) return
  const later=e.ring>f.ring || (e.ring===f.ring && e.index>f.index) ? e : f
  const near=siblings.get(later)??[]
  near.push(later===e ? f : e)
  siblings.set(later,near)
}

// A shallow arc can cross thousands of axis-aligned boxes while staying
// strictly inside one narrow oblique strip. Estimate a direction from
// the median slope of the chords. The choice only affects work: certify
// separation using the complete trimmed arcs, including interior extrema.
function obliqueStrips(edges:Source[]) {
  if (edges.length<bundleSize || !edges.some(e=>e.circle)) return
  const axes:{dx:bigint;dy:bigint}[]=[]
  for (let i=0;i<33;i++) {
    const e=edges[Math.floor(i*edges.length/33)]!, t=e.trim
    let dx=e.dx*trimUnit, dy=e.dy*trimUnit
    if (t) {
      const a=tipBox(t.start,abs(e.dx)/2n,t.owner)
      const b=tipBox(t.end,abs(e.dx)/2n,t.owner)
      dx=b.left+b.right-a.left-a.right
      dy=b.low+b.high-a.low-a.high
    }
    if (dx && dy) axes.push(dx>0n ? {dx,dy} : {dx:-dx,dy:-dy})
  }
  if (axes.length<8) return
  axes.sort((a,b)=>sign(a.dy*b.dx-b.dy*a.dx))
  const axis=axes[axes.length>>1]!,{dx,dy}=axis,norm=dx*dx+dy*dy
  const rows=edges.map(e=>{
    if (!e.circle) {
      const a=dx*e.a.y-dy*e.a.x, b=dx*e.b.y-dy*e.b.x
      return {e,lo:min(a,b),hi:max(a,b)}
    }
    // arcOffsets rounds inward to the integer offsets of candidate
    // lines. Widen by one integer on each side to enclose *all* real
    // offsets, even a sub-grid interval containing no integer at all.
    const {back,front}=arcOffsets(e,axis,norm)
    const a=back??front!, b=front??back!
    return {e,lo:min(a.lo,b.lo)-1n,hi:max(a.hi,b.hi)+1n}
  })
  rows.sort((a,b)=>sign(a.lo-b.lo))
  // Preserve equality for tangencies. A dense projection falls back to
  // the ordinary index before scheduling any event or changing any cut.
  let budget=Math.min(arrangementSpanLimit,16*edges.length)
  const siblings=new Map<Source,Source[]>()
  for (let i=0;i<rows.length;i++) {
    const {e,hi}=rows[i]!
    for (let j=i+1;j<rows.length && rows[j]!.lo<=hi;j++) {
      if (--budget<0) return
      addCandidate(siblings,e,rows[j]!.e)
    }
  }
  return {members:new Set(edges),siblings,cuts:[],required:0,other:undefined}
}

// A curved bundle can overlap in every straight projection. Certify
// the order at a shared section when possible, or sweep the domains.
// Native trims use their entire supporting *half*, never rounded
// tips. Rotation preserves orientation and the signed bulge.
function monotoneBundle(edges:Source[]) {
  if (edges.length<bundleSize) return
  let axis:Source|undefined
  for (const e of edges) {
    if (!e.circle || abs(e.m)>e.n) continue
    if (!axis || abs(e.m)*axis.n>abs(axis.m)*e.n) axis=e
  }
  if (!axis) return
  // The most curved chord offers the tightest range of usable
  // directions. This is only a proposal. Test every projected piece.
  return orderBundle(edges,1n,0n) ?? orderBundle(edges,0n,1n)
    ?? (axis.dx && axis.dy ? orderBundle(edges,axis.dx,axis.dy) : undefined)
}

type BundleRow={source:Source;lo:bigint;hi:bigint;curve:Piece;hit?:Hit}

// Exact sign of y - graph(x), including a vertical tangent at either
// endpoint. The bulge and traversal direction select the square root.
function aboveGraph({x,y}:Piece['a'],e:Piece) {
  const c=e.circle
  if (!c) return sign(e.dx)*sign((y-e.a.y)*e.dx-(x-e.a.x)*e.dy)
  const r=c.rr-(x*c.w-c.x)**2n
  return radical(y*c.w-c.y,sign(e.m)===sign(e.dx)?1n:-1n,r)
}

// A common section need not exist, e.g. short wires staggered across
// a stack of curved spans. Sweep closed domains, not rounded vertices.
// Adjacent groups are strictly ordered throughout every pair's common
// domain. A group has no internal order, so test its entire frontier.
// When a separator leaves, check the newly exposed neighbors again.
function sweepBundle(rows:BundleRow[]) {
  type Group={items:BundleRow[];block:Group[]}
  const blocks:Group[][]=[],owner=new Map<BundleRow,Group>()
  const siblings=new Map<Source,Source[]>()
  const width=Math.ceil(Math.sqrt(rows.length))
  const left=(r:BundleRow)=>r.curve.dx>0n?r.curve.a:r.curve.b
  let budget=16*rows.length,emitted=0
  function separate(lower:Group,upper:Group) {
    let ordered=true
    for (const a of lower.items) for (const b of upper.items) {
      if (--budget<0) return false
      const u=a.curve,v=b.curve,roots=intersections(u,v)
      if (!roots || roots.some(p=>covers(u,p) && covers(v,p))) {
        if (++emitted>arrangementSpanLimit) { budget=-1; return false }
        addCandidate(siblings,a.source,b.source)
        ordered=false
      } else if (ordered) {
        // With no shared root, order at the later start holds over
        // the entire overlap. A new wire may lie inside a group.
        ordered=a.lo>=b.lo ? aboveGraph(left(a),v)<0 : aboveGraph(left(b),u)>0
      }
    }
    return ordered
  }
  // Keep sorted blocks of at most 2*width groups. Splitting costs
  // O(width) moves and needs at least width insertions per new block.
  function locate(list:Group[],p:Piece['a']) {
    let lo=0,hi=list.length
    while (lo<hi) {
      const mid=(lo+hi)>>>1
      if (aboveGraph(p,list[mid]!.items[0]!.curve)>0) lo=mid+1
      else hi=mid
    }
    return lo
  }
  function insert(row:BundleRow) {
    const p=left(row)
    if (!blocks.length) blocks.push([])
    let lo=0,hi=blocks.length-1
    while (lo<hi) {
      const mid=(lo+hi)>>>1
      if (aboveGraph(p,blocks[mid]!.at(-1)!.items[0]!.curve)>0) lo=mid+1
      else hi=mid
    }
    const block=blocks[lo]!,g:Group={items:[row],block}
    block.splice(locate(block,p),0,g)
    owner.set(row,g)
    if (block.length>2*width) {
      const part=block.splice(width)
      for (const item of part) item.block=part
      blocks.splice(lo+1,0,part)
    }
    return g
  }
  function neighbor(g:Group,step:number) {
    const b=g.block,peer=b[b.indexOf(g)+step]
    return peer ?? blocks[blocks.indexOf(b)+step]?.at(step<0?-1:0)
  }
  function remove(g:Group) {
    const b=g.block
    b.splice(b.indexOf(g),1)
    if (!b.length) blocks.splice(blocks.indexOf(b),1)
  }
  function repair(g:Group) {
    for (;;) {
      const a=neighbor(g,-1),b=neighbor(g,1)
      const peer=a && !separate(a,g) ? a : b && !separate(g,b) ? b : undefined
      if (!peer || budget<0) return
      remove(peer)
      for (const r of peer.items) {
        g.items.push(r)
        owner.set(r,g)
      }
    }
  }
  rows.sort((a,b)=>sign(a.lo-b.lo))
  const ends=rows.slice().sort((a,b)=>sign(a.hi-b.hi))
  let start=0,end=0
  while (end<ends.length) {
    // Starts precede ends on equality, so even isolated point contacts
    // have a section in which both incident sources are active.
    if (start<rows.length && rows[start]!.lo<=ends[end]!.hi) {
      repair(insert(rows[start++]!))
    } else {
      const r=ends[end++]!,g=owner.get(r)!
      owner.delete(r)
      g.items.splice(g.items.indexOf(r),1)
      if (!g.items.length) {
        const a=neighbor(g,-1),b=neighbor(g,1)
        remove(g)
        if (a && b) repair(a)
      }
    }
    if (budget<0) return
  }
  return siblings
}

function orderBundle(edges:Source[],dx:bigint,dy:bigint) {
  const project=({x,y}:Piece['a'])=>({x:x*dx+y*dy,y:y*dx-x*dy})
  const rows:BundleRow[]=[],rest:Source[]=[]
  for (const e of edges) {
    const curve=dy ? piece(project(e.a),project(e.b),e.ring,e.m,e.n) : e
    const c=curve.circle
    // Endpoints of a minor arc on one closed semicircle put the
    // entire arc on that graph. A semicircle must use its diameter.
    // A small number of transverse segments or major arcs must not
    // force an all-pairs scan of the rest. Leave them in the ordinary
    // index, including their mutual contacts. Bound their worst-case
    // cross queries even if they span the entire bundle.
    if (!curve.dx || abs(curve.m)>curve.n ||
        (c && (curve.a.y*c.w-c.y)*(curve.b.y*c.w-c.y)<0n)) {
      rest.push(e)
      if (rest.length>Math.ceil(Math.log2(edges.length))) return
      continue
    }
    rows.push({source:e,lo:min(curve.a.x,curve.b.x),hi:max(curve.a.x,curve.b.x),curve})
  }
  const lo=rows.reduce((v,r)=>max(v,r.lo),rows[0]!.lo)
  const hi=rows.reduce((v,r)=>min(v,r.hi),rows[0]!.hi)
  const group=(siblings:Map<Source,Source[]>)=>({
    members:new Set(rows.map(r=>r.source)),siblings,cuts:[],required:0,
    other:rest.length?tree(rest):undefined,
  })
  if (lo>=hi) {
    const swept=sweepBundle(rows)
    return swept && group(swept)
  }
  for (const row of rows) {
    const hits:Hit[]=[]
    slice(row.curve,lo+hi,2n,hits)
    if (hits.length!==1) return
    row.hit=hits[0]!
  }
  rows.sort((a,b)=>compare(a.hit!,b.hit!))
  const n=rows.length,siblings=new Map<Source,Source[]>(),emitted=new Set<number>()
  let budget=16*n
  // On each side insert the longest domains first. Every previous
  // graph spans the entire new half-domain. Adjacent groups stay in
  // strict order until a contact merges them. A disjoint group blocks
  // all farther groups by continuity. Check all members of a hit group,
  // since a crossing may have changed their internal order.
  for (const left of [true,false]) {
    const order=rows.map((_,i)=>i).sort((i,j)=>left ?
      sign(rows[i]!.lo-rows[j]!.lo) : sign(rows[j]!.hi-rows[i]!.hi))
    const prev=Int32Array.from(rows,(_,i)=>i-1),next=Int32Array.from(rows,(_,i)=>i+1)
    const joined=new Uint8Array(n)
    // Delete in reverse insertion order to precompute both neighbors.
    for (let k=n-1;k>=0;k--) {
      const i=order[k]!,a=prev[i]!,b=next[i]!
      if (a>=0) next[a]=b
      if (b<n) prev[b]=a
    }
    for (const i of order) {
      const row=rows[i]!,a=prev[i]!,b=next[i]!
      if (a>=0) {
        next[a]=i
        joined[i]=joined[a]! // inserting inside a group cannot split it
      }
      if (b<n) prev[b]=i
      for (const down of [true,false]) {
        let j=down?a:b,boundary=down?a:i,hit=false
        while (j>=0 && j<n) {
          if (--budget<0) return
          const peer=rows[j]!,u=row.curve,v=peer.curve
          const roots=intersections(u,v)
          // A common support can meet over an interval. Keep it as a
          // candidate even when the real trims could be disjoint.
          if (!roots || roots.some(p=>covers(u,p) && covers(v,p))) {
            hit=true
            const e=row.source,f=peer.source,key=Math.min(i,j)*n+Math.max(i,j)
            if (!emitted.has(key)) {
              if (emitted.size===arrangementSpanLimit) return
              emitted.add(key)
              addCandidate(siblings,e,f)
            }
          }
          const step=down ? prev[j]! : next[j]!
          const gap=down ? step : j
          if (gap<0 || !joined[gap]) {
            if (!hit) break
            joined[boundary]=1
            boundary=gap
            hit=false
          }
          j=step
        }
      }
    }
  }
  return group(siblings)
}

// Detect large bundles independently across strict gaps in the source
// boxes. Put the few sources spanning a gap in a separate index queried
// by every optimized member. Small blocks and nonmembers use the full tree.
function networkBlocks(edges:Source[],bridges:Source[]) {
  function split(block:Source[],axis:'x'|'y'|{x:bigint;y:bigint}) {
    if (block.length<bundleSize) return []
    if (block.length<2*bundleSize) return [block]
    const sorted=block.map(source=>axis==='x' ? {source,lo:source.box.left,hi:source.box.right}
      : axis==='y' ? {source,lo:source.box.low,hi:source.box.high} : projectedRange(source,axis))
    sorted.sort((a,b)=>sign(a.lo-b.lo))
    const parts:Source[][]=[]
    // Sweep both ends once. An old bridge may finish several blocks
    // later, so count only boxes that started in the current block.
    // Equality is still a possible contact and must stay in the index.
    const ends=sorted.map((_,i)=>i).sort((a,b)=>sign(sorted[a]!.hi-sorted[b]!.hi))
    let first=0, cursor=0, finished=0
    for (let i=1;i<sorted.length;i++) {
      const next=sorted[i]!.lo
      while (cursor<ends.length) {
        const j=ends[cursor]!
        if (sorted[j]!.hi>=next) break
        if (j>=first) finished++
        cursor++
      }
      const crossing=i-first-finished
      if (!crossing && typeof axis==='string') {
        if (finished>=bundleSize) parts.push(sorted.slice(first,i).map(row=>row.source))
      } else {
        // Retain small oblique groups together. Unlike axis-separated
        // groups they can have quadratic overlap in the ordinary tree.
        // Keep the shared index small relative to both sides, without
        // imposing a fixed bridge count on very large bundles.
        const smaller=Math.min(finished,sorted.length-i)
        if (smaller<bundleSize || 8*crossing>smaller) continue
        const left:Source[]=[]
        for (let j=first;j<i;j++) {
          const {source,hi}=sorted[j]!
          if (hi<next) left.push(source)
          else bridges.push(source)
        }
        parts.push(left)
      }
      first=i
      finished=0
    }
    if (!first) return [block]
    if (sorted.length-first>=bundleSize) parts.push(sorted.slice(first).map(row=>row.source))
    return parts
  }
  const ordered:NonNullable<ReturnType<typeof orderedLines>>[]=[],blocks:Source[][]=[]
  function classify(block:Source[],allowProjection:boolean) {
    const mixed=parallelArcs(block)
    if (mixed) { ordered.push(mixed); return }
    const bundle=lineBundle(block)
    if (bundle) {
      const order=obliqueStrips(block) ?? orderedLines(block,bundle.lines,bundle.x)
      if (order) { ordered.push(order); return }
      // Dense inversions can come from separate fans. Try one extra
      // axis before looking for a common junction in each part.
      const normal=allowProjection && bundleNormal(bundle.lines,bundle.x)
      if (normal) {
        const parts=split(block,normal)
        if (parts.length>1) {
          for (const part of parts) classify(part,false)
          return
        }
      }
    }
    blocks.push(block)
  }
  for (const slab of split(edges,'x')) for (const block of split(slab,'y')) classify(block,true)
  return {blocks,ordered}
}

function tip(e:Source,p:Point) {
  return e.trim ? !cmp(e.trim.start,p) || !cmp(e.trim.end,p) : endpoint(e,p)
}

function active(e:Source,p:Point) {
  if (!covers(e,p)) return false
  if (!e.trim) return true
  const {start,end,index,owner}=e.trim
  const left=owner.order(index ? end : start,p)
  const right=owner.order(p,index ? start : end)
  return left<=0 && right<=0
}

function partition(edges: Source[],index: Tree,exponent: number,run: (request: unknown)=>unknown,simple: boolean,open=false,copies?:Copies) {
  const ends=(e: Source)=>e.trim ? [e.trim.start,e.trim.end] : [at(e.a),at(e.b)]
  // Closed spans are consumed into compact incidence arrays. Networks
  // retain both directed face walks and the individual source uses.
  const spanLimit = arrangementSpanLimit
  let spans=edges.reduce((n,e)=>n+e.cuts.length-1,0),pairs=0
  if (spans>spanLimit) reject('subdivision budget','unsupported_geometry')
  // Multiple incident pairs can yield the same cut. Compact in batches
  // and charge only distinct parameters on each source against the limit.
  function compact() {
    spans=edges.length
    for (const e of edges) {
      if (e.cuts.length<=2) continue
      const sorted=e.cuts.sort(cmp)
      e.cuts=sorted.filter((p,i)=>!i || cmp(p,sorted[i-1]!)!==0)
      spans+=e.cuts.length-2
    }
    if (spans>spanLimit) reject('subdivision budget','unsupported_geometry')
  }
  let plan: ReturnType<typeof cutPlanner> | undefined
  const bridges:Source[]=[]
  const {blocks,ordered}=open && !simple ? networkBlocks(edges,bridges) : {blocks:simple?[]:[edges],ordered:[]}
  const hubs=[...blocks.map(block=>lineJunction(block,open ? bundleSize : 512)
    ?? circleJunction(block,active,tip) ?? (open ? obliqueStrips(block) : undefined) ?? separatedSupports(block)
    ?? (open ? monotoneBundle(block) : undefined)).filter(h=>h!==undefined),...ordered]
  const local=new Map<Source,typeof hubs[number]>()
  const bridgeIndex=bridges.length && hubs.length ? tree(bridges) : undefined
  if (hubs.length>1) for (const hub of hubs) for (const e of hub.members) local.set(e,hub)
  const batch: [Source,Source][] = []
  function consume() {
    // The optional circle table follows the ordinary edges in the
    // native index space. Omit it entirely on legacy requests.
    const rows: number[][]=[], circles: number[][]=[], ids=new Map<Source,number>()
    for (const pair of batch) for (const edge of pair) {
      if (!ids.has(edge)) ids.set(edge,(edge.disk ? circles : rows).push(edge.raw)-1)
    }
    const id=(e: Source)=>ids.get(e)!+(e.disk ? rows.length : 0)
    const indices=batch.map(([e,f])=>[id(e),id(f)])
    // The byte budget is per ABI response. If a batch of very large
    // dyadics exceeds it, retry disjoint halves on the same instance.
    function collect(pairs: number[][]): unknown[] {
      let data: unknown
      try {
        data=run(circles.length ? {edges:rows,circles,pairs} : {edges:rows,pairs})
      } catch (err) {
        const d=err instanceof KJValidationError ? err.details : null
        if (!d || typeof d!=='object' || !('code' in d) || d.code!=='unsupported_geometry' || pairs.length<2) throw err
        const half=pairs.length>>>1
        return collect(pairs.slice(0,half)).concat(collect(pairs.slice(half)))
      }
      if (!Array.isArray(data) || data.length!==pairs.length) reject('native event batch','validation_failed')
      return data
    }
    const data=collect(indices)
    for (const [i,[e,f]] of batch.entries()) {
      const same=simple && e.ring===f.ring
      const roots=decodeEvents(e,f,data[i],exponent)
      if (same && !roots && overlaps(e,f)) reject('overlapping edges')
      const contacts=roots ?? [...ends(e),...ends(f)]
      for (const p of contacts) {
        // Compare both sets of bounds even for contacts outside the trim.
        // On identical supports the other curve's ends are also events.
        const onFirst=active(e,p), onSecond=active(f,p)
        if (!onFirst || !onSecond) continue
        if (same) {
          if (!endpoint(e,p) || !endpoint(f,p)) reject('self-intersection')
        } else {
          // Closed rings own their start vertices. A T-junction appears in
          // both incident pairs, but only the outgoing pair owns its cut.
          // A shared vertex already exists on both edges (including when
          // coincident supports enumerate it twice).
          const onE=tip(e,p), onF=tip(f,p)
          if (onE && onF) continue
          // A representative can replace a reversed copy, so its original
          // outgoing neighbor may no longer be in the candidate tree.
          // In that case either end may own a cut. Sorting removes repeats.
          // A planned pair must deliver every reserved T-junction.
          // The other incident pair may have been skipped as redundant.
          if (!plan && !open && !copies?.size && !hubs.length && ((onE && cmp(p,at(e.a))) || (onF && cmp(p,at(f.a))))) continue
          spans += onE || onF ? 1 : 2
          if (!onE) e.cuts.push(p)
          if (!onF) f.cuts.push(p)
          if (spans>spanLimit+8192) compact()
        }
      }
    }
    batch.length=0
  }
  if (hubs.length) {
    if (spans+hubs.reduce((n,h)=>n+h.required,0)>spanLimit)
      reject('subdivision budget','unsupported_geometry')
    for (const hub of hubs) for (let i=0;i<hub.cuts.length;i+=2) {
      batch.push([hub.cuts[i]!,hub.cuts[i+1]!])
      if (batch.length===256) consume()
    }
    if (batch.length) consume()
    compact()
  }
  const lastTangent=new Map<Source,Direction>()
  const lastCrossing=new Map<Source,LineCut>()
  for (const e of edges) {
    const hub=hubs.length>1 ? local.get(e) : hubs[0]
    const member=hub?.members.has(e) ? hub : undefined
    const search=member ? member.other : index
    const near: Source[] = []
    if (search) candidates(search,e,near)
    if (member && bridgeIndex) candidates(bridgeIndex,e,near)
    const group=member?.siblings?.get(e)
    if (group) for (const f of group) near.push(f)
    for (const f of near) {
      if (f.ring>e.ring || (e.ring===f.ring && f.index>=e.index)) continue
      if (!needsEvents(e,f,lastTangent,simple && e.ring===f.ring ? null : lastCrossing)) continue
      if (plan && !plan.needsCut(e,f)) continue
      pairs++
      batch.push([e,f])
      if (batch.length===256) {
        consume()
        // A broad-phase overlap is not an output event. Bound the
        // initial stream by actual subdivisions plus one input limit.
        // Past this point each selected pair adds at least one span.
        // Periodic compaction also counts repeated cuts only once.
        if (!plan && pairs>=8192 && !(pairs & (pairs-1))) compact()
        if (!plan && pairs>=spans+4096) {
          compact()
          plan=cutPlanner(edges,spans,simple,ends,active)
        }
      }
    }
  }
  if (batch.length) consume()
  if (plan || spans>16384 || copies?.size) compact()
  plan?.verify()
  // Charge a repeated support once per use, after deduplicating cuts
  // shared by several contacts and before allocating graph vertices.
  if (copies?.size) {
    let expanded=spans
    for (const [source,list] of copies) {
      expanded+=(source.cuts.length-1)*list.length
      if (expanded>spanLimit) reject('subdivision budget','unsupported_geometry')
    }
  }
  const ids = new Map<Point,number>()
  const points: Point[] = []
  let previous: Point | undefined, next = -1
  for (const p of edges.flatMap(e=>e.cuts).sort(cmp)) {
    if (!previous || cmp(previous,p)) { next++; points.push(p) }
    ids.set(p,next)
    previous=p
  }
  // Release per-source cuts as the caller consumes the subdivision.
  function* subdivide(): Generator<Atom> {
    for (const source of edges) {
      const cuts = source.cuts.map(p => ({id:ids.get(p)!, t:parameter(source,p)}))
      source.cuts.length=0
      cuts.sort((a,b) => compare(a.t,b.t))
      const lo=source.trim ? parameter(source,source.trim.start) : zero
      const hi=source.trim ? parameter(source,source.trim.end) : one
      if (compare(cuts[0]!.t,lo) || compare(cuts.at(-1)!.t,hi)) reject('cut outside edge','validation_failed')
      for (let i=1;i<cuts.length;i++) {
        const l=cuts[i-1]!, h=cuts[i]!
        if (l.id===h.id) continue
        if (!compare(l.t,h.t)) reject('inconsistent cut order','validation_failed')
        yield {source,a:l.id,b:h.id,lo:l.t,hi:h.t,reverse:false}
      }
    }
  }
  return {atoms:subdivide(),points,capacity:spans}
}

// The vertex pair already fixes the chord. A line has one interval.
// A circle is then determined by its center, and the orientation
// relative to the ordered chord distinguishes complementary arcs.
function chordKey(s: Pick<Atom,'source'|'a'|'b'>) {
  const c=s.source.circle
  if (!c) return 'line'
  const gcd=(a:bigint,b:bigint)=>{
    while (b) [a,b]=[b,a%b]
    return a
  }
  const d=gcd(gcd(c.w,abs(c.x)),abs(c.y))
  return [sign(s.source.m)*(s.a<s.b?1:-1),c.x/d,c.y/d,c.w/d].join(',')
}

type Selected = Pick<Atom,'a'|'b'|'source'|'reverse'>

function span(s: Selected,points: Point[]): Atom {
  return {...s,lo:parameter(s.source,points[s.a]!),hi:parameter(s.source,points[s.b]!)}
}

// A dart starts at origin[d], its mate is d^1. Only the current star
// needs exact tangent vectors. Keeping them for the entire graph makes
// the peak live set unnecessarily large on dense arrangements.
function incidence(vertices: number,capacity: number) {
  const head=new Int32Array(vertices).fill(-1)
  const next=new Int32Array(2*capacity), origin=new Int32Array(2*capacity)
  const insert=(d: number,v: number)=>{
    origin[d]=v
    next[d]=head[v]!
    head[v]=d
  }
  return {head,next,origin,insert}
}

// Directed winding is constant along either side of an open interval.
// At a vertex, crossing an outgoing dart counterclockwise adds one to
// its owner's winding. Incoming darts subtract one. All coincident
// darts must change winding together, before testing the fill program.
function select(atoms: Iterable<Atom>,index: Tree,program: Program,points: Point[],capacity: number,copies: Copies) {
  const {head,next,origin,insert}=incidence(points.length,capacity)
  const sources: Source[]=[]
  let expanded=0
  for (const s of atoms) {
    expanded+=1+(copies.get(s.source)?.length??0)
    if (expanded>arrangementSpanLimit) reject('subdivision budget','unsupported_geometry')
    const d=2*sources.length
    if (d>=origin.length) reject('invalid span capacity','validation_failed')
    insert(d,s.a)
    insert(d+1,s.b)
    sources.push(s.source)
  }
  const size=sources.length, count=program.count
  // Each original line or arc contributes at most two ray crossings.
  // A stack of identical rings can exceed signed 16-bit range, even
  // after its geometry has been reduced to two unique semicircles.
  const right=new Int32Array(size*count)
  const labels=new Uint8Array(size) // 0 unseen, 1 interior/exterior, 2 forward, 3 reversed, 4 duplicate
  const queued=new Uint8Array(points.length)
  const queue: number[]=[]
  const schedule=(d: number)=>{
    const v=origin[d]!
    if (!queued[v]) { queued[v]=1; queue.push(d) }
  }
  function interval(i: number): Selected {
    return {source:sources[i]!,a:origin[2*i]!,b:origin[2*i+1]!,reverse:labels[i]===3}
  }
  function record(i: number,w: number[]) {
    const base=i*count
    if (!labels[i]) right.set(w,base)
    else for (let j=0;j<count;j++) {
      if (right[base+j]!==w[j]) reject('inconsistent winding transport','validation_failed')
    }
  }
  for (let seed=0;seed<size;seed++) {
    if (labels[seed]) continue
    // One independent ray test per connected component captures the
    // winding contributed by all enclosing, disconnected components.
    const initial=sides(span(interval(seed),points),index,program)
    record(seed,initial.right)
    schedule(2*seed)
    while (queue.length) {
      const start=queue.pop()!, v=origin[start]!, p=points[v]!
      const star: Germ[]=[]
      for (let d=head[v]!;d>=0;d=next[d]!) {
        star.push(germ(d,!!(d&1),sources[d>>1]!,p,false))
      }
      star.sort((a,b)=>polar(a,b) || a.id-b.id)
      // Use the first source interval for each support in both stars.
      const groups: number[]=[]
      let first=-1
      for (let k=0;k<star.length;k++) {
        if (k && !polar(star[k-1]!,star[k]!)) {
          if (origin[star[k-1]!.id^1]!==origin[star[k]!.id^1])
            reject('inconsistent coincident endpoints','validation_failed')
          continue
        }
        if (star[k]!.id===start) first=groups.length
        groups.push(k)
      }
      if (first<0) reject('missing winding seed','validation_failed')
      const base=(start>>1)*count
      const winding=Array.from(right.subarray(base,base+count))
      // At the opposite endpoint the known right side becomes the left
      // of the outgoing twin. Walk clockwise there to start in that sector.
      const step=(start&1) ? -1 : 1
      let filled=program.filled(winding)
      for (let j=0;j<groups.length;j++) {
        const group=(first+step*j+groups.length)%groups.length
        const begin=groups[group]!, end=groups[group+1]??star.length
        const d=star[begin]!.id, i=d>>1
        const beforeIsRight=((d^start)&1)===0
        if (beforeIsRight) record(i,winding)
        for (let k=begin;k<end;k++) {
          const ray=star[k]!, id=ray.id>>1, curve=sources[id]!
          const delta=ray.incoming ? -step : step
          winding[program.owners[curve.ring]!]!+=delta
          // The same physical span can carry several operands and either
          // orientation. A cancellation in one operand need not cancel another.
          const repeated=copies.get(curve)
          if (repeated) for (const copy of repeated)
            winding[program.owners[copy.curve.ring]!]!+=copy.flipped ? -delta : delta
          if (k!==begin) {
            if (labels[id] && labels[id]!==4) reject('inconsistent coincident owner','validation_failed')
            labels[id]=4
          }
        }
        if (!beforeIsRight) record(i,winding)
        if (i===seed && !j && start===2*seed && winding.some((n,k)=>n!==initial.left[k]))
          reject('winding seed disagreement','validation_failed')
        const after=program.filled(winding)
        const label=filled===after ? 1 : (beforeIsRight ? filled : after) ? 3 : 2
        if (labels[i] && labels[i]!==label) reject('inconsistent incident sides','validation_failed')
        labels[i]=label
        filled=after
        schedule(d^1)
      }
      if (winding.some((n,k)=>n!==right[base+k])) reject('unbalanced winding star','validation_failed')
    }
  }
  const result: Selected[]=[]
  for (let i=0;i<size;i++) if (labels[i]===2 || labels[i]===3) result.push(interval(i))
  return result
}

// All outgoing germs at one vertex share its radical. Compare bearings
// by the exact cross product, then signed curvature for common tangents.
// A line has zero curvature. At equal tangent and curvature two germs
// coincide on an open interval and should have been coalesced already.
function germ(id: number, incoming: boolean, source: Source, p: Point, reverse: boolean) {
  const c = source.circle, orientation = incoming===reverse ? 1n : -1n
  const k = orientation*BigInt(sign(source.m))
  const x = c ? k*(c.y*p.w-c.w*p.y) : orientation*source.dx
  const y = c ? k*(c.w*p.x-c.x*p.w) : orientation*source.dy
  const u = c ? -k*c.w*p.v : 0n, v = c ? k*c.w*p.u : 0n
  const sy = radical(y,v,p.r)
  const half = sy<0 || (!sy && radical(x,u,p.r)<0) ? 1 : 0
  return {id,incoming,x,y,u,v,r:p.r,half,curvature:c ? k*c.w*c.w : 0n,den:c?.rr ?? 1n}
}

type Germ = ReturnType<typeof germ>
function polar(a: Germ,b: Germ) {
  return a.half-b.half || -radical(
    a.x*b.y-a.y*b.x+(a.u*b.v-a.v*b.u)*a.r,
    a.x*b.v+a.u*b.y-a.y*b.u-a.v*b.x,a.r
  ) || sign(a.curvature*b.den-b.curvature*a.den)
}

function trace(edges: KJAlgebraicEdge[],points: Point[],boundary: Selected[]) {
  const links=incidence(points.length,edges.length)
  for (const [id,e] of edges.entries()) {
    links.insert(2*id,e.from)
    links.insert(2*id+1,e.to)
  }
  const next=new Int32Array(edges.length).fill(-1)
  for (let v=0;v<points.length;v++) {
    const star: Germ[]=[]
    for (let d=links.head[v]!;d>=0;d=links.next[d]!) {
      const id=d>>1
      star.push(germ(id,!!(d&1),boundary[id]!.source,points[v]!,edges[id]!.reverse))
    }
    star.sort(polar)
    for (const [i,g] of star.entries()) {
      // Following the filled face keeps it on the left. The successor
      // is the clockwise neighbor of the reversed incoming germ.
      const prev = star[(i+star.length-1)%star.length]!
      if (prev.incoming===g.incoming || !polar(g,prev)) reject('unbalanced junction','validation_failed')
      if (g.incoming) next[g.id]=prev.id
    }
  }
  return simpleLoops(edges,next)
}

function simpleLoops(edges: {from:number;to:number}[],next: Int32Array) {
  const seen = new Uint8Array(edges.length), loops: number[][] = []
  for (let i=0;i<edges.length;i++) {
    if (seen[i]) continue
    const stack: number[] = [], nodes = new Map<number,number>()
    let j=i
    do {
      const e = edges[j]!
      if (j<0 || seen[j]) reject('unbalanced junction','validation_failed')
      seen[j]=1
      nodes.set(e.from,stack.length)
      stack.push(j)
      const at = nodes.get(e.to)
      if (at!==undefined) {
        const loop = stack.splice(at)
        for (const k of loop) nodes.delete(edges[k]!.from)
        loops.push(loop)
      }
      j=next[j]!
    } while (j!==i)
    if (stack.length) reject('open walk','validation_failed')
  }
  return loops
}

function encode(p: Point): KJAlgebraicPoint {
  return {x:String(p.x),y:String(p.y),u:String(p.u),v:String(p.v),r:String(p.r),w:String(p.w)}
}

async function arrange<T extends KJRegionSource>(contours: readonly T[], options: KJContourBackendOptions,
    simple: boolean, program: Program) {
  const {inputs,exponent} = sources(contours,simple)
  const all = inputs.flat()
  const run = await eventRunner(options)
  if (!all.length) return {sources:contours,exponent,points:[],edges:[],loops:[],holes:[]}
  const index = tree(all)
  // Simple inputs must still pass per-ring overlap and intersection checks.
  // The winding seed uses every original occurrence, even after grouping.
  const {unique,copies}=simple ? {unique:all,copies:new Map() as Copies} : uniqueSources(all)
  const candidates=copies.size ? tree(unique) : index
  const {atoms,points,capacity} = partition(unique,candidates,exponent,run,simple,false,copies)
  const boundary = select(atoms,index,program,points,capacity,copies)
  const ids = new Map<number,number>(), used: Point[] = []
  const indexOf = (i: number) => {
    if (!ids.has(i)) { ids.set(i,used.length); used.push(points[i]!) }
    return ids.get(i)!
  }
  const edges = boundary.map(({a,b,source:{ring,index},reverse}) => ({
    from:indexOf(reverse?b:a),to:indexOf(reverse?a:b),ring,index,reverse,
  }))
  const loops = trace(edges,used,boundary)
  const holes = loops.map(loop=>clockwise(loop.map(i=>span(boundary[i]!,points)),loop.map(i=>used[edges[i]!.from]!)))
  return {sources:contours,exponent,points:used.map(encode),edges,loops,holes}
}

// Each open arrangement cell has constant winding for every operand.
// Boolean evaluation on these cells is closed under regularization, so
// intermediate results need neither rounded coordinates nor new bulges.
function compile(operands: readonly KJRegionOperand[], steps: readonly KJRegionStep[]): Program {
  const count = operands.length
  const owners = operands.flatMap(({contours},i)=>contours.map(()=>i))
  const values = new Array<boolean>(count+steps.length)
  function filled(winding: number[]) {
    for (let i=0;i<count;i++) {
      const n = winding[i]!
      values[i]=operands[i]!.fillRule==='nonzero' ? n!==0 : (n&1)!==0
    }
    let end = count
    for (const {operation,left,right} of steps) {
      const l = values[left]!, r = values[right]!
      values[end++]=booleanValue(operation,l,r)
    }
    return values[end-1]!
  }
  return {owners,count,filled}
}

function booleanValue(operation: KJRegionOperation,l: boolean,r: boolean) {
  return operation==='union' ? l||r : operation==='intersection' ? l&&r : operation==='difference' ? l&&!r : l!==r
}

function pair(operation: KJRegionOperation) {
  return [{operation,left:0,right:1}]
}

export async function constructBoundary(request: KJPlanarContourRequest, options: KJContourBackendOptions): Promise<KJAlgebraicBoundary> {
  const {operation,contours} = request
  if (operation==='offset') return reject('offset','unsupported_geometry')
  const inputs = contours.map(c=>({fillRule:'evenodd' as const,contours:[c]}))
  const graph = await arrange(contours,options,true,compile(inputs,pair(operation)))
  return deepFreeze({schema:'kjdraw.algebraic-boundary.v1',operation,...graph}) as KJAlgebraicBoundary
}

async function evaluate(inputs: readonly KJRegionOperand[], steps: readonly KJRegionStep[], options: KJContourBackendOptions) {
  const operands = inputs.map(o=>({fillRule:o.fillRule,count:o.contours.length}))
  const graph = await arrange(inputs.flatMap(o=>o.contours),options,false,compile(inputs,steps))
  return {operands,...graph}
}

export async function constructRegion(request: KJAlgebraicRegionRequest, options: KJContourBackendOptions): Promise<KJAlgebraicRegion> {
  const {operation,operands} = request
  const graph = await evaluate(operands,pair(operation),options)
  return deepFreeze({schema:'kjdraw.algebraic-region.v1',operation,...graph}) as KJAlgebraicRegion
}

export async function constructSequence(request: KJAlgebraicSequenceRequest, options: KJContourBackendOptions): Promise<KJAlgebraicSequence> {
  const {operands,steps} = request
  const graph = await evaluate(operands,steps,options)
  return deepFreeze({schema:'kjdraw.algebraic-sequence.v1',steps,...graph}) as KJAlgebraicSequence
}

// A combinatorial map for arbitrary finite open segments. Each edge
// contributes two darts. The left face follows the clockwise predecessor
// of the twin, including the U-turn at the tip of a dangling branch.
function networkWalks(atoms: Selected[],points: Point[]) {
  const links=incidence(points.length,atoms.length)
  for (const [i,{a,b}] of atoms.entries()) {
    links.insert(2*i,a)
    links.insert(2*i+1,b)
  }
  const next=new Int32Array(atoms.length*2)
  for (let v=0;v<points.length;v++) {
    const star: Germ[]=[]
    for (let d=links.head[v]!;d>=0;d=links.next[d]!)
      star.push(germ(d,false,atoms[d>>1]!.source,points[v]!,!!(d&1)))
    star.sort(polar)
    for (const [i,g] of star.entries()) {
      const prev=star[(i+star.length-1)%star.length]!
      if (star.length>1 && !polar(g,prev)) reject('duplicate outgoing tangent','validation_failed')
      next[g.id^1]=prev.id
    }
  }
  const walks: number[][]=[], owner=new Int32Array(next.length).fill(-1)
  for (let i=0;i<2*atoms.length;i++) {
    if (owner[i]!==-1) continue
    const walk: number[]=[]
    let j=i
    while (owner[j]===-1) {
      owner[j]=walks.length
      walk.push(j)
      j=next[j]!
    }
    if (j!==i) reject('broken network orbit','validation_failed')
    walks.push(walk)
  }
  return {walks,owner}
}

function components(count: number) {
  const parent=Array.from({length:count},(_,i)=>i)
  const find=(i: number) => {
    while (i!==parent[i]) {
      parent[i]=parent[parent[i]!]!
      i=parent[i]!
    }
    return i
  }
  return {find,join:(a: number,b: number)=>{parent[find(a)]=find(b)}}
}

// A walk already identifies a face within its connected component.
// Across disconnected components, two incident walks facing the same
// empty scan interval belong to one face. Scan through each component
// at least once. Euler's formula and the unique outer walk per component
// guard against a missed connection or an inconsistent embedding.
function networkFaces(atoms: Selected[],points: Point[],walks: number[][],owner: Int32Array) {
  const nodes=components(points.length)
  for (const {a,b} of atoms) nodes.join(a,b)
  const outer=new Map<number,number>()
  const floating=walks.length, faces=components(floating+1)
  const roots=atoms.map(s=>nodes.find(s.a)), pending=new Set(roots)
  const count=pending.size
  let work=0
  function scan(turn: boolean) {
    const coord=turn ? Y : X
    const xs=points.map(coord)
    // Retained intervals from a single source stay in parameter order.
    // Slice the full source once, then locate each hit among those
    // intervals. Gaps can occur when an earlier source owns an overlap.
    const curves=new Map<number,Piece>(), endsAt=new Map<number,number>()
    function locate(begin: number,t: Value) {
      const source=atoms[begin]!.source, end=endsAt.get(begin)!
      let lo=begin,hi=end
      while (lo<hi) {
        const mid=(lo+hi)>>>1
        if (compare(parameter(source,points[atoms[mid]!.b]!),t)<=0) lo=mid+1
        else hi=mid
      }
      return lo<end && compare(parameter(source,points[atoms[lo]!.a]!),t)<0 ? lo : -1
    }
    // Each connected component projects to a closed interval. Of
    // those still unseen, take the earliest right endpoint and probe
    // the open slab immediately to its left. This also hits every
    // remaining interval beginning strictly before that endpoint.
    // No one probe can also cover an interval starting at or beyond
    // it, so repeating this greedy choice minimizes the probe count.
    // Zero-width components are handled after rotating the axes.
    const rightmost = new Map<number,Value>(),leftmost=new Map<number,Value>()
    const intervals: {lo:Value;hi:Value;id:number}[]=[]
    for (let begin=0;begin<atoms.length;) {
      const source=atoms[begin]!.source
      let end=begin+1
      while (end<atoms.length && atoms[end]!.source===source) end++
      endsAt.set(begin,end)
      const rotate=({x,y}: Piece['a'])=>({x:y,y:-x})
      const curve=turn ? piece(rotate(source.a),rotate(source.b),source.ring,source.m,source.n) : source
      curves.set(begin,curve)
      const c=curve.circle, extrema: {id:number;x:Value}[]=[]
      if (c) for (const k of [-1n,1n]) {
        const p={x:c.x,y:c.y,u:k,v:0n,r:c.rr,w:c.w}
        xs.push(X(p))
        if (!covers(curve,p)) continue
        const id=locate(begin,parameter(curve,p))
        if (id>=0) extrema.push({id,x:X(p)})
      }
      let minX=coord(points[atoms[begin]!.a]!),maxX=minX
      for (let i=begin;i<end;i++) {
        const s=atoms[i]!
        const a=coord(points[s.a]!), b=coord(points[s.b]!)
        let low=compare(a,b)<0 ? a : b
        let high=low===a ? b : a
        for (const {id,x} of extrema) if (i===id) {
          if (compare(x,low)<0) low=x
          if (compare(x,high)>0) high=x
        }
        if (compare(low,minX)<0) minX=low
        if (compare(high,maxX)>0) maxX=high
        const root=roots[i]!
        if (pending.has(root) && compare(low,high)<0) {
          const left=leftmost.get(root)
          if (!left || compare(low,left)<0) leftmost.set(root,low)
          const right=rightmost.get(root)
          if (!right || compare(high,right)>0) rightmost.set(root,high)
        }
      }
      if (compare(minX,maxX)<0) intervals.push({lo:minX,hi:maxX,id:begin})
      begin=end
    }
    if (!rightmost.size) return
    xs.sort(compare)
    type Probe={x:bigint;d:bigint}
    type Crossing={hit:Hit;below:number;above:number;root:number;begin:number}
    function crossingsAt(begin:number,q:Probe,out:Crossing[]) {
      const e=curves.get(begin)!, hits:Hit[]=[]
      slice(e,q.x,q.d,hits)
      for (const h of hits) {
        const t=parameter(e,{x:q.x*(h.w/q.d),y:h.a,u:0n,v:h.b,r:h.r,w:h.w})
        const i=locate(begin,t)
        if (i<0) continue
        const above=2*i+(h.delta>0 ? 0 : 1)
        out.push({hit:h,below:owner[above^1]!,above:owner[above]!,root:roots[i]!,begin})
      }
    }

    // A long stack of unchanging curves can cover many disjoint short
    // components. Instead of slicing that stack at every probe, index
    // branches whose order is invariant over a range of probe columns.
    function indexed() {
      type Query={root:number;q:Probe;bottom?:Crossing;below?:{hit:Hit;walk:number}}
      const queries:Query[]=[],byRoot=new Map<number,Query>()
      let last:Value|undefined
      for (const [root,left] of [...leftmost].sort((a,b)=>compare(a[1],b[1]))) {
        if (!pending.has(root)) continue
        let q=queries.at(-1)?.q
        if (!last || compare(last,left)) {
          let lo=0,hi=xs.length
          while (lo<hi) {
            const mid=(lo+hi)>>>1
            if (compare(xs[mid]!,left)<=0) lo=mid+1
            else hi=mid
          }
          if (lo===xs.length) reject('missing left slab','validation_failed')
          q=between(left,xs[lo]!)
          if (!q) reject('network section isolation budget','precision_exhausted')
          last=left
        }
        const item={root,q:q!}
        queries.push(item)
        byRoot.set(root,item)
      }
      if (!queries.length) return
      // Number of queries strictly before a vertex or a circular extremum.
      function rank(x:Value) {
        let lo=0,hi=queries.length
        while (lo<hi) {
          const mid=(lo+hi)>>>1,q=queries[mid]!.q
          if (compare({a:q.x,b:0n,r:0n,w:q.d},x)<0) lo=mid+1
          else hi=mid
        }
        return lo
      }
      type Range={begin:number;l:number;r:number}
      const ranges:Range[]=[]
      for (const {id:begin,lo,hi} of intervals) {
        const end=endsAt.get(begin)!,c=curves.get(begin)!.circle
        const l=rank(lo),r=rank(hi)
        if (l===r) continue
        const events=[l,r]
        const add=(x:Value)=>{
          const k=rank(x)
          if (l<k && k<r) events.push(k)
        }
        if (c) for (const u of [-1n,1n]) add({a:c.x,b:u,r:c.rr,w:c.w})
        let previous:Query|undefined
        for (let i=begin;i<end;i++) {
          const s=atoms[i]!
          add(coord(points[s.a]!))
          add(coord(points[s.b]!))
          const query=byRoot.get(roots[i]!)
          if (query && query!==previous) {
            const local:Crossing[]=[]
            crossingsAt(begin,query.q,local)
            for (const h of local) if (h.root===query.root &&
                (!query.bottom || compare(h.hit,query.bottom.hit)<0)) query.bottom=h
            previous=query
          }
        }
        events.sort((a,b)=>a-b)
        for (let i=1;i<events.length;i++) if (events[i-1]!==events[i])
          ranges.push({begin,l:events[i-1]!,r:events[i]!})
      }
      for (const query of queries) if (!query.bottom) reject('uncovered left slab','validation_failed')

      // Each node stores branches spanning all its query columns. No
      // retained endpoint, intersection or extremum lies between those
      // columns on these branches. A major arc can give two hits, with
      // opposite delta. Re-evaluate that branch at the actual query x.
      function search(l:number,r:number,rows:Range[]) {
        const mid=(l+r)>>>1, left:Range[]=[],right:Range[]=[],list:Crossing[]=[]
        const sample=queries[l]!.q
        for (const row of rows) {
          if (row.l<=l && row.r>=r) crossingsAt(row.begin,sample,list)
          else {
            if (row.l<mid) left.push(row)
            if (row.r>mid) right.push(row)
          }
        }
        list.sort((a,b)=>compare(a.hit,b.hit))
        for (let i=1;i<list.length;i++) if (!compare(list[i-1]!.hit,list[i]!.hit))
          reject('unsplit section contact','validation_failed')
        for (let j=l;list.length && j<r;j++) {
          const item=queries[j]!,q=item.q
          let low=0,high=list.length
          while (low<high) {
            const k=(low+high)>>>1,row=list[k]!
            let hit:Hit|undefined=row.hit
            if (sample!==q) {
              const hits:Hit[]=[]
              slice(curves.get(row.begin)!,q.x,q.d,hits)
              hit=hits.find(h=>h.delta===row.hit.delta)
              if (!hit) reject('missing section branch','validation_failed')
            }
            const order=compare(hit,item.bottom!.hit)
            if (order<0) {
              if (!item.below || compare(item.below.hit,hit)<0)
                item.below={hit,walk:row.above}
              low=k+1
            } else {
              if (!order && (row.begin!==item.bottom!.begin || row.hit.delta!==item.bottom!.hit.delta))
                reject('unsplit network contact','validation_failed')
              high=k
            }
          }
        }
        if (left.length) search(l,mid,left)
        if (right.length) search(mid,r,right)
      }
      search(0,queries.length,ranges)
      // The downward ray from a component's lowest crossing reaches
      // its containing face. If it sees another exterior walk, the
      // neighbor began earlier or has a lower crossing in this same
      // first slab. Hence links between pending exteriors are acyclic.
      for (const {root,bottom,below} of queries) {
        pending.delete(root)
        outer.set(root,bottom!.below)
        faces.join(bottom!.below,below?.walk??floating)
      }
    }
    // Scan slabs in order. A disconnected drawing can contain thousands
    // of disjoint curves. Only intervals covering the slab need slicing.
    const starts=intervals.slice().sort((a,b)=>compare(a.lo,b.lo))
    const ends=intervals.sort((a,b)=>compare(a.hi,b.hi))
    const active=new Set<number>()
    let start=0,end=0
    for (const [root,right] of [...rightmost].sort((a,b)=>compare(a[1],b[1]))) {
      if (!pending.has(root)) continue
      let lo=0,hi=xs.length
      while (lo<hi) {
        const m=(lo+hi)>>>1
        if (compare(xs[m]!,right)<0) lo=m+1
        else hi=m
      }
      if (!lo) reject('missing network slab','validation_failed')
      const x=xs[lo-1]!
      const q=between(x,right)
      if (!q) reject('network section isolation budget','precision_exhausted')
      const crossings:Crossing[]=[]
      while (start<starts.length && compare(starts[start]!.lo,x)<=0) active.add(starts[start++]!.id)
      while (end<ends.length && compare(ends[end]!.hi,x)<=0) active.delete(ends[end++]!.id)
      if (work+active.size>4096+3*atoms.length) return indexed()
      work+=active.size
      for (const begin of active) crossingsAt(begin,q,crossings)
      crossings.sort((a,b)=>compare(a.hit,b.hit))
      let last=floating, prev: Hit | undefined
      for (const hit of crossings) {
        if (prev && !compare(prev,hit.hit)) reject('unsplit network contact','validation_failed')
        if (pending.delete(hit.root)) outer.set(hit.root,hit.below)
        faces.join(last,hit.below)
        last=hit.above
        prev=hit.hit
      }
      if (pending.has(root)) reject('uncovered network slab','validation_failed')
      faces.join(last,floating)
    }
  }
  scan(false)
  if (pending.size) scan(true)
  if (pending.size) reject('unseen network component','validation_failed')
  const voids=new Set(outer.values())
  const result: {shell: number|null; holes:number[]}[]=[{shell:null,holes:[]}]
  const index=new Map([[faces.find(floating),0]])
  for (let i=0;i<walks.length;i++) {
    if (voids.has(i)) continue
    const root=faces.find(i)
    if (index.has(root)) reject('multiple network shells','validation_failed')
    index.set(root,result.length)
    result.push({shell:i,holes:[]})
  }
  // The order of discovery depends on the slab schedule. Emit hole
  // walks in graph order, independent of the choice of section.
  for (const i of [...voids].sort((a,b)=>a-b)) {
    const id=index.get(faces.find(i))
    if (id===undefined) reject('unattached network walk','validation_failed')
    result[id]!.holes.push(i)
  }
  if (points.length-atoms.length+result.length!==1+count) reject('network Euler mismatch','validation_failed')
  return result
}

type Copies = Map<Source,{curve:Source;flipped:boolean}[]>

// Collapse identical source intervals before enumerating candidate pairs.
// The chord and signed bulge are exact on the common grid. For partial
// arcs the key also contains the exact phases, never the proxy coordinates.
function uniqueSources(all: Source[]) {
  const copies: Copies=new Map()
  const seen=new Map<string,{curve:Source;backwards:boolean}>()
  const unique: Source[]=[]
  for (const curve of all) {
    const {a,b,m,n,trim}=curve
    const backwards=a.x>b.x || (a.x===b.x && a.y>b.y)
    const [p,q]=backwards ? [b,a] : [a,b]
    let key=[p.x,p.y,q.x,q.y,backwards?-m:m,n].join(',')
    if (trim && (cmp(trim.start,at(a)) || cmp(trim.end,at(b)))) {
      const {fromPhase:u,toPhase:v}=trim
      key+=backwards ? ','+v+','+u : ','+u+','+v
    }
    const first=seen.get(key)
    if (!first) {
      unique.push(curve)
      seen.set(key,{curve,backwards})
    } else {
      const group=copies.get(first.curve)??[]
      group.push({curve,flipped:first.backwards!==backwards})
      copies.set(first.curve,group)
    }
  }
  return {copies,unique}
}

// On one semicircle the x order is strict. Certifying adjacent
// endpoints certifies the entire ordering, including any gaps. Slice
// the ordered points once per interval instead of testing every pair.
function orderedHalf(angles:AngularCuts,half:Source[],upper:boolean,requested:TipRequests) {
  // Distinct phases may initially project to identical points. Sort
  // by exact phase so ties and retries are independent of input order.
  // The rightmost seam (phase zero) is last on both halves.
  const phases=new Map<Point,bigint>()
  for (const s of half) {
    const t=s.trim!
    phases.set(t.start,t.fromPhase)
    phases.set(t.end,t.toPhase)
  }
  const points=[...phases.keys()].sort((a,b)=>{
    const x=phases.get(a)!, y=phases.get(b)!
    if (x===y) return 0
    if (!x || !y) return x ? -1 : 1
    return (x<y)===upper ? 1 : -1
  })
  let retry=false
  for (let i=1;i<points.length;i++) {
    try {
      if (angles.order(points[i-1]!,points[i]!)>=0) reject('non-increasing angular cuts','validation_failed')
    } catch (error) {
      if (!(error instanceof RefineAngle)) throw error
      requestPrecision(requested,error)
      retry=true
    }
  }
  return retry ? undefined : points
}

function splitSharedHalf(half:Source[],points:Point[]) {
  if (!half.length) return 0
  const position=new Map<Point,number>()
  for (const [i,p] of points.entries()) position.set(p,i)
  const table={points,position}
  let count=0
  for (const s of half) {
    const trim=s.trim!
    const a=position.get(trim.start)!, b=position.get(trim.end)!
    const spans=Math.abs(a-b)
    count+=spans
    if (spans>1) s.sharedCuts=table
  }
  return count
}

// Every copy is charged, but only the surviving representative needs
// a mutable slice. Single intervals already have their two endpoints.
function materializeCuts(edges:Source[]) {
  for (const e of edges) {
    if (!e.sharedCuts) continue
    const {points,position}=e.sharedCuts,t=e.trim!
    const a=position.get(t.start)!, b=position.get(t.end)!
    e.cuts=points.slice(Math.min(a,b),Math.max(a,b)+1)
  }
}

// Each supporting circle has its own phase table and precision. The
// full diameter is on the lifted integer grid, even if its binary64
// endpoints would both round to the same world coordinate.
function angularFamily(ids: number[],curves: readonly KJNetworkSource[],inputs: Source[][],
    rows: Source[][],requested:TipRequests) {
  const id=ids[0]!, diameter=inputs[id]![0]!
  const {a,b}=diameter
  for (;;) {
    const angles=new AngularCuts(id,96,(a.x+b.x)/2n,a.y,(b.x-a.x)/2n,requested.get(id))
    const lower: Source[]=[], upper: Source[]=[]
    try {
      for (const source of ids) {
        const arc=curves[source] as KJNetworkArc
        const trims=angles.split(source,arc.startAngle,arc.endAngle,arc.clockwise,arc.startAngleDegrees,arc.endAngleDegrees)
        rows[source]=trims.map(trim=>{
          const s={...inputs[source]![trim.index]!,trim,cuts:[trim.start,trim.end]}
          const side=sign(s.dx)===sign(s.m) ? lower : upper
          side.push(s)
          return s
        })
      }
      const lo=orderedHalf(angles,lower,false,requested)
      const hi=orderedHalf(angles,upper,true,requested)
      if (!lo || !hi) continue
      return {angles,count:splitSharedHalf(lower,lo)+splitSharedHalf(upper,hi)}
    } catch (error) {
      if (!(error instanceof RefineAngle)) throw error
      requestPrecision(requested,error)
    }
  }
}

// All uses of a phase on the same circle share a single point. An
// external contact upgrades just that point, including reversed uses.
type TipRequests = Map<number,Map<string,number>>
function requestPrecision(requested: TipRequests,error: RefineAngle) {
  if (error.bits>=6144) reject('angular endpoint isolation budget','precision_exhausted')
  if (error.phase===undefined) reject('missing angular phase','validation_failed')
  let phases=requested.get(error.group)
  if (!phases) requested.set(error.group,phases=new Map())
  const key=error.phase.toString(16)
  phases.set(key,Math.max(phases.get(key)??0,error.bits*2))
}

export async function constructNetwork(curves: readonly KJNetworkSource[], options: KJContourBackendOptions): Promise<KJAlgebraicNetwork> {
  const paths=curves.map(c=>'center' in c ? c : ({closed:true as const,vertices:[{point:c.start,bulge:c.bulge},{point:c.end}]}))
  const {inputs,exponent}=sources(paths,false,true)
  const run=await eventRunner(options)
  const groups=new Map<string,number[]>()
  let angularBudget=arrangementSpanLimit
  for (const [i,curve] of curves.entries()) {
    if (!('startAngle' in curve)) {
      angularBudget-=inputs[i]!.length
      continue
    }
    const {a,b}=inputs[i]![0]!
    const key=[a.x,b.x,a.y].join(',')
    const ids=groups.get(key)
    if (ids) ids.push(i)
    else groups.set(key,[i])
  }
  const requested:TipRequests=new Map()
  for (;;) {
    const rows=inputs.slice(), circles: AngularCuts[]=[]
    let budget=angularBudget
    for (const ids of groups.values()) {
      const {angles,count}=angularFamily(ids,curves,inputs,rows,requested)
      budget-=count
      circles.push(angles)
    }
    // Validate every sweep before classifying subdivision overflow.
    // A later zero sweep must not be hidden by a dense first circle.
    if (budget<0) reject('subdivision budget','unsupported_geometry')
    const all=rows.flat()
    if (all.length>arrangementSpanLimit) reject('network exceeds '+arrangementSpanLimit+' spans','unsupported_geometry')
    const {unique,copies}=uniqueSources(all)
    try {
      if (circles.length) {
        // An exact half can be represented by an earlier bulge copy.
        // Its original ARC still contributes its entire support.
        checkTrimSupports(all)
        boundTrims(unique)
        materializeCuts(unique)
      }
      const {atoms,points}=unique.length ? partition(unique,tree(unique),exponent,run,false,true,copies) : {atoms:[],points:[]}
      return finishNetwork(curves,exponent,circles,atoms,points,copies)
    } catch (error) {
      if (!(error instanceof RefineAngle)) throw error
      // The failing phase must at least double its precision.
      // A second, read-only incidence pass batches other conflicts
      // without changing unrelated proxies. It only schedules precision.
      // The next construction must certify every order again.
      requestPrecision(requested,error)
      boundTrims(unique)
      checkTrimSupports(all,requested,unique)
      for (const list of inputs) for (const e of list) e.cuts=[at(e.a),at(e.b)]
    }
  }
}

function finishNetwork(curves: readonly KJNetworkSource[],exponent:number,circles:AngularCuts[],
    atoms: Iterable<Atom>,points: Point[],copies:Copies) {
  let uses=0
  const unique: Selected[]=[], edges: {from:number;to:number;uses:KJNetworkUse[]}[]=[]
  // The span bound keeps this unordered vertex-pair key below 2^53.
  // Most pairs have just one interval. Index by support only when
  // several distinct arcs share the same pair of vertices.
  const candidates=new Map<number,number|Map<string,number>>()
  for (const s of atoms) {
    const key=Math.min(s.a,s.b)*points.length+Math.max(s.a,s.b)
    let group=candidates.get(key)
    if (typeof group==='number') {
      group=new Map([[chordKey(unique[group]!),group]])
      candidates.set(key,group)
    }
    const support=group ? chordKey(s) : ''
    let i=group?.get(support)
    if (i===undefined) {
      i=unique.length
      unique.push({source:s.source,a:s.a,b:s.b,reverse:false})
      edges.push({from:s.a,to:s.b,uses:[]})
      if (group===undefined) candidates.set(key,i)
      else group.set(support,i)
    }
    const edge=edges[i]!
    const append=(curve: Source,flipped: boolean)=>{
      if (++uses>arrangementSpanLimit) reject('subdivision budget','unsupported_geometry')
      const use={source:curve.ring,reverse:(s.a!==edge.from)!==flipped}
      edge.uses.push(curve.disk ? {...use,half:curve.index as 0|1} : use)
    }
    append(s.source,false)
    for (const copy of copies.get(s.source)??[]) append(copy.curve,copy.flipped)
  }
  candidates.clear()
  if (copies.size) for (const e of edges) e.uses.sort((a,b)=>a.source-b.source)
  const {walks,owner}=networkWalks(unique,points)
  const faces=networkFaces(unique,points,walks,owner)
  const angleBounds=circles.flatMap(angles=>angles.evidence(p=>{
    let low=0, high=points.length
    while (low<high) {
      const mid=(low+high)>>>1
      if (cmp(points[mid]!,p)<0) low=mid+1
      else high=mid
    }
    if (low===points.length || cmp(points[low]!,p)) reject('missing ARC endpoint','validation_failed')
    return low
  })).sort((a,b)=>a.source-b.source)
  return deepFreeze({schema:'kjdraw.algebraic-network.v1',sources:curves,exponent,
    ...(angleBounds.length ? {angleBounds} : {}),
    points:points.map(encode),edges,walks,faces}) as KJAlgebraicNetwork
}

export interface KJNetworkOperand {
  readonly fillRule: KJRegionFillRule
  /** Directed curves may be unordered. Their signed endpoint counts must balance. */
  readonly curves: readonly KJNetworkSource[]
}

export interface KJNetworkRegionRequest {
  readonly operation: KJRegionOperation
  readonly operands: readonly [KJNetworkOperand,KJNetworkOperand]
}

export interface KJAlgebraicNetworkRegion {
  readonly schema: 'kjdraw.algebraic-network-region.v1'
  readonly operation: KJRegionOperation
  /** Counts partition network.sources in operand order. */
  readonly operands: readonly { readonly fillRule: KJRegionFillRule; readonly count: number }[]
  readonly network: KJAlgebraicNetwork
  /** Sorted indices into network.faces. Face zero is always outside. */
  readonly filledFaces: readonly number[]
  /** Simple loops of network half-edges, filled on the left. */
  readonly loops: readonly (readonly number[])[]
}

// A closed directed chain is a circulation. Across a dart, left winding
// minus right winding is exactly the signed multiplicity on that dart.
// From the unbounded face, propagate both operands through the dual graph.
// This also links disconnected nested components via their common face.
export function fillNetwork(network: KJAlgebraicNetwork, operation: KJRegionOperation,
    operands: readonly {fillRule: KJRegionFillRule; count: number}[]): KJAlgebraicNetworkRegion {
  const {edges,faces,walks,points}=network
  const left=new Int32Array(edges.length*2).fill(-1)
  const next=new Int32Array(left.length)
  const delta=new Int32Array(left.length)
  const balance=new Int32Array(points.length*2)
  const boundaries=faces.map(({shell,holes})=>shell===null ? holes : [shell,...holes])
  for (const [face,ids] of boundaries.entries()) for (const id of ids) {
    const walk=walks[id]!
    for (let i=0;i<walk.length;i++) {
      const d=walk[i]!
      if (left[d]!==-1) reject('repeated network dart','validation_failed')
      left[d]=face
      next[d]=walk[(i+1)%walk.length]!
    }
  }
  if (left.includes(-1)) reject('missing network dart','validation_failed')
  for (const [i,edge] of edges.entries()) {
    for (const use of edge.uses) {
      const k=use.source<operands[0]!.count ? 0 : 1
      const sign=use.reverse ? -1 : 1
      delta[2*i+k]!+=sign
      balance[2*edge.from+k]!+=sign
      balance[2*edge.to+k]!-=sign
    }
  }
  const gap=balance.findIndex(n=>n!==0)
  if (gap>=0) reject('open directed chain in operand '+(gap&1)+' at vertex '+(gap>>1))
  const winding=new Int32Array(2*faces.length)
  const seen=new Uint8Array(faces.length)
  const queue=[0]
  seen[0]=1
  for (let i=0;i<queue.length;i++) {
    const f=queue[i]!
    for (const id of boundaries[f]!) for (const d of walks[id]!) {
      const other=left[d^1]!
      for (let k=0;k<2;k++) {
        const n=winding[2*f+k]!+((d&1) ? 1 : -1)*delta[(d&~1)+k]!
        if (seen[other] && winding[2*other+k]!==n) reject('inconsistent face winding','validation_failed')
        winding[2*other+k]=n
      }
      if (!seen[other]) { seen[other]=1; queue.push(other) }
    }
  }
  if (queue.length!==faces.length) reject('disconnected face adjacency','validation_failed')
  const inside=(n:number,k:number)=>operands[k]!.fillRule==='nonzero' ? n!==0 : !!(n&1)
  const filled=new Uint8Array(faces.length)
  const filledFaces:number[]=[]
  for (let i=1;i<faces.length;i++) {
    const a=inside(winding[2*i]!,0), b=inside(winding[2*i+1]!,1)
    if (booleanValue(operation,a,b)) { filled[i]=1; filledFaces.push(i) }
  }

  // Skip interior seams by crossing to the twin at the same vertex.
  // Each skipped sector belongs to just one successor search.
  const darts:number[]=[], links=new Int32Array(left.length).fill(-1)
  for (let d=0;d<left.length;d++) if (filled[left[d]!] && !filled[left[d^1]!]) {
    links[d]=darts.length
    darts.push(d)
  }
  const successor=new Int32Array(darts.length)
  let remaining=left.length
  const directed=darts.map((d,i)=>{
    let out=next[d]!
    while (filled[left[out^1]!]) {
      if (--remaining<0) reject('interior seam cycle','validation_failed')
      out=next[out^1]!
    }
    successor[i]=links[out]!
    const {from,to}=edges[d>>1]!
    return (d&1) ? {from:to,to:from} : {from,to}
  })
  const loops=simpleLoops(directed,successor).map(loop=>loop.map(i=>darts[i]!))
  return deepFreeze({schema:'kjdraw.algebraic-network-region.v1',operation,operands,network,filledFaces,loops}) as KJAlgebraicNetworkRegion
}
