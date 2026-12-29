import { slabLedger, slabGridEvents, type SlabCuts } from './network-slab-budget.js'
import { checkSweep, onSweepSource } from './network-sweep.js'
import { checkEmbedding } from './network-embedding.js'
import { between as auditBetween, position, covers as auditCovers, compare as auditCompare, radical as auditRadical, sign as auditSign } from './network-order.js'
import { checkDirectedCover } from './network-directed.js'
import { checkRepresentatives, checkSourceBinding } from './network-source.js'
import { bindAtoms } from './network-atoms.js'
import { recoverContacts } from './contact-recovery.js'
import { checkSourceMotion } from './network-motion.js'
import { branchContact } from './network-contact.js'
import { AngularCuts, contactCapacity, RefineAngle, RetryDyadicOrder, type Trim } from './angular-cuts.js'
import { eventRunner, type KJContourBackendOptions } from './contour-wasm.js'
import { KJValidationError } from '../errors.js'
import { deepFreeze } from '../utils.js'
import type { KJPlanarContour, KJPlanarContourRequest, KJNetworkOptions } from '../planar-contours.js'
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
  /** Explicitly opt in to incidence on occupied arcs. Absent for full support order. */
  readonly angularContacts?: 'occupied'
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
const cmp = (a: Point,b: Point) => {
  // Native batches often share a scale. Only a common positive
  // denominator can be cancelled without changing the order.
  if (a.r===0n && b.r===0n && a.w===b.w && a.w>0n) {
    if (a.x!==b.x) return a.x<b.x ? -1 : 1
    return a.y===b.y ? 0 : a.y<b.y ? -1 : 1
  }
  return compare(X(a),X(b)) || compare(Y(a),Y(b))
}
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

// DiskBounds stores doubled centers and diameters. Align these to the
// finer grid and bound both extremes of squared distance between the
// two rectangles. Strict tests retain exact and near tangencies.
function mayReachBox(box:Box,d:DiskBounds) {
  const scale=trimUnit/2n
  const x0=d.x0*scale-box.right, x1=d.x1*scale-box.left
  const y0=d.y0*scale-box.high, y1=d.y1*scale-box.low
  const dx=max(0n,max(x0,-x1)),dy=max(0n,max(y0,-y1))
  const large=d.large*scale
  if (dx*dx+dy*dy>large*large) return false
  const ux=max(x1,-x0),uy=max(y1,-y0),small=d.small*scale
  return ux*ux+uy*uy>=small*small
}

// Large circles can dominate both the projected radius and
// the direction estimate. The strict diameter cutoff keeps every
// trim of a support on the same side of the split.
function translationCluster(arcs:Source[],sorted?:Source[]) {
  if (arcs.length<=16) return arcs
  let large=0n,small=abs(arcs[0]!.dx)
  for (const e of arcs) {
    if (!e.trim) return arcs
    const d=abs(e.dx)
    large=max(large,d); small=min(small,d)
  }
  if (2n*small>=large) return arcs
  // A nested family can itself span more than a factor of two.
  // Prefer the largest adjacent ratio above two to cutting through
  // that family at half the largest diameter. Both choices are only
  // proposals: the index must still certify the entire suffix.
  const order=sorted??arcs.slice().sort((a,b)=>sign(abs(a.dx)-abs(b.dx)))
  let cutoff=large,num=2n,den=1n
  for (let i=16;i<order.length;i++) {
    const prev=abs(order[i-1]!.dx),next=abs(order[i]!.dx)
    if (next*den>prev*num) {
      num=next; den=prev
      cutoff=2n*next
    }
  }
  const core=arcs.filter(e=>2n*abs(e.dx)<cutoff)
  return core.length>=16 ? core : arcs
}

// Independent x/y bounds are loose near the normal diameter of an
// oblique translation. Bound all centers along the perpendicular
// (u,v), including outliers. The axis only affects pruning efficiency.
function supportStrip(arcs:Source[]) {
  if (arcs.length<16) return
  const sources=translationCluster(arcs)
  const {x,y}=offsetAxis(sources)
  if (!x || !y) return
  const u=abs(y),v=y>0n ? -x : x
  const column=(e:Source)=>(u*(e.a.x+e.b.x)+2n*v*e.a.y)*(trimUnit/2n)
  let lo=column(sources[0]!),hi=lo,diameter=0n
  for (const e of sources) {
    diameter=max(diameter,abs(e.dx))
    const q=column(e)
    lo=min(lo,q); hi=max(hi,q)
  }
  const rr=(diameter*(trimUnit/2n))**2n*(x*x+y*y)
  function band(box:Box) {
    const q=trimProjection(box,u,v),gap=max(lo-q.hi,q.lo-hi)
    if (gap<=0n) return
    // Both axes have squared length x²+y². Subtract a lower bound
    // on lateral distance squared from the largest scaled radius
    // squared. Round outwards before testing doubled integer centers.
    const d=floorRoot(max(0n,rr-gap*gap))+1n,p=trimProjection(box,x,y)
    return {lo:-floorQuotient(-2n*(p.lo-d),trimUnit),hi:floorQuotient(2n*(p.hi+d),trimUnit)}
  }
  return {x,y,band,diameter}
}

// Enclose the power of all opposing disks along one tip's entire
// motion, in doubled source coordinates. Translating to a nearby
// cardinal point preserves correlations lost by a Cartesian box.
const powerUnit=1n<<320n
type SupportFrame={x:bigint;y:bigint;edge:bigint;base:bigint;dx:Offsets;dy:Offsets}
type PowerBounds={left:Offsets;right:Offsets;low:Offsets;high:Offsets}

function supportFrame(a:Source,l:Value,u:Value):SupportFrame|undefined {
  if (l.b || u.b || l.w<=0n || u.w<=0n) return
  const x=a.a.x+a.b.x,y=2n*a.a.y,d=abs(a.dx)
  const left=2n*l.a-x*l.w,right=2n*u.a-x*u.w
  if (left<0n && right>0n) return
  const east=left>=0n,edge=east ? x+d : x-d
  // Round differences outwards. The grid only affects pruning.
  const lo=floorQuotient((2n*l.a-edge*l.w)*powerUnit,l.w)
  const hi=-floorQuotient((edge*u.w-2n*u.a)*powerUnit,u.w)
  const z0=east ? -hi : lo,z1=east ? -lo : hi,r=d*powerUnit
  if (z0<0n || z1>r || z0>z1) return
  // z(2r-z) increases on [0,r]. Retain equality at both axes.
  const lower=floorRoot(z0*(2n*r-z0)),upper=floorRoot(z1*(2n*r-z1))+1n
  const south=sign(a.m)===sign(a.dx)
  const dy=south ? {lo:-upper,hi:-lower} : {lo:lower,hi:upper}
  // For a motion near a vertical extremum, change only the origin of
  // these displacements. Either anchor gives a valid enclosure.
  if (4n*z0>=r) {
    const shift=(edge-x)*powerUnit,vertical=south ? -d : d
    return {x,y,edge:x,base:y+vertical,dx:{lo:lo+shift,hi:hi+shift},
      dy:{lo:dy.lo-vertical*powerUnit,hi:dy.hi-vertical*powerUnit}}
  }
  return {x,y,edge,base:y,dx:{lo,hi},dy}
}

// Retain extrema of center +/- diameter separately from centers and
// diameters. A tangent family can have a single shared extremum.
function powerBounds(node:Tree,cache:Map<Tree,PowerBounds>):PowerBounds {
  const known=cache.get(node)
  if (known) return known
  let bounds:PowerBounds
  if ('leaf' in node) {
    const {x0:x,y0:y,large:r}=node.disks!
    const fixed=(v:bigint)=>({lo:v,hi:v})
    bounds={left:fixed(x-r),right:fixed(x+r),low:fixed(y-r),high:fixed(y+r)}
  } else {
    const a=powerBounds(node.children[0],cache),b=powerBounds(node.children[1],cache)
    const hull=(s:Offsets,t:Offsets)=>({lo:min(s.lo,t.lo),hi:max(s.hi,t.hi)})
    bounds={left:hull(a.left,b.left),right:hull(a.right,b.right),low:hull(a.low,b.low),high:hull(a.high,b.high)}
  }
  cache.set(node,bounds)
  return bounds
}

function powerProduct(a:bigint,b:bigint,c:bigint,d:bigint):Offsets {
  const ac=a*c,ad=a*d,bc=b*c,bd=b*d
  return {lo:min(min(ac,ad),min(bc,bd)),hi:max(max(ac,ad),max(bc,bd))}
}
function powerSquare(a:bigint,b:bigint):Offsets {
  const l=a*a,h=b*b
  return {lo:a<=0n && b>=0n ? 0n : min(l,h),hi:max(l,h)}
}
function mayMeetPower(q:SupportFrame,d:DiskBounds,e:PowerBounds) {
  // Intersect two enclosures of F_B(E), factoring along each axis.
  const {edge:x,base:y,dx,dy}=q
  const h=powerProduct(x-e.left.hi,x-e.left.lo,x-e.right.hi,x-e.right.lo)
  const v=powerProduct(y-e.low.hi,y-e.low.lo,y-e.high.hi,y-e.high.lo)
  const sx=powerSquare(x-d.x1,x-d.x0),sy=powerSquare(y-d.y1,y-d.y0)
  const lo=max(h.lo+sy.lo,v.lo+sx.lo),hi=min(h.hi+sy.hi,v.hi+sx.hi)
  // On A, F_B(E+P) = F_B(E) + 2(A-B) dot P.
  const tx=powerProduct(q.x-d.x1,q.x-d.x0,dx.lo,dx.hi)
  const ty=powerProduct(q.y-d.y1,q.y-d.y0,dy.lo,dy.hi)
  return lo*powerUnit+2n*(tx.lo+ty.lo)<=0n && hi*powerUnit+2n*(tx.hi+ty.hi)>=0n
}

// In doubled coordinates the opposing circle's power at a fixed
// point is affine in (center.x, center.y, center² - diameter²).
// Keep both extrema only when the WHOLE lifted subtree is a segment.
type LiftedDisk={x:bigint;y:bigint;k:bigint}
type PowerSegment=readonly [LiftedDisk,LiftedDisk]
function mergePowerSegments(a:PowerSegment,b:PowerSegment):PowerSegment|undefined {
  const before=(p:LiftedDisk,q:LiftedDisk)=>p.x<q.x || (p.x===q.x && (p.y<q.y || (p.y===q.y && p.k<q.k)))
  const lo=before(a[0],b[0]) ? a[0] : b[0],hi=before(a[1],b[1]) ? b[1] : a[1]
  const x=hi.x-lo.x,y=hi.y-lo.y,k=hi.k-lo.k
  for (const p of [a[0],a[1],b[0],b[1]]) {
    if (p===lo || p===hi) continue
    const u=p.x-lo.x,v=p.y-lo.y,w=p.k-lo.k
    if (x*v!==y*u || x*w!==k*u || y*w!==k*v) return
  }
  return [lo,hi]
}
function powerSegment(node:Tree,cache:Map<Tree,PowerSegment|null>):PowerSegment|null {
  const known=cache.get(node)
  if (known!==undefined) return known
  let result:PowerSegment|null=null
  if ('leaf' in node) {
    const {x0:x,y0:y,large:r}=node.disks!
    const p={x,y,k:x*x+y*y-r*r}
    result=[p,p]
  } else {
    const a=powerSegment(node.children[0],cache)
    const b=a && powerSegment(node.children[1],cache)
    if (a && b) result=mergePowerSegments(a,b)??null
  }
  cache.set(node,result)
  return result
}
function powerSign(q:SupportFrame,b:LiftedDisk) {
  const {edge:x,base:y,dx,dy}=q
  const base=(x*x+y*y+b.k-2n*(x*b.x+y*b.y))*powerUnit
  const tx=2n*(q.x-b.x),ty=2n*(q.y-b.y)
  const l=tx*dx.lo,r=tx*dx.hi,d=ty*dy.lo,u=ty*dy.hi
  if (base+min(l,r)+min(d,u)>0n) return 1
  if (base+max(l,r)+max(d,u)<0n) return -1
  return 0
}
function mayMeetSegment(q:SupportFrame,s:PowerSegment|null) {
  if (!s) return true
  const first=powerSign(q,s[0])
  return first===0 || first!==powerSign(q,s[1])
}

// Two moving owners can each clear a common event. Queueing both
// directions together is fast but can overconstrain the next graph.
class CoupledRefinement extends RefineAngle {
  readonly alternate:RefineAngle
  constructor(primary:RefineAngle,alternate:RefineAngle) {
    super(primary.group,primary.bits,primary.phase,primary.obstacle)
    this.alternate=alternate
  }
}
type ContactPlan={
  grid?:boolean
  adjacent?:boolean
  narrowDyadic?:boolean
  ranked?:boolean
  batch:boolean;repair:boolean;choices:boolean[];depth:number;coupled:boolean
  participants:Set<number>;released:Map<number,number>
}

function exhaustedContact(error:unknown) {
  return error instanceof KJValidationError &&
    (error.details as {code?:string}|null)?.code==='precision_exhausted'
}

// The first ambiguous root can change which branch consumes a finite
// budget. Preserve the spatial tree's original order for decisions.
// Build its inverse paths only when a fast scan finds an actual conflict.
function supportReplayIndex(sources:Source[]) {
  const root=tree(sources)
  const parents=new Map<Tree,Tree>(),leaves=new Map<AngularCuts,Tree[]>()
  function index(node:Tree) {
    if ('leaf' in node) {
      const owner=node.leaf.trim!.owner
      const list=leaves.get(owner)
      if (list) list.push(node)
      else leaves.set(owner,[node])
      return
    }
    for (const child of node.children) {
      parents.set(child,node)
      index(child)
    }
  }
  index(root)
  function paths(owners:Set<AngularCuts>) {
    const allowed=new Set<Tree>()
    for (const owner of owners) {
      const list=leaves.get(owner)
      if (!list) reject('missing contact owner','validation_failed')
      for (const leaf of list) {
        let node:Tree|undefined=leaf
        while (node && !allowed.has(node)) {
          allowed.add(node)
          node=parents.get(node)
        }
      }
    }
    return allowed
  }
  return {root,paths}
}

// Each trim representative is a horizontal diameter of its integer
// support circle. A strict gap in either projection separates even the
// full circles, independently of their occupied arcs or tip precision.
function clearedClusters(sources:Source[],test:(s:Source,p:Point)=>void):Set<Source> {
  const cleared=new Set<Source>()
  if (sources.length<33) return cleared
  function split(group:Source[],vertical:boolean) {
    const items=group.map(s=>{
      const r=abs(s.dx)/2n,m=vertical ? s.a.y : (s.a.x+s.b.x)/2n
      return {s,lo:m-r,hi:m+r}
    })
    items.sort((a,b)=>sign(a.lo-b.lo))
    for (let i=0;i<items.length;) {
      const start=i
      let top=items[i++]!.hi
      while (i<items.length && items[i]!.lo<=top) top=max(top,items[i++]!.hi)
      if (i-start<32) continue
      const chunk=items.slice(start,i).map(v=>v.s)
      if (!vertical) {
        split(chunk,true)
        continue
      }
      if (chunk.length===sources.length) continue
      const family=circlePencil(chunk,true)
      if (!family || family.members.size!==chunk.length) continue
      // All distinct supports share the same roots. Same-circle copies
      // have no isolated roots. Probe even unoccupied contacts so that
      // any uncertainty simply falls back to the original traversal.
      for (const q of chunk) {
        try {
          for (const {p} of family.contacts) if (covers(q,p)) test(q,p)
          cleared.add(q)
        } catch (error) {
          if (!(error instanceof RefineAngle)) throw error
        }
      }
    }
  }
  split(sources,false)
  return cleared
}

// On each half, the true and represented coordinates are in the
// same strict order. When a binary-search comparison succeeds, every
// skipped tip is strictly on that same side in both orders. This also
// holds for overlapping motion intervals of jointly ranked axis tips.
function checkTrimSupports(edges:Source[],retry?:TipRequests,representatives=edges,
    pending?:{defer:(a:RefineAngle,b:RefineAngle)=>void;changed:Set<number>},plan=retry?.plan) {
  type Range={lo:Value;hi:Value}
  type Half={source:Source;tips:Point[];ranges:(Range & {a:Point;b:Point})[];required?:Range[]}
  const halves=new Map<number,Half>()
  const occupied=edges.some(e=>e.trim?.owner.occupied)
  for (const s of edges) {
    const trim=s.trim
    if (!trim) continue
    const id=2*trim.owner.group+Number(sign(s.m)===sign(s.dx))
    let h=halves.get(id)
    if (!h) {
      h={source:s,tips:[],ranges:[]}
      halves.set(id,h)
    }
    if (occupied) {
      // Each trim contributes its own closed range. Diameter index 1
      // runs right to left. Equal phases and reversed copies are legal.
      const a=trim.index?trim.end:trim.start,b=trim.index?trim.start:trim.end
      h.ranges.push({a,b,lo:trim.owner.motionBounds(a)?.low??X(a),hi:trim.owner.motionBounds(b)?.high??X(b)})
    }
    if (trim.owner.proxyBits(trim.start)) h.tips.push(trim.start)
    if (trim.owner.proxyBits(trim.end)) h.tips.push(trim.end)
  }
  const rows=[...halves.values()]
  if (rows.length<2 && !retry && !occupied) return
  // Exact tips have no enclosure to refine. If even one proxy exists,
  // all the other supports still participate in its order certificate.
  if (!rows.some(h=>h.tips.length)) return
  // Canonical visits in the decision tree. The two preliminary passes
  // keep their cheap insertion order. Only temporary query arrays move.
  const decision=plan && !plan.batch && !plan.repair
  if (decision) rows.sort(({source:a},{source:b})=>
    sign(a.a.x+a.b.x-b.a.x-b.b.x) || sign(a.a.y-b.a.y) ||
    sign(abs(a.dx)-abs(b.dx)) ||
    // The trim index changes with traversal direction. Match the geometric
    // half used by the grouping key above, even for reversed copies.
    Number(sign(a.m)===sign(a.dx))-Number(sign(b.m)===sign(b.dx)))
  const lookup=new Map<Source,Half>()
  for (const h of rows) {
    if (h.tips.length>1) h.tips=[...new Set(h.tips)].sort(cmp)
    // Among all ranges that begin at or before x, a single comparison
    // with the largest right endpoint suffices, even for nested ranges.
    if (h.ranges.length>1) {
      h.ranges.sort((a,b)=>compare(a.lo,b.lo))
      for (let i=1;i<h.ranges.length;i++) {
        const prev=h.ranges[i-1]!,current=h.ranges[i]!
        if (compare(prev.hi,current.hi)>0) current.hi=prev.hi
      }
    }
    lookup.set(h.source,h)
  }
  function probe(h:Half,p:Point) {
    const owner=h.source.trim!.owner
    let lo=0,hi=h.tips.length
    while (lo<hi) {
      const k=(lo+hi)>>>1
      if (owner.order(h.tips[k]!,p)<0) lo=k+1
      else hi=k
    }
  }
  // Only queried for ambiguous contacts. Merge the original label spans
  // in certified order before shrinking them. A shared moving endpoint
  // cannot open a gap between two adjacent uses. Conversely, overlapping
  // motion bounds alone never justify merging distinct endpoints.
  function permanentRanges(h:Half) {
    const owner=h.source.trim!.owner
    const sorted=h.ranges.slice().sort((i,j)=>compare(X(i.a),X(j.a)))
    const ranges:Range[]=[]
    function edge(tip:Point,left:boolean) {
      const bounds=owner.motionBounds(tip)
      if (!bounds) return X(tip)
      const window=bounds.axisWindow
      if (left) return window && compare(window.high,bounds.high)<0 ? window.high : bounds.high
      return window && compare(window.low,bounds.low)>0 ? window.low : bounds.low
    }
    for (let i=0;i<sorted.length;) {
      const a=sorted[i]!.a
      let b=sorted[i++]!.b
      while (i<sorted.length && compare(X(sorted[i]!.a),X(b))<=0) {
        const end=sorted[i++]!.b
        if (compare(X(end),X(b))>0) b=end
      }
      const lo=edge(a,true),hi=edge(b,false)
      if (compare(lo,hi)<=0) ranges.push({lo,hi})
    }
    return ranges
  }
  // Both callers have already established the incident half. Nonempty
  // contracted components lie inside disjoint original components.
  function permanent(h:Half,p:Point) {
    return containsX(h.required??=permanentRanges(h),X(p))
  }
  function check(h:Half,p:Point,opponent?:AngularCuts) {
    try {
      probe(h,p)
    } catch (error) {
      if (!(error instanceof RefineAngle)) throw error
      let request=error
      if (occupied && opponent) {
        for (const id of [2*opponent.group,2*opponent.group+1]) {
          const other=halves.get(id)
          if (!other || !possible(other,p)) continue
          try { probe(other,p) } catch (alternate) {
            if (!(alternate instanceof RefineAngle)) throw alternate
            // A permanently covered root forces the opposite owner to
            // clear it. If both are forced the primary goes first. The
            // next pass still checks every root, including this one.
            if (permanent(other,p)) break
            if (permanent(h,p)) { request=alternate; break }
            // A third owner can force both even if the first pair has
            // no certificate. Keep the primary request in that case.
            if (foreign(h,p)) break
            if (!retry) throw new CoupledRefinement(error,alternate)
            if (retry.plan) {
              const plan=retry.plan
              plan.coupled=true
              if (plan.repair) {
                plan.participants.add(error.group)
                const first=plan.released.get(error.group),second=plan.released.get(alternate.group)
                if (first!==undefined) {
                  // A different primary can already have advanced this
                  // reconstruction. Leave coupled releases for a fresh
                  // scan when there is no pending matching to collect.
                  if (second!==undefined) pending?.defer(error,alternate)
                  return
                }
              } else if (!plan.batch) return
            }
            break
          }
        }
      }
      if (!retry) throw request
      if (requestPrecision(retry,request,true)) pending?.changed.add(request.group)
    }
  }
  function possible(h:Half,p:Point) {
    return covers(h.source,p) && containsX(h.ranges,X(p))
  }
  function containsX(ranges:Range[],x:Value) {
    let first=0,last=ranges.length
    while (first<last) {
      const mid=(first+last)>>>1
      if (compare(ranges[mid]!.lo,x)<=0) first=mid+1
      else last=mid
    }
    return first>0 && compare(x,ranges[first-1]!.hi)<=0
  }
  // The tree deduplicates visits by owner. Check both closed halves
  // even when only one representative led us to this support.
  function reaches(owner:AngularCuts,p:Point) {
    const a=halves.get(2*owner.group),b=halves.get(2*owner.group+1)
    return a && possible(a,p) || b && possible(b,p)
  }
  // Occupied mode certifies all fixed events before clipping proxies.
  // An ordinary copy can be hidden by an angular representative.
  // The strict path collects these conflicts here only on a retry.
  if (retry || occupied) {
    const ordinary=(occupied?edges:representatives).filter(e=>!e.trim)
    if (ordinary.length) {
      // Before the first clip, ordinary boxes are still in source units.
      // Rebuild even unelected copies on the same grid as tipBox.
      if (occupied) boundTrims(ordinary)
      if (decision) ordinary.sort((a,b)=>sign(a.a.x-b.a.x) || sign(a.a.y-b.a.y) ||
        sign(a.b.x-b.b.x) || sign(a.b.y-b.b.y) || sign(a.m*b.n-b.m*a.n))
      const index=tree(ordinary)
      for (const h of rows) {
        const a=h.source,r=abs(a.dx)/2n
        // Each candidate supplies all its roots, and check searches
        // every uncertain tip on this half. Query the pair only once.
        const complete=new Set<Tree>()
        for (const tip of h.tips) {
          const box=tipBox(tip,r,a.trim!.owner)
          function scan(node:Tree) {
            if (node.right<box.left || node.left>box.right || node.high<box.low || node.low>box.high) return
            if (complete.has(node)) return
            if ('leaf' in node) {
              const b=node.leaf
              complete.add(node)
              for (const p of intersections(a,b)??[at(b.a),at(b.b)])
                if (covers(a,p) && covers(b,p)) check(h,p)
            } else {
              for (const child of node.children) scan(child)
              if (node.children.every(child=>complete.has(child))) complete.add(node)
            }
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
  // A pencil can share at most two roots. Include nonmembers as well:
  // covers() alone only checks the chord side, not circle incidence.
  // Two distinct witnesses suffice to exclude any one querying owner.
  const shared=new Map<Point,Set<AngularCuts>>()
  function findWitness(p:Point) {
    const owners=new Set<AngularCuts>()
    for (const h of rows) {
      const e=h.source,owner=e.trim!.owner
      if (owners.has(owner)) continue
      const x=2n*p.x-(e.a.x+e.b.x)*p.w,y=2n*(p.y-e.a.y*p.w)
      const r=e.dx*p.w
      if (radical(x*x+y*y+4n*(p.u*p.u+p.v*p.v)*p.r-r*r,4n*(x*p.u+y*p.v),p.r)) continue
      if (covers(e,p) && permanent(h,p)) owners.add(owner)
      if (owners.size===2) break
    }
    return owners
  }
  // Outside a common root, replay the same filtered support search
  // once per ambiguous half. Keep only this half's permanent foreign
  // events. A root at the other ordinate of a circle is not a match.
  let lastHalf:Half|undefined
  const blockers:Point[]=[]
  function foreign(h:Half,p:Point) {
    if (rows.length<3) return false
    if (pencil) {
      for (const contact of pencil.contacts) if (!cmp(contact.p,p)) {
        let owners=shared.get(contact.p)
        if (!owners) shared.set(contact.p,owners=findWitness(contact.p))
        return owners.size>Number(owners.has(h.source.trim!.owner))
      }
    }
    if (lastHalf!==h) {
      blockers.length=0
      scanHalf(h,blockers)
      blockers.sort(cmp)
      lastHalf=h
    }
    let lo=0,hi=blockers.length
    while (lo<hi) {
      const mid=(lo+hi)>>>1
      if (cmp(blockers[mid]!,p)<0) lo=mid+1
      else hi=mid
    }
    return lo<blockers.length && !cmp(blockers[lo]!,p)
  }
  if (pencil) for (const {p,incident} of pencil.contacts) {
    const owners=occupied ? new Set(incident.filter(e=>possible(lookup.get(e)!,p)).map(e=>e.trim!.owner)) : undefined
    for (const e of incident) {
      if (owners && owners.size<=Number(owners.has(e.trim!.owner))) continue
      let opponent:AngularCuts|undefined
      if (owners) for (const candidate of owners) {
        if (candidate!==e.trim!.owner) { opponent=candidate; break }
      }
      check(lookup.get(e)!,p,opponent)
    }
  }
  if (pencil && !pencil.other) return
  // For tied x centers and diameters the stable tree sort will keep
  // this secondary center order even on shuffled vertical stacks.
  const spatial=sources.slice().sort((a,b)=>sign(a.a.y-b.a.y))
  const index=radialSupportIndex(spatial)
  let fullReplay:ReturnType<typeof supportReplayIndex>|undefined
  let otherReplay:ReturnType<typeof supportReplayIndex>|undefined
  const strip=supportStrip(sources)
  let west=sources[0]!.a.x,east=west
  for (const s of sources) {
    west=min(west,min(s.a.x,s.b.x))
    east=max(east,max(s.a.x,s.b.x))
  }
  // On [A,B], (y-cy)^2=(B-x)(x-A). Bound one factor by
  // the diameter and the other by the unrounded motion interval.
  // Keep equality and all non-rational enclosures.
  function nearEnd(box:Box,d:DiskBounds,l:Value,u:Value) {
    if (l.b || u.b || l.w<=0n || u.w<=0n) return true
    const unit=trimUnit/2n
    const dy=max(0n,max(d.y0*unit-box.high,box.low-d.y1*unit))
    if (!dy) return true
    const left=max(2n*west,d.x0-d.large),right=min(2n*east,d.x1+d.large)
    const height=2n*dy*dy, scale=d.large*trimUnit*trimUnit
    return height*l.w<=scale*(right*l.w-2n*l.a) && height*u.w<=scale*(2n*u.a-left*u.w)
  }
  const powers=new Map<Tree,PowerBounds>()
  const segments=new Map<Tree,PowerSegment|null>()
  type SupportPass={conflicts:Set<AngularCuts>;allowed?:never}|{allowed:Set<Tree>;targets:number;conflicts?:never}
  function visit(node:Tree,h:Half,box:Box,visited:Set<AngularCuts>,band:Offsets|undefined,l:Value,u:Value,complete:Set<Tree>,collect?:Point[],frame?:SupportFrame,pass?:SupportPass) {
    const a=h.source
    if (node.family===a.trim!.owner) return
    // The strip covers every center up to this diameter. A node
    // containing even one larger support needs the ordinary test.
    if (strip && band && node.disks!.large<=strip.diameter) {
      const {x,y}=strip,{x0,x1,y0,y1}=node.disks!
      if (x*x0+min(y*y0,y*y1)>band.hi || x*x1+max(y*y0,y*y1)<band.lo) return
    }
    if (!mayReachBox(box,node.disks!)) return
    if (pass?.allowed && !pass.allowed.has(node)) return
    if (complete.has(node) || !nearEnd(box,node.disks!,l,u)) return
    if (frame && !mayMeetPower(frame,node.disks!,powerBounds(node,powers))) return
    if (!pass?.allowed) {
      if (frame && 'children' in node && !mayMeetSegment(frame,powerSegment(node,segments))) return
    }
    if ('leaf' in node) {
      complete.add(node)
      const b=node.leaf,owner=b.trim!.owner
      if (visited.has(owner)) return
      visited.add(owner)
      for (const p of intersections(a,b)??[]) if (covers(a,p) && (!occupied || reaches(owner,p))) {
        if (pass?.conflicts) {
          // Probe is read-only. An owner is enough to recover the
          // first encounter, even when this leaf was its other half.
          try { probe(h,p) } catch (error) {
            if (!(error instanceof RefineAngle)) throw error
            pass.conflicts.add(owner)
            break
          }
        } else if (!collect) check(h,p,owner)
        else for (const id of [2*owner.group,2*owner.group+1]) {
          const other=halves.get(id)
          if (other && covers(other.source,p) && permanent(other,p)) {
            collect.push(p)
            break
          }
        }
      }
    } else {
      for (const child of node.children) visit(child,h,box,visited,band,l,u,complete,collect,frame,pass)
      // An inactive sibling stays inactive for this whole replay.
      if (node.children.every(child=>complete.has(child) || (pass?.allowed && !pass.allowed.has(child)))) complete.add(node)
    }
  }
  // Directed queries. Even a half with no proxies must remain in the
  // index as a potential support for another half's uncertain tips.
  function scanHalf(h:Half,collect?:Point[]) {
    const a=h.source,search=pencil?.members.has(a) ? pencil.other : index
    if (!search || !h.tips.length) return
    const owner=a.trim!.owner,r=abs(a.dx)/2n
    // A box spanning distant trims includes the empty space between
    // them. Query individual tips, then test both roots once per circle.
    function scan(root:Tree,pass?:SupportPass) {
      const visited=new Set<AngularCuts>(),complete=new Set<Tree>()
      for (const tip of h.tips) {
        const box=tipBox(tip,r,owner)
        const bounds=owner.motionBounds(tip)!
        const frame=rows.length>=8 ? supportFrame(a,bounds.low,bounds.high) : undefined
        visit(root,h,box,visited,strip?.band(box),bounds.low,bounds.high,complete,collect,frame,pass)
        if (pass?.allowed && visited.size===pass.targets) break
      }
      return visited
    }
    // A foreign query only needs existence. Small trees use neither
    // radial ordering nor segment exclusion, so already have spatial order.
    if (collect || rows.length<8) { scan(search); return }
    const conflicts=new Set<AngularCuts>()
    scan(search,{conflicts})
    if (!conflicts.size) return
    const replay=search===index
      ? (fullReplay??=supportReplayIndex(spatial))
      : (otherReplay??=supportReplayIndex(sources.filter(s=>!pencil!.members.has(s))))
    // A loose test on an earlier tip can lead to the second root
    // before its own tip is visited. Replay every tip, both halves
    // of each owner and both roots, with fresh traversal state.
    const seen=scan(replay.root,{allowed:replay.paths(conflicts),targets:conflicts.size})
    for (const candidate of conflicts) if (!seen.has(candidate))
      reject('lost contact owner during replay','validation_failed')
  }
  // A foreign witness scan still needs the actual roots, including
  // those separated from every uncertain tip. Only omit direct probes.
  const cleared=clearedClusters(sources,(s,p)=>probe(lookup.get(s)!,p))
  for (const h of rows) if (!cleared.has(h.source)) scanHalf(h)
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
    // A horizontal diameter is a closed boundary of the entire
    // directed half, including the full swept trace of both tips.
    if (sign(e.m)===sign(e.dx)) high=min(high,e.a.y*trimUnit)
    else low=max(low,e.a.y*trimUnit)
    e.box={left,right,low,high}
  }
}

// Order only the angular support search. Coplanar lifted centers
// share an equal-power point C. On each line through C the lifted
// disks form a segment. A spatial median can interleave these lines.
// This permutation is never itself a reason to discard a candidate.
function radialSupportIndex(sources:Source[]) {
  if (sources.length<32) return tree(sources)
  const disks=sources.map(source=>{
    const x=source.a.x+source.b.x,y=2n*source.a.y,r=source.dx
    return {source,x,y,k:x*x+y*y-r*r}
  })
  const a=disks[0]!,b=disks.find(p=>p.x!==a.x || p.y!==a.y)
  if (!b) return tree(sources)
  const u=b.x-a.x,v=b.y-a.y,h=b.k-a.k
  const c=disks.find(p=>u*(p.y-a.y)!==v*(p.x-a.x))
  if (!c) return tree(sources)
  // C = (X/W, Y/W), in doubled coordinates. No rounding.
  const w=c.x-a.x,z=c.y-a.y,j=c.k-a.k
  const W=2n*(u*z-v*w),X=h*z-v*j,Y=u*j-h*w
  const level=a.k*W-2n*(a.x*X+a.y*Y)
  if (disks.some(p=>p.k*W-2n*(p.x*X+p.y*Y)!==level)) return tree(sources)
  const rays=disks.map(({source,x,y})=>{
    const dx=x*W-X,dy=y*W-Y
    // Fold antipodal directions into the same open half plane,
    // including just the right-hand endpoint of the horizontal axis.
    const flip=dy<0n || (!dy && dx<0n)
    return {source,x:flip ? -dx : dx,y:flip ? -dy : dy,flip}
  })
  rays.sort((p,q)=>{
    // The zero vector has no angle and precedes every direction.
    const a=!p.x && !p.y,b=!q.x && !q.y
    if (a || b) return Number(b)-Number(a)
    return sign(p.y*q.x-p.x*q.y) || Number(p.flip)-Number(q.flip) ||
      sign(p.y-q.y) || sign(p.x-q.x)
  })
  return tree(rays.map(p=>p.source),true)
}

function tree(ring: Source[],ordered=false): Tree {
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
  const sorted = ordered ? ring : ring.slice().sort((a,b)=>sign(center(a)-center(b)) ||
    (disksOnly ? sign(abs(a.dx)-abs(b.dx)) : 0))
  const mid = sorted.length>>1
  const a=tree(sorted.slice(0,mid),ordered),b=tree(sorted.slice(mid),ordered)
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
    if (h==='0') return [0n,v[1]]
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
// Output only. Keep input, planner work and default contact search limits
// independent of the requested capacity. At most 2^21 vertices or darts,
// so the unordered vertex pair key in finishNetwork stays below 2^42.
const networkSubdivisionCeiling=1048576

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
    ends: (e: Source)=>Point[],active: (e: Source,p: Point)=>boolean,spanLimit=arrangementSpanLimit) {
  // Reverse-ordered junctions on one source must not shift the entire
  // suffix per cut. Keep the ordered point lists in bounded blocks.
  // At most one initial tail can have fewer than half a block.
  const size=512
  const planned=new Map<Source,Point[][]>()
  for (const e of edges) {
    const sorted=e.cuts.slice().sort(cmp)
    if (sorted.length<=size) planned.set(e,[sorted])
    else {
      const blocks:Point[][]=[]
      for (let i=0;i<sorted.length;i+=size) blocks.push(sorted.slice(i,i+size))
      planned.set(e,blocks)
    }
  }
  function reserve(e: Source,p: Point) {
    const blocks=planned.get(e)!
    // First block ending at or beyond p, or the last for an append.
    let lo=0,hi=blocks.length-1
    while (lo<hi) {
      const i=(lo+hi)>>>1
      if (cmp(blocks[i]!.at(-1)!,p)<0) lo=i+1
      else hi=i
    }
    const points=blocks[lo]!
    let l=0,r=points.length
    while (l<r) {
      const i=(l+r)>>>1
      const order=cmp(points[i]!,p)
      if (!order) return false
      if (order<0) l=i+1
      else r=i
    }
    if (++spans>spanLimit) reject('subdivision budget','unsupported_geometry')
    points.splice(l,0,p)
    if (points.length>size) blocks.splice(lo+1,0,points.splice(size/2))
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
    for (const [e,blocks] of planned) {
      const actual=e.cuts.length===2 ? e.cuts.slice().sort(cmp) : e.cuts
      let i=0
      for (const block of blocks) for (const p of block) {
        if (i>=actual.length || cmp(actual[i++]!,p)) return planned
      }
      if (i!==actual.length) return planned
    }
  }
  return {needsCut,verify}
}

// A large pencil of lines has quadratic box overlap but only one
// junction. Sampling only proposes a hub. Membership and every cut
// are certified separately. In an open network, retain overlaps on
// each support locally instead of sending every extra segment back
// through all other directions in the tree.
function lineJunction(edges: Source[],open:boolean) {
  const minimum=open ? bundleSize : 512
  if (edges.length<minimum) return
  const lines=edges.filter(e=>!e.circle)
  if (lines.length<minimum) return
  const hub=concurrentLines(lines,false,open)
  if (!hub) return
  const {members,cuts,required,siblings}=hub
  const other=edges.filter(e=>!members.has(e))
  return {members,cuts,required,siblings,other:other.length ? tree(other) : undefined}
}

function lineThrough(e:Source,p:Point) {
  const x=p.x-e.a.x*p.w,y=p.y-e.a.y*p.w
  return e.dx*y===e.dy*x
}

function directionDivisor(dx:bigint,dy:bigint) {
  let u=abs(dx),v=abs(dy)
  while (v) [u,v]=[v,u%v]
  return (dx || dy)<0n ? -u : u
}

function directionKey(e:Source) {
  const d=directionDivisor(e.dx,e.dy)
  return (e.dx/d)+','+(e.dy/d)
}

function concurrentLines(lines:Source[],mixed=false,retainOverlaps=mixed) {
  const on=(e:Source,p:Point)=>lineThrough(e,p) && covers(e,p)
  let extended=false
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
    // Both samples can consist entirely of collinear pairs, even
    // in a complete pencil. Try one transverse pair in that case.
    if (retainOverlaps && !votes) {
      const a=lines[0]!,b=lines.find(e=>e.dx*a.dy!==e.dy*a.dx)
      if (b) yield intersections(a,b)![0]!
    }
    if (!mixed) return
    extended=true
    // Interleaved pencils can put a different junction on every
    // consecutive segment. Count exact repeated intersections in a
    // bounded sample. Full membership is still checked below.
    const probes=Array.from({length:32},(_,i)=>lines[Math.floor(i*lines.length/32)]!)
    const hits:Point[]=[]
    for (const [i,a] of probes.entries()) for (let j=0;j<i;j++) {
      const b=probes[j]!,p=intersections(a,b)?.[0]
      if (p && covers(a,p) && covers(b,p)) hits.push(p)
    }
    hits.sort(cmp)
    let best=1,point:Point|undefined
    for (let i=0;i<hits.length;) {
      let j=i+1
      while (j<hits.length && !cmp(hits[i]!,hits[j]!)) j++
      if (j-i>best) { best=j-i; point=hits[i] }
      i=j
    }
    if (point) yield point
  }
  for (const p of proposals()) {
    const members=new Set<Source>(), directions=new Map<string,Source>()
    const siblings=new Map<Source,Source[]>(), extras:Source[]=[]
    const cuts: Source[]=[]
    for (const e of lines) {
      if (!on(e,p)) continue
      const key=directionKey(e)
      const first=directions.get(key)
      if (first) {
        if (retainOverlaps) {
          const row=siblings.get(first)??[first]
          row.push(e)
          siblings.set(first,row)
          siblings.set(e,row)
          extras.push(e)
        }
        continue
      }
      directions.set(key,e)
      members.add(e)
      if (!endpoint(e,p)) cuts.push(e)
    }
    if (directions.size<2 || members.size+extras.length<(mixed ? Math.max(16,lines.length/16) : lines.length/4)) continue
    // Pair interior segments once each. For an odd count use a
    // different member as the final witness. Two already shared
    // endpoints need no construction. All other selected roots still
    // come from WASM and must pass the same independent comparison.
    let required=cuts.length
    if (required && (extended || members.size<lines.length/4)) {
      // These smaller groups used to visit pairs in source order.
      // A tip on the second line can be the first witness for the
      // first line, even though the tip needs no new cut itself.
      const [first,second]=members
      if (cuts[0]===first && endpoint(second!,p)) cuts.unshift(second!)
    }
    if (cuts.length%2) {
      for (const e of members) if (e!==cuts.at(-1)) { cuts.push(e); break }
    }
    // The first two representatives are transverse. Keep their
    // original witnesses first. Each extra interior segment needs
    // exactly one transverse witness, even if its siblings end at p.
    const [first,second]=members
    for (const e of extras) {
      members.add(e)
      if (endpoint(e,p)) continue
      cuts.push(e,siblings.get(e)===siblings.get(first!) ? second! : first!)
      required++
    }
    return {members,cuts,required,p,directions,siblings}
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

function supportOrder(e:Source,f:Source) {
  const a=e.circle!,b=f.circle!
  return radiusOrder(e,f) || sign(a.x*b.w-b.x*a.w) || sign(a.y*b.w-b.y*a.w)
}

// Position of the circumference of e relative to the closed disk f.
// -2 misses the disk, -1 meets it without containment, 0 is
// contained with contact (including equality), 1 is strictly inside.
function diskPosition(e:Source,f:Source) {
  const a=e.circle!,b=f.circle!
  const d=(a.x*b.w-b.x*a.w)**2n+(a.y*b.w-b.y*a.w)**2n
  const r=a.rr*b.w*b.w,s=b.rr*a.w*a.w
  const gap=d-r-s,disc=gap*gap-4n*r*s
  if (gap<0n && s>=r && disc>=0n) return disc ? 1 : 0
  return disc>0n ? -2 : -1
}

// In radius order, keep two incomparable tips. A run that extends
// both can wait until a conflict decides which chain should take it.
// Assigning such a run eagerly can force a spurious third chain.
function splitDiskChains(sorted:Source[]):Source[][]|undefined {
  const left:Source[]=[],right:Source[]=[],pending:Source[]=[]
  for (const e of sorted) {
    if (pending.length && diskPosition(pending.at(-1)!,e)>=0) {
      pending.push(e)
      continue
    }
    const a=!left.length || diskPosition(left.at(-1)!,e)>=0
    const b=!right.length || diskPosition(right.at(-1)!,e)>=0
    if (!a && !b) return
    if (a && b && !pending.length) {
      pending.push(e)
      continue
    }
    const other=a ? right : left
    for (const f of pending) other.push(f)
    pending.length=0
    if (a) left.push(e)
    else right.push(e)
  }
  if (right.length) return [left.concat(pending),right]
}

// Each extra chain can visit all other arcs and lines. Permit wider
// covers when the total number of such visits fits two span tables,
// but avoid indexing many tiny chains. Large blocks retain a
// logarithmic allowance and irregular inputs can still use the tree.
function greedyDiskChains(sorted:Source[],blockSize:number) {
  const parts:Source[][]=[]
  const extra=Math.min(sorted.length/8,2*arrangementSpanLimit/blockSize)
  const limit=Math.max(8,Math.ceil(Math.log2(sorted.length)),Math.floor(extra))
  for (const e of sorted) {
    const part=parts.find(p=>diskPosition(p.at(-1)!,e)>=0)
    if (part) part.push(e)
    else if (parts.length<limit) parts.push([e])
    else return
  }
  return parts
}

// For a fixed circumference, nested closed disks first miss it, then
// meet it, then strictly contain it. Both tangencies belong to the
// middle interval, which can extend over many nonadjacent supports.
// Only the right side needs a nesting order. Each left circumference
// is queried independently, including when its centers are translated.
function betweenChains(left:Iterable<Source>,right:Source[],add:(a:Source,b:Source)=>boolean) {
  let budget=arrangementSpanLimit
  for (const e of left) {
    let lo=0,hi=right.length
    while (lo<hi) {
      const mid=(lo+hi)>>>1
      if (diskPosition(e,right[mid]!)===-2) lo=mid+1
      else hi=mid
    }
    for (let i=lo;i<right.length;i++) {
      const f=right[i]!
      if (diskPosition(e,f)===1) break
      if (--budget<0 || !add(e,f)) return false
    }
  }
  return true
}

// Compare the implicit circles on a common denominator. Checking
// adjacent levels suffices by transitivity. If nonadjacent circles
// touch, every intervening disk must share that same boundary point.
function nestedSupports(sorted:Source[]) {
  const levels:{group:Source[];weight:number;touch:Point|undefined}[]=[]
  // A conflicting pair costs at least one support in any nested chain.
  // Cancel equal weights so one stray arc cannot evict an entire chain
  // of trims on a single circle. All omitted rows use the ordinary tree.
  for (let i=0;i<sorted.length;) {
    const e=sorted[i]!
    let j=i+1
    while (j<sorted.length && !supportOrder(e,sorted[j]!)) j++
    let weight=j-i,touch:Point|undefined
    while (weight && levels.length) {
      const top=levels.at(-1)!,f=top.group[0]!
      const position=diskPosition(f,e)
      if (position>=0) {
        if (!position) touch=intersections(f,e)![0]!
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
  if (8*(sorted.length-order.length)>sorted.length) return
  const contacts:{p:Point;first:number;last:number}[]=[]
  for (const [i,{touch:p}] of levels.entries()) {
    if (!p) continue
    const prev=contacts.at(-1)
    if (prev && prev.last===i-1 && !cmp(prev.p,p)) prev.last++
    else contacts.push({p,first:i-1,last:i})
  }
  return {order,groups,contacts,...supportIndex(groups,true)}
}

type DiskChain=NonNullable<ReturnType<typeof nestedSupports>>
function commonTangency(chain:DiskChain) {
  const contact=chain.contacts[0]
  if (contact?.first===0 && contact.last===chain.groups.length-1) return contact.p
}

// Two pencils can share P while every second root misses the arcs
// of one pencil. For a fixed arc through P, the other disks cut out
// nested intervals on its circle, all with the same endpoint P.
// Their second endpoints move along the circle minus P. If both
// extremes lie in the open complement of the arc, so do all the
// intervening endpoints. Collinear centers give tangency throughout.
function onlyCommonPoint(e:Source,other:DiskChain,p:Point) {
  if (!covers(e,p)) return false
  try {
    // The complement must be connected on the circle minus P. Use
    // the shorter trim only if it contains P, otherwise keep the
    // supporting half. Test the entire opposite circle in both cases.
    const contains=e.trim && active(e,p) ? active : covers
    const misses=(f:Source)=>intersections(e,f)?.every(q=>!cmp(q,p) || !contains(e,q))
    return misses(other.order[0]!) && misses(other.order.at(-1)!)
  } catch (error) {
    // An extreme root may miss the opposing trim. Let ordinary
    // pair validation decide whether refinement is actually needed.
    if (!(error instanceof RefineAngle)) throw error
    return false
  }
}

function chainPairs(left:DiskChain,right:DiskChain,budget:number,add:(a:Source,b:Source,only?:Point)=>boolean) {
  const [a,b]=left.order.length<=right.order.length ? [left,right] : [right,left]
  const p=commonTangency(a),q=commonTangency(b)
  if (a.order.length*b.order.length<=budget || !p || !q || cmp(p,q))
    return betweenChains(a.order,b.order,add)

  // Exclude only certified arcs. One reversed half may still meet
  // every circle of the other family at a distinct second root.
  const excluded=new Set<Source>()
  const retain=(chain:DiskChain,other:DiskChain)=>chain.order.filter(e=>{
    if (!onlyCommonPoint(e,other,p)) return true
    excluded.add(e)
    return false
  })
  const first=retain(a,b),second=retain(b,a)
  if (excluded.size) {
    // Each live member needs a witness from the opposite pencil, even
    // if its own pencil has no other live arc. Retained pairs follow
    // the ordinary search below, so avoid scheduling them twice.
    const live=(chain:DiskChain)=>chain.order.filter(e=>active(e,p))
      .sort((e,f)=>e.ring-f.ring || e.index-f.index)
    const x=live(a),y=live(b)
    if (x.length && y.length) {
      const witness=(e:Source,f:Source)=>(!excluded.has(e) && !excluded.has(f)) || add(e,f,p)
      for (const e of x) if (!witness(e,y[0]!)) return false
      for (let i=1;i<y.length;i++) if (!witness(x[0]!,y[i]!)) return false
    }
  }
  return betweenChains(first,second,add)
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

function arcProjection(e:Source,axis:Pick<Source,'dx'|'dy'>,norm:bigint) {
  const {back,front}=arcOffsets(e,axis,norm)
  return back && front ? {lo:min(back.lo,front.lo),hi:max(back.hi,front.hi)} : back??front
}

// Long segments of different slopes can meet most disks but miss all
// their occupied arcs. Project both onto one normal. A common point
// requires arc.lo <= line.hi and arc.hi >= line.lo. The line bounds
// are integral, so the two tests stay valid even for an arc strictly
// between consecutive integer offsets (rounded lo > rounded hi).
function projectedLineArcs(lines:Source[],orders:Source[][],budget:number) {
  const normal=bundleNormal(lines,widerAxis(lines))
  if (!normal) return
  const axis={dx:normal.y,dy:-normal.x}
  const norm=axis.dx*axis.dx+axis.dy*axis.dy
  const offset=(p:Source['a'])=>normal.x*p.x+normal.y*p.y
  const queries=lines.map(source=>({source,key:max(offset(source.a),offset(source.b))}))
    .sort((a,b)=>sign(a.key-b.key))
  const last=queries.at(-1)!.key
  const rows:SweepRow[]=[]
  let high:bigint|undefined
  for (const order of orders) for (const e of order) {
    const range=arcProjection(e,axis,norm)
    if (!range) return
    const {lo,hi:k}=range
    if (lo>last) continue
    high=high===undefined ? k : max(high,k)
    // Activate on the first inequality and keep the row through
    // the final query. The offset index enforces the second one.
    rows.push({e,k,lo,back:last,front:undefined})
  }
  const pairs:Source[]=[]
  if (high===undefined) return pairs
  const hi=high
  const bounds=(e:Source)=>({back:{lo:min(offset(e.a),offset(e.b)),hi},front:undefined})
  const ok=sweepPairs(rows,queries,bounds,(arc,line)=>{
    if (--budget<0) return false
    if (boxesMeet(arc.box,line.box)) pairs.push(line,arc)
    return true
  })
  if (ok) return pairs
}

// A wide fan may have no useful single normal. Within a group ordered
// at both slab boundaries, a line strictly below a query also separates
// every earlier segment from it. A line above excludes later segments.
// The query can extend beyond the slab: every potential hit is still
// inside it because the indexed segment is.
function orderedLinePairs(lines:Source[],orders:Source[][],budget:number,concurrent=false) {
  const x=slabAxis(lines)
  const rows=slabRows(lines,x)
  rows.sort((a,b)=>sign(a.left*b.d-b.left*a.d) || rightOrder(a,b))
  const groups:SlabRow[][]=[]
  if (concurrent) groups.push(rows)
  else for (const row of rows) {
    const group=groups.find(g=>rightOrder(g.at(-1)!,row)<=0)
    if (group) group.push(row)
    else if (groups.length<8) groups.push([row])
    else return
  }
  const pairs:Source[]=[]
  for (const group of groups) {
    const sorted=group.map(({source:e})=>{
      // At fixed slab coordinate, orient the normal toward increasing
      // y (x for the swapped axes). A shear preserves orientation.
      const flip=x==='y' ? e.dy>0n : along(e.b,x)<along(e.a,x)
      const dx=flip ? -e.dx : e.dx,dy=flip ? -e.dy : e.dy
      return {e,dx,dy,norm:dx*dx+dy*dy,k:dx*e.a.y-dy*e.a.x}
    })
    function side(query:Source,i:number) {
      const line=sorted[i]!
      if (!query.circle) {
        const a=line.dx*query.a.y-line.dy*query.a.x-line.k
        const b=line.dx*query.b.y-line.dy*query.b.x-line.k
        return a>0n && b>0n ? -1 : a<0n && b<0n ? 1 : 0
      }
      const range=arcProjection(query,line,line.norm)
      if (!range) return 0
      return line.k<range.lo ? -1 : line.k>range.hi ? 1 : 0
    }
    function visit(query:Source,lo:number,hi:number):boolean {
      if (lo>=hi) return true
      const mid=(lo+hi)>>>1,s=side(query,mid)
      if (!s) {
        if (--budget<0) return false
        const line=sorted[mid]!.e
        if (boxesMeet(query.box,line.box)) pairs.push(line,query)
      } else if (concurrent) {
        // Through a common point the order reverses across the point,
        // but sorting at either boundary still orders the slopes. At
        // every abscissa intermediate lines lie between the extremes.
        // Both extremes must strictly separate the query on the same side.
        return (lo===mid || side(query,lo)===s || visit(query,lo,mid)) &&
          (mid+1===hi || side(query,hi-1)===s || visit(query,mid+1,hi))
      } else if (s<0) return visit(query,mid+1,hi)
      else return visit(query,lo,mid)
      return visit(query,lo,mid) && visit(query,mid+1,hi)
    }
    for (const order of orders) for (const e of order) if (!visit(e,0,sorted.length)) return
  }
  return pairs
}

function otherLineArcs(lines:Source[],orders:Source[][],budget:number,concurrent:boolean) {
  const pairs:Source[]=[]
  let available=budget
  for (const order of orders) for (const e of lines) {
    const {lo,back,front}=nestedRange(e,e,order,e.dx*e.dx+e.dy*e.dy)
    const start=Number(lo),end=Number(max(back??-1n,front??-1n))
    if ((available-=Math.max(0,end-start+1))<0) {
      // At a junction, slope order tests the actual supports. A mean
      // normal alone can spend the shared budget on the first pencil.
      if (concurrent) return orderedLinePairs(lines,orders,budget,true)??projectedLineArcs(lines,orders,budget)
      return projectedLineArcs(lines,orders,budget)??orderedLinePairs(lines,orders,budget)
    }
    for (let j=start;j<=end;j++) pairs.push(e,order[j]!)
  }
  return pairs
}

function diskChains(sorted:Source[],single:DiskChain|undefined,blockSize=sorted.length) {
  if (single?.order.length===sorted.length) return [single]
  // Even a few regularly spaced exceptions can have quadratic box
  // overlap. Prefer a complete cover when it fits the sweep budget.
  const split=splitDiskChains(sorted)??greedyDiskChains(sorted,blockSize)
  if (!split) return single ? [single] : []
  const chains=[]
  for (const part of split) {
    const chain=nestedSupports(part)
    if (!chain || chain.order.length!==part.length) return []
    chains.push(chain)
  }
  return chains
}

// Use the translation axis as Y and reflect negative halves so that
// Y = h + sqrt(rr-X²). Project both axes without normalization. Thus
// heights and rr stay integral even for an irrational projected radius.
type TranslationAxis={x:bigint;y:bigint;cx:bigint;rr:bigint}
function translationRange(e:Source,axis:TranslationAxis,side:bigint,rr=axis.rr) {
  const {x,y,cx}=axis
  const [a,b]=y*e.dx<x*e.dy ? [e.b,e.a] : [e.a,e.b]
  const u=y*a.x-x*a.y-cx,v=y*b.x-x*b.y-cx
  if ((u>0n && u*u>rr) || (v<0n && v*v>rr)) return
  const leftY=side*(x*a.x+y*a.y),rightY=side*(x*b.x+y*b.y)
  const dx=v-u,dy=rightY-leftY,q=leftY*dx-dy*u
  function end(x:bigint,y:bigint) {
    if (x*x>rr) {
      // Clip at X=±sqrt(rr). Round the numerator of the resulting
      // height in both directions before dividing by positive dx.
      const t=x<0n ? -dy : dy,d=t*t*rr,f=floorRoot(d),c=f*f===d ? f : f+1n
      const ceil=q+(t<0n ? -f : c),floor=q+(t<0n ? -c : f)
      return {lo:-floorQuotient(-ceil,dx),hi:floorQuotient(floor,dx)}
    }
    const d=rr-x*x,k=floorRoot(d),lo=y-k
    return {lo,hi:k*k===d ? lo : lo-1n}
  }
  const left=end(u,leftY),right=end(v,rightY)
  let lo=min(left.lo,right.lo)
  // Y-sqrt(r²-X²) is convex. Its maximum is at an endpoint and
  // its only possible interior minimum is at X=-dy*r/|direction|.
  if (dx) {
    const norm=dx*dx+dy*dy,d=rr*norm
    if (radical(-u*norm,-dy,d)>=0 && radical(-v*norm,-dy,d)<=0)
      lo=-floorQuotient(floorRoot(d)-q,dx)
  }
  const hi=max(left.hi,right.hi)
  // A larger radius can expose more of a clipped segment. Until
  // both ends fit, only max(Y) bounds all future maxima.
  return {lo,hi,limit:u*u>rr || v*v>rr ? max(leftY,rightY) : hi}
}

// For increasing heights and nondecreasing radii, the graph of each
// new half is strictly higher throughout the preceding one's domain.
// The minimum of Y-sqrt(rr-X²) cannot increase as that domain expands.
function expandingHalves(groups:Map<bigint,Source[]>,axis:TranslationAxis,side:bigint) {
  const levels=[...groups.keys()].sort((a,b)=>sign(a-b)),squares:bigint[]=[]
  const norm=axis.x*axis.x+axis.y*axis.y
  for (const h of levels) {
    const group=groups.get(h)!,d=abs(group[0]!.dx),rr=(d/2n)**2n*norm
    if (rr<(squares.at(-1)??0n) || group.some(e=>abs(e.dx)!==d)) return
    squares.push(rr)
  }
  function visit(lines:Source[],budget:number,add:(line:Source,arc:Source)=>boolean) {
    for (const e of lines) {
      let i=0,j=levels.length
      while (i<j) {
        const mid=(i+j)>>>1,range=translationRange(e,axis,side,squares[mid]!)
        if (range && range.lo<=levels[mid]!) j=mid
        else i=mid+1
      }
      for (;i<levels.length;i++) {
        const h=levels[i]!,range=translationRange(e,axis,side,squares[i]!)
        if (!range || range.limit<h) break
        // Charge clipped gaps and repeated trims even if their boxes
        // are disjoint and the event list itself stays short.
        const group=groups.get(h)!
        budget-=range.hi<h ? 1 : group.length
        if (budget<0) return false
        if (range.hi>=h) for (const arc of group) if (!add(e,arc)) return false
      }
    }
    return true
  }
  return {...supportIndex([...groups.values()],true),separated:true,visit}
}

// Translation axes point right or straight up. Bound a native trim's
// projection in the fine grid before converting to center coordinates.
function trimProjection(box:Box,x:bigint,y:bigint) {
  const {left,right,low,high}=box
  return {lo:x*left+min(y*low,y*high),hi:x*right+max(y*low,y*high)}
}

// On a horizontal semicircle the projected height is a linear
// function of X plus a signed multiple of sqrt(r²-X²). Its minimum
// for a concave branch (maximum for a convex one) is at a trim tip.
// Project each enclosure separately to avoid combining unrelated
// extremes of an oblique trim. Keep the box for the interior extremum.
function projectedTrim(e:Source,x:bigint,y:bigint) {
  const range=trimProjection(e.box,x,y)
  if (!x || !y || !e.trim) return range
  const {start,end,owner}=e.trim,r=abs(e.dx)/2n
  const a=trimProjection(tipBox(start,r,owner),x,y)
  const b=trimProjection(tipBox(end,r,owner),x,y)
  const upper=sign(e.m)!==sign(e.dx)
  if (upper===(y>0n)) range.lo=min(a.lo,b.lo)
  else range.hi=max(a.hi,b.hi)
  return range
}

// Each support keeps its own rational center. Only the search tree
// uses outward bounds, including for the squared radius of a bulge.
type HalfBounds={lo:bigint;hi:bigint;x0:bigint;x1:bigint;minRR:bigint;maxRR:bigint;
  rise:bigint;reach:bigint|undefined;box:Box;end:number}
type HalfLeaf=HalfBounds & {leaf:Source}
type HalfRange=HalfLeaf | (HalfBounds & {children:[HalfRange,HalfRange]})
function halfRanges(groups:Map<bigint,Source[]>,axis:TranslationAxis,side:bigint,unit:bigint) {
  const {x,y}=axis,rows:HalfLeaf[]=[]
  for (const [h,list] of groups) for (const e of list) {
    let lo:bigint,hi:bigint,x0:bigint,x1:bigint,minRR:bigint,maxRR:bigint
    let rise=0n,reach:bigint|undefined
    if (e.disk) {
      lo=hi=h*unit
      x0=x1=(y*((e.a.x+e.b.x)/2n)-x*e.a.y)*unit
      minRR=maxRR=(e.dx/2n*unit)**2n
      if (e.trim) {
        const p=projectedTrim(e,x,y)
        reach=-floorQuotient(-unit*side*(side>0n ? p.hi : p.lo),trimUnit)-lo
      }
    } else {
      const c=e.circle!,w=c.w
      const height=side*(x*c.x+y*c.y)*unit,column=(y*c.x-x*c.y)*unit,rr=c.rr*unit*unit
      lo=floorQuotient(height,w)
      hi=-floorQuotient(-height,w)
      x0=floorQuotient(column,w)
      x1=-floorQuotient(-column,w)
      minRR=rr/(w*w)
      maxRR=-floorQuotient(-rr,w*w)
      // A minor bulge reaches its minimum at an endpoint or, when
      // clipped to a branch, at the diameter. A major arc can return
      // to the diameter even with both endpoints on the same side.
      if (abs(e.m)<=e.n) rise=max(0n,min(side*(x*e.a.x+y*e.a.y),side*(x*e.b.x+y*e.b.y))*unit-hi)
    }
    rows.push({lo,hi,x0,x1,minRR,maxRR,rise,reach,box:e.box,leaf:e,end:0})
  }
  // Order exact centers even when their enclosures coincide. Only
  // higher centers (or equal heights to the right) need a pair.
  function centerOrder(a:HalfLeaf,b:HalfLeaf) {
    if (a.lo!==b.lo) return sign(a.lo-b.lo)
    const u=a.leaf.circle!,v=b.leaf.circle!
    const dx=u.x*v.w-v.x*u.w,dy=u.y*v.w-v.y*u.w
    return sign(side*(x*dx+y*dy)) || sign(y*dx-x*dy)
  }
  rows.sort((a,b)=>centerOrder(a,b) || radiusOrder(a.leaf,b.leaf))
  if (!rows.length) return
  for (const [i,row] of rows.entries()) row.end=i+1
  function join(a:HalfRange,b:HalfRange):HalfRange {
    const box={left:min(a.box.left,b.box.left),right:max(a.box.right,b.box.right),
      low:min(a.box.low,b.box.low),high:max(a.box.high,b.box.high)}
    const reach=a.reach===undefined || b.reach===undefined ? undefined : max(a.reach,b.reach)
    return {lo:min(a.lo,b.lo),hi:max(a.hi,b.hi),x0:min(a.x0,b.x0),x1:max(a.x1,b.x1),
      reach,rise:min(a.rise,b.rise),end:Math.max(a.end,b.end),
      minRR:min(a.minRR,b.minRR),maxRR:max(a.maxRR,b.maxRR),box,children:[a,b]}
  }
  function build(list:HalfLeaf[],i=0,j=list.length):HalfRange {
    if (j-i===1) return list[i]!
    const mid=(i+j)>>>1
    return join(build(list,i,mid),build(list,mid,j))
  }
  // A diameter has zero minimum rise. Mixing it into every subtree
  // erases the height constraint of short bulges between such halves.
  // Keep global ranks so either tree can skip all earlier centers.
  const bulges=rows.filter(row=>!row.leaf.disk)
  const root=bulges.length && bulges.length<rows.length
    ? join(build(rows.filter(row=>row.leaf.disk)),build(bulges)) : build(rows)
  return {rows,root,centerOrder}
}

// A reversal in the radius order invalidates the separation proof.
// Bound the possible contacts of both branches instead. All retained
// pairs still go through the ordinary exact event and trim predicates.
function varyingHalves(upper:Map<bigint,Source[]>,lower:Map<bigint,Source[]>,axis:TranslationAxis,
    groups:Map<bigint,Source[]>,unit:bigint,both:ReadonlySet<Source>) {
  const supports:Source[][]=[]
  for (const list of groups.values()) {
    if (list.length===1) { supports.push(list); continue }
    // A height bucket may contain distinct centers. Only identical
    // circle equations share the overlap and endpoint table.
    const sorted=list.slice().sort(supportOrder)
    for (let i=0,j=0;i<sorted.length;i=j) {
      j=i+1
      while (j<sorted.length && !supportOrder(sorted[i]!,sorted[j]!)) j++
      supports.push(sorted.slice(i,j))
    }
  }
  const index=supportIndex(supports,true),norm=axis.x*axis.x+axis.y*axis.y
  const up=halfRanges(upper,axis,1n,unit),down=halfRanges(lower,axis,-1n,unit)
  // The disk coordinates and radii already include the search scale.
  // Apply it once to segment projections, never to the squared norm.
  const lineAxis=unit===1n ? axis : {...axis,x:axis.x*unit,y:axis.y*unit,cx:axis.cx*unit}
  // Compare dy² + (dx - r sqrt(norm))² with s² norm without
  // rounding a projected diameter. A negative dx uses the far tip.
  function tipDistance(dy:bigint,dx:bigint,rr:bigint,ss:bigint,extra=0n) {
    return radical(dy*dy+extra+dx*dx+(rr-ss)*norm,-2n*dx,rr*norm)
  }
  function visit(lines:Source[],budget:number,add:(source:Source,arc:Source)=>boolean) {
    // Loose bounds can visit many internal nodes without reaching a
    // single leaf. Limit this optimization independently of output size.
    const n=index.members.size
    let work=4*(n+lines.length)*(1+Math.ceil(Math.log2(n)))+4*budget
    const visited=new Map<Source,Set<Source>>()
    function search(node:HalfRange,e:Source,possible:(node:HalfRange)=>boolean):boolean {
      if (--work<0) return false
      if (!boxesMeet(node.box,e.box) || !possible(node)) return true
      if ('leaf' in node) {
        // Opposite halves with a fractional common center may survive
        // the interval tests. Their overlaps belong to supportIndex.
        const a=e.circle,b=node.leaf.circle!
        if (a && a.x*b.w===b.x*a.w && a.y*b.w===b.y*a.w) return true
        if (--budget<0) return false
        const f=node.leaf
        // A trim crossing this diameter participates in two searches.
        // Charge each visit but schedule both roots only once.
        if (both.size && (both.has(e) || both.has(f))) {
          const first=e.ring<f.ring ? e : f,second=first===e ? f : e
          const seen=visited.get(first)
          if (seen?.has(second)) return true
          if (seen) seen.add(second)
          else visited.set(first,new Set([second]))
        }
        return add(e,f)
      }
      return search(node.children[0],e,possible) && search(node.children[1],e,possible)
    }
    for (const side of [1n,-1n]) {
      const branch=side>0n ? up : down
      if (!branch) continue
      let next=0
      for (const row of branch.rows) {
        const {leaf:e,lo:h0,hi:h1,x0:c0,x1:c1,minRR:small,maxRR:rr,rise,reach}=row
        if (row.end>next) {
          next=row.end
          while (next<branch.rows.length && !branch.centerOrder(row,branch.rows[next]!)) next++
        }
        if (!search(branch.root,e,({lo,hi,x0,x1,minRR,maxRR,rise:otherRise,end})=>{
          if (end<=next) return false
          const nearX=max(0n,max(x0-c1,c0-x1)),farX=max(c1-x0,x1-c0)
          const near=max(0n,lo-h1),far=hi-h0
          if (near*near>rr*norm) return false
          // The lateral interval and projected radii can overlap.
          // Otherwise the closest two ends give a positive gap.
          // For separation D and height Y above the higher center,
          // Y >= otherRise and D+Y >= rise. Retain both constraints
          // when bounding the cross term in (D+Y)².
          const extra=2n*near*max(otherRise,rise-far)
          if (farX*farX<minRR*norm && tipDistance(near,farX,minRR,rr,extra)>0) return false
          if (nearX*nearX>maxRR*norm && tipDistance(near,nearX,maxRR,rr,extra)>0) return false
          // The minimum possible radius difference bounds strict nesting.
          return small<=maxRR || radical(far*far+farX*farX-(small+maxRR)*norm,2n*norm,small*maxRR)>=0
        })) return false
        // Opposing contacts lie between the center heights. Their
        // horizontal distance to either center is at most the other
        // radius plus the lateral offset. Include external tangency.
        if (side<0n && up && !search(up.root,e,({lo,hi,x0,x1,minRR,maxRR,reach:otherReach})=>{
          const nearX=max(0n,max(x0-c1,c0-x1)),farX=max(c1-x0,x1-c0)
          if (lo>-h0 || (lo===-h0 && !farX)) return false
          const near=max(0n,-h1-hi),far=-h0-lo
          // For separation (X,D), the common chord satisfies
          // 2(Xu+Dv)=X²+D²+(rr-ss)*norm in local coordinates.
          // D²-2Dv increases beyond the trim's maximum height.
          // Apply the bound from each center and keep equality.
          if (reach!==undefined && near>reach &&
            radical(near*(near-2n*reach)+nearX*nearX+(small-maxRR)*norm,-2n*farX,rr*norm)>0) return false
          if (otherReach!==undefined && near>otherReach &&
            radical(near*(near-2n*otherReach)+nearX*nearX+(minRR-rr)*norm,-2n*farX,maxRR*norm)>0) return false
          return radical(near*near+nearX*nearX-(rr+maxRR)*norm,-2n*norm,rr*maxRR)<=0 &&
            tipDistance(far,-farX,rr,minRR)>=0 && tipDistance(far,-farX,maxRR,small)>=0
        })) return false
      }
      for (const e of lines) {
        const {x,y}=lineAxis
        const u=y*e.a.x-x*e.a.y,v=y*e.b.x-x*e.b.y
        const a=side*(x*e.a.x+y*e.a.y),b=side*(x*e.b.x+y*e.b.y)
        if (!search(branch.root,e,({lo,hi,x0,x1,minRR,maxRR})=>{
          if (x0!==x1) {
            // Bound squared distance on the part above the diameter.
            // A single column below this node gets the exact test.
            const nearY=max(0n,min(a,b)-hi),farY=max(a,b)-lo
            const nearX=max(0n,max(x0-max(u,v),min(u,v)-x1))
            const farX=max(x1-min(u,v),max(u,v)-x0)
            return farY>=0n && nearX*nearX+nearY*nearY<=maxRR*norm &&
              farX*farX+farY*farY>=minRR*norm
          }
          const column=x0===lineAxis.cx ? lineAxis : {...lineAxis,cx:x0}
          const wide=translationRange(e,column,side,maxRR*norm)
          if (!wide || wide.lo>hi) return false
          if (minRR===maxRR) return wide.hi>=lo
          // The minimum falls with radius. The smallest radius gives
          // an upper bound even when larger radii expose new endpoints.
          const narrow=translationRange(e,column,side,minRR*norm)
          return !narrow || narrow.limit>=lo
        })) return false
      }
    }
    return true
  }
  return {...index,separated:false,visit}
}

// Vote on lines through consecutive distinct centers. An isolated
// outlier affects at most two votes even if it precedes every inlier.
// This only proposes an axis. Each member must certify it below.
function centerAxis(arcs:Source[]) {
  let axis:{x:bigint;y:bigint;cx:bigint}|undefined,votes=0
  let prev:Source|undefined
  for (const e of arcs) {
    if (!e.disk) continue
    if (prev) {
      const u=(prev.a.x+prev.b.x)/2n,v=prev.a.y
      const dx=(e.a.x+e.b.x)/2n-u,dy=e.a.y-v
      if (!dx && !dy) continue
      if (!axis || !votes) {
        const k=directionDivisor(dx,dy),x=dx/k,y=dy/k
        axis={x,y,cx:y*u-x*v}
      }
      votes+=axis.y*u-axis.x*v===axis.cx && axis.y*dx===axis.x*dy ? 1 : -1
    }
    prev=e
  }
  return votes ? axis : undefined
}

function halfBranch(e:Source,x:bigint,y:bigint,h:bigint) {
  if (!e.disk) {
    // The shorter arc of two points in a closed semicircle stays
    // there. At antipodal tips the signed bulge selects the side.
    const a=x*e.a.x+y*e.a.y-h,b=x*e.b.x+y*e.b.y-h
    if (!a && !b) return BigInt(sign(e.m*(x*e.dy-y*e.dx)))
    if (a>=0n && b>=0n) return 1n
    if (a<=0n && b<=0n) return -1n
    return 0n
  }
  if (!x) return sign(e.m)!==sign(e.dx) ? 1n : -1n
  // Native arcs split at the horizontal diameter. For any other
  // axis certify the entire trim on one side of its normal diameter.
  if (!e.trim) return 0n
  const {left,right,low,high}=e.box,mid=h*trimUnit
  if (x*left+min(y*low,y*high)>=mid) return 1n
  if (x*right+max(y*low,y*high)<=mid) return -1n
  return 0n
}

// Prefer the line through the extreme centers when it captures most
// of the vertical spread. Otherwise choose the wider axis. A trim
// crossing the normal diameter can participate in both searches.
function offsetAxis(arcs:Source[]) {
  const vertical={x:0n,y:1n,cx:0n}
  let x0:bigint|undefined,x1=0n,y0=0n,y1=0n,leftY=0n,rightY=0n
  for (const e of arcs) {
    if (!e.disk) continue
    if (!e.trim) return vertical
    const x=(e.a.x+e.b.x)/2n,y=e.a.y
    if (x0===undefined) { x0=x1=x; leftY=rightY=y0=y1=y; continue }
    if (x<x0) { x0=x; leftY=y }
    if (x>x1) { x1=x; rightY=y }
    y0=min(y0,y); y1=max(y1,y)
  }
  if (x0===undefined || x0===x1) return vertical
  const dx=x1-x0,dy=rightY-leftY
  if (dy) {
    const k=directionDivisor(dx,dy),x=dx/k,y=dy/k
    if (2n*abs(dy)>=y1-y0 || arcs.every(e=>!e.disk || halfBranch(e,x,y,x*((e.a.x+e.b.x)/2n)+y*e.a.y)))
      return {x,y,cx:0n}
  }
  return dx>y1-y0 ? {x:1n,y:0n,cx:0n} : vertical
}

// Congruent native halves translated on the same branch are disjoint
// unless the translations agree. Equal supports keep their overlaps.
function translatedHalves(arcs:Source[],offsets=false) {
  const direction=offsets ? offsetAxis(arcs) : centerAxis(arcs)
  if (!direction) return
  const {x,y,cx}=direction
  const upper=new Map<bigint,Source[]>(),lower=new Map<bigint,Source[]>()
  const native=arcs.some(e=>e.trim)
  // Horizontal seams need not coincide with the normal diameter of
  // this axis. Search both branches of a straddling trim, keeping
  // the actual source unsplit for the exact event predicates.
  const both=new Set<Source>()
  function insert(map:Map<bigint,Source[]>,h:bigint,e:Source) {
    const list=map.get(h)??[]
    list.push(e)
    map.set(h,list)
  }
  let mixed=false,varying=false,r=0n,skipped=0
  for (const e of arcs) {
    const c=e.circle!,height=x*c.x+y*c.y
    // Certify branch membership before rounding. The height bucket
    // only brings potential copies together for an exact comparison.
    const aligned=offsets || y*c.x-x*c.y===cx*c.w
    const side=aligned && (e.disk || (native && abs(e.m)<=e.n)) ? halfBranch(e,x*c.w,y*c.w,height) : 0n
    // Axis membership and branch membership are different: retain
    // off-axis sources in the general tree until the offset pass.
    if (!aligned || (!side && !native)) {
      // The ordinary tree will query each exception against all
      // indexed members. Bound that work even with overlapping boxes.
      skipped++
      if (4*skipped>arcs.length || skipped*arcs.length>arrangementSpanLimit) return
      continue
    }
    if (!e.disk) mixed=true
    else if (!r) r=abs(e.dx)/2n
    else if (abs(e.dx)!==2n*r) varying=true
    const h=floorQuotient(height,c.w)
    if (side>=0n) insert(upper,h,e)
    if (side<=0n) insert(lower,-h,e)
    if (!side) both.add(e)
  }
  if (skipped && upper.size+lower.size<16) return
  const rr=r*r*(x*x+y*y),axis={x,y,cx,rr}
  const opposing=upper.size>0 && lower.size>0
  if (!offsets && !mixed && varying && !opposing) {
    const expanding=upper.size ? expandingHalves(upper,axis,1n) : expandingHalves(lower,axis,-1n)
    if (expanding) return expanding
  }
  // Opposing halves of the same support still share their trim table.
  const groups=new Map(upper)
  for (const [h,list] of lower) {
    const unique=both.size ? list.filter(e=>!both.has(e)) : list
    if (!unique.length) continue
    const same=groups.get(-h)
    groups.set(-h,same ? same.concat(unique) : unique)
  }
  if (offsets || varying || mixed) return varyingHalves(upper,lower,axis,groups,mixed ? trimUnit : 1n,both)
  const diameter=opposing ? floorRoot(4n*rr) : 0n
  // The common chord of equal circles is midway between their
  // centers. Project the occupied trim onto the translation axis:
  // a contact at height t requires the other center at 2t-h.
  function opposite(e:Source,h:bigint,above:boolean) {
    let lo=above ? h+1n : h-diameter,hi=above ? h+diameter : h-1n
    if (e.trim) {
      const p=projectedTrim(e,x,y)
      lo=max(lo,-floorQuotient(-2n*p.lo,trimUnit)-h)
      hi=min(hi,floorQuotient(2n*p.hi,trimUnit)-h)
    }
    return {lo,hi}
  }
  function visit(lines:Source[],budget:number,add:(source:Source,arc:Source)=>boolean) {
    if (opposing) {
      // Both trims must admit the midpoint. Either branch may consist
      // of short tails of arcs crossing the diameter in either direction.
      const rows:SweepRow[]=[],queries:SweepQuery[]=[]
      for (const [h,list] of upper) for (const e of list) {
        const {lo,hi}=opposite(e,h,true)
        if (lo<=hi) rows.push({e,k:h,lo,back:hi,front:undefined})
      }
      for (const [h,list] of lower) for (const source of list) queries.push({source,key:-h})
      queries.sort((a,b)=>sign(a.key-b.key))
      if (rows.length && !sweepPairs(rows,queries,e=>{
        const back=opposite(e,x*((e.a.x+e.b.x)/2n)+y*e.a.y,false)
        return {back,front:undefined}
      },(a,b)=>--budget>=0 && add(a,b))) return false
    }
    if (!lines.length) return true
    for (const side of [1n,-1n]) {
      const byHeight=side>0n ? upper : lower
      if (!byHeight.size) continue
      const levels=[...byHeight.keys()].sort((a,b)=>sign(a-b))
      function query(e:Source,lo:bigint,hi:bigint,seen:Offsets|undefined) {
        let i=0,j=levels.length
        while (i<j) {
          const mid=(i+j)>>>1
          if (levels[mid]!<lo) i=mid+1
          else j=mid
        }
        for (;i<levels.length && levels[i]!<=hi;i++) {
          const h=levels[i]!
          for (const arc of byHeight.get(h)!) {
            // One event pair evaluates both roots. A straddling trim
            // was already visited if its positive height was in range.
            if (seen && seen.lo<=-h && -h<=seen.hi && both.has(arc)) continue
            if (--budget<0 || !add(e,arc)) return false
          }
        }
        return true
      }
      for (const e of lines) {
        const range=translationRange(e,axis,side)
        if (!range || range.lo>range.hi) continue
        const seen=side<0n && both.size ? translationRange(e,axis,1n) : undefined
        if (!query(e,range.lo,range.hi,seen)) return false
      }
    }
    return true
  }
  return {...supportIndex([...groups.values()],true),separated:!opposing,visit}
}

function diameterBands(sorted:Source[],split:number) {
  const groups:Source[][]=[]
  const limit=Math.ceil(Math.log2(sorted.length))
  let first=0
  for (let i=1;i<=sorted.length;i++) {
    if (i!==sorted.length && i!==split && 2n*abs(sorted[i-1]!.dx)>=abs(sorted[i]!.dx)) continue
    // Each band queries the straight segments once.
    if (groups.length>=limit) return
    groups.push(sorted.slice(first,i))
    first=i
  }
  return translationBands(sorted,groups)
}

// Congruent circles may move along different axes. A gap between
// projected centers keeps complete supports together, even if their
// trims overlap. Use the widest gap above the average spacing of
// sixteen centers as a proposal, never as a separation proof.
function centerBands(arcs:Source[]) {
  if (arcs.length<32 || arcs.some(e=>!e.trim)) return
  let best=0n,cut=0,order:Source[]|undefined
  const n=BigInt(arcs.length)
  for (const horizontal of [true,false]) {
    const center=(e:Source)=>horizontal ? e.a.x+e.b.x : 2n*e.a.y
    const rows=arcs.slice().sort((a,b)=>sign(center(a)-center(b)))
    const width=center(rows[rows.length-1]!)-center(rows[0]!)
    for (let i=16;i<=rows.length-16;i++) {
      const gap=center(rows[i]!)-center(rows[i-1]!)
      if (gap>best && gap*n>=16n*width) {
        best=gap; cut=i; order=rows
      }
    }
  }
  if (order) return translationBands(arcs,[order.slice(0,cut),order.slice(cut)])
}

// Every band must index all its members. Each pair of distinct
// bands is compared once, independently of the chosen axes.
function translationBands(arcs:Source[],groups:Source[][]) {
  const bands:NonNullable<ReturnType<typeof translatedHalves>>[]=[]
  const roots:Tree[]=[]
  for (const rows of groups) {
    const direct=translatedHalves(rows)
    const part=direct?.members.size===rows.length ? direct : translatedHalves(rows,true)
    if (!part || part.members.size!==rows.length) return
    bands.push(part)
    roots.push(tree(rows))
  }
  function visit(lines:Source[],budget:number,add:(a:Source,b:Source)=>boolean) {
    for (const part of bands) if (!part.visit(lines,budget,add)) return false
    let work=8*arcs.length*(1+Math.ceil(Math.log2(arcs.length)))+4*arrangementSpanLimit
    function walk(a:Tree,b:Tree):boolean {
      if (--work<0) return false
      if (!boxesMeet(a,b)) return true
      // DiskBounds stores doubled centers and diameters. Reject only
      // strict containment or strict separation. Equality on either
      // side can give a tangency shared by several trims and lines.
      const u=a.disks!,v=b.disks!
      const gap=max(u.small-v.large,v.small-u.large)
      if (gap>0n) {
        const x=max(u.x1-v.x0,v.x1-u.x0),y=max(u.y1-v.y0,v.y1-u.y0)
        if (x*x+y*y<gap*gap) return true
      }
      const x=max(0n,max(u.x0-v.x1,v.x0-u.x1)),y=max(0n,max(u.y0-v.y1,v.y0-u.y1))
      const sum=u.large+v.large
      if (x*x+y*y>sum*sum) return true
      // A contact must lie in the common trim box and on both
      // circles. Intersecting full supports alone can be very dense.
      const box={left:max(a.left,b.left),right:min(a.right,b.right),low:max(a.low,b.low),high:min(a.high,b.high)}
      if (!mayReachBox(box,u) || !mayReachBox(box,v)) return true
      // Alternate the two trees so both enclosures shrink.
      if ('children' in a) return walk(b,a.children[0]) && walk(b,a.children[1])
      if ('children' in b) return walk(a,b.children[0]) && walk(a,b.children[1])
      return add(a.leaf,b.leaf)
    }
    for (const [i,root] of roots.entries())
      for (let j=0;j<i;j++) if (!walk(root,roots[j]!)) return false
    return true
  }
  const siblings={get(e:Source) {
    return bands.find(part=>part.members.has(e))!.siblings.get(e)
  }}
  return {members:new Set(arcs),siblings,separated:false,visit}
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
  const sorted=concentric ? [] : arcs.slice().sort(supportOrder)
  const single=sorted.length ? nestedSupports(sorted) : undefined
  let chains=sorted.length ? diskChains(sorted,single,edges.length) : []
  let translated:ReturnType<typeof translatedHalves>
  // A dominant chain may still leave thousands of displaced arcs in
  // the ordinary tree. Prefer a complete combined index when possible.
  const partial=chains.length===1 && chains[0]!.order.length<arcs.length
  if (!concentric && (!chains.length || partial)) {
    const core=translationCluster(arcs,sorted),extra=arcs.length-core.length
    // The diameter cutoff is a prefix in support order. A complete
    // cover of the remaining disks lets their line and arc contacts
    // use nested intervals instead of scanning every translated box.
    if (extra>1) {
      const large=sorted.slice(core.length)
      const tail=diskChains(large,nestedSupports(large),edges.length)
      if (tail.reduce((n,c)=>n+c.order.length,0)===extra) {
        translated=translatedHalves(core,true)
        if (translated) chains=tail
      } else if (!chains.length && extra>=16) translated=diameterBands(sorted,core.length)
    }
    // Partial covers leave exceptions in the ordinary tree. Bound
    // their work separately from the fully indexed case above.
    if (!chains.length && !translated) {
      const subset=4*extra<=arcs.length && extra*edges.length<=arrangementSpanLimit ? core : arcs
      translated=translatedHalves(arcs)??(!extra ? centerBands(arcs) : undefined)??translatedHalves(subset,true)
    }
  }
  if (!chains.length && !translated && straight.length<16) return
  const common=chains.length || translated ? undefined : supportGroups(arcs,true)
  const supports=translated ? [translated,...chains] : common ? [common] : chains
  if (!supports.length) return
  const pairs=new Map<Source,Source[]>()
  let budget=Math.min(arrangementSpanLimit,16*edges.length)
  // Transverse segments meet in both closed coordinates, and pairs
  // from distinct disk chains have intersecting support circles.
  // Neither dense family should exhaust the line/arc search budget.
  let lineBudget=arrangementSpanLimit,circleBudget=arrangementSpanLimit
  function add(a:Source,b:Source,only?:Point) {
    if (!boxesMeet(a.box,b.box)) return true
    // Skip an existing shared tip only after certifying that no other
    // contact is possible. Charging such pairs can force a dense tree
    // scan even when the resulting graph fits the subdivision limit.
    if (only && tip(a,only) && tip(b,only)) return true
    const remaining=a.circle && b.circle ? --circleBudget : a.circle || b.circle ? --budget : --lineBudget
    if (remaining<0) return false
    const later=a.ring>b.ring ? a : b
    const row=pairs.get(later)??[]
    row.push(later===a ? b : a)
    pairs.set(later,row)
    return true
  }
  if (translated && !translated.visit(straight,budget,add)) {
    if (!translated.separated) return
    // Retain separation even when the line contacts need streaming.
    // Off-axis and uncertified arcs must stay in the search tree too.
    const {members,siblings}=translated
    return {members,siblings,cuts:[] as Source[],required:0,other:tree(edges.filter(e=>!members.has(e)))}
  }
  // Preserve the first native witness, including the sign of a zero
  // radical. A partial pencil previously supplied its cuts first only
  // when no dominant chain or mixed concentric index took precedence.
  const complete=single?.order.length===arcs.length && commonTangency(single)
  const pencil=complete || (!translated && !single && chains.length>1) ? circleJunction(arcs,active,tip) : undefined
  const full=pencil?.members.size===arcs.length
  const cuts=full || (pencil && (straight.length<16 || !supportGroups(arcs,true))) ? pencil.cuts : []
  // Partial pencils only cover a subset. Retain all cross-chain pairs
  // and local contacts so the remaining supports get their cuts too.
  if (!full) for (const [i,chain] of chains.entries()) {
    if (translated && !betweenChains(translated.members,chain.order,add)) return
    for (let j=0;j<i;j++) if (!chainPairs(chain,chains[j]!,Math.min(budget,circleBudget),add)) return
  }
  if (!full) for (const circles of chains) for (const {p,first,last} of circles.contacts) {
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
      if (!add(e,id===head.id ? second.e : head.e,p)) return
    }
  }
  const owners=new Map<Source,{get(e:Source):Source[]|undefined}>()
  for (const family of families) {
    const axis=family.anchor,norm=axis.dx*axis.dx+axis.dy*axis.dy
    for (const {order} of chains) {
      const rows=Array.from(family.members,e=>nestedRange(e,axis,order,norm))
      const queries=order.map((source,i)=>({source,key:BigInt(i)}))
      if (!sweepPairs(rows,queries,e=>arcOffsets(e,axis,norm),add)) return
    }
    if (common) {
      // A common center gives the entire active interval directly.
      const d=common.anchor.circle!
      const rows=Array.from(family.members,e=>segmentRadii(e,axis,d,norm))
      const queries=Array.from(common.members,source=>{
        const x=source.a.x*d.w-d.x,y=source.a.y*d.w-d.y
        return {source,key:(x*x+y*y)*norm}
      }).sort((u,v)=>sign(u.key-v.key))
      if (!sweepPairs(rows,queries,e=>arcOffsets(e,axis,norm),add)) return
    }
    for (const e of family.members) owners.set(e,family.siblings)
  }
  function record(pending:Source[]) {
    for (let i=0;i<pending.length;i+=2) if (!add(pending[i]!,pending[i+1]!)) return false
    return true
  }
  // Extract junctions independently of the parallel families. Each
  // accepted group removes at least 1/16 of the remaining lines.
  // Keep ordinary pair order when it fits the budget.
  let otherLines=straight.filter(e=>!owners.has(e))
  const orders=!otherLines.length ? [] : common ? [[...common.members].sort(radiusOrder)] : chains.map(c=>c.order)
  const junctions=[],junctionCuts:Source[]=[]
  let required=0
  if (straight.length*(straight.length-1)>2*lineBudget) while (otherLines.length>=bundleSize) {
    const hub=concurrentLines(otherLines,true)
    if (!hub) break
    const lines=[...hub.members],pending=otherLineArcs(lines,orders,budget,true)
    if (!pending) break
    if (!record(pending)) return
    junctions.push({lines,p:hub.p,directions:hub.directions,siblings:hub.siblings})
    for (const e of hub.cuts) junctionCuts.push(e)
    required+=hub.required
    otherLines=otherLines.filter(e=>!hub.members.has(e))
  }
  // Leave dense exceptions in the ordinary tree. They will query
  // every indexed member there, including all junctions.
  let allOrdered=false
  if (otherLines.length) {
    const pending=otherLineArcs(otherLines,orders,budget,false)
    if (pending) {
      // A large parallel family and a fan of varying slopes can have
      // quadratic box overlap even when no segments meet. Order all
      // lines together if querying the outliers could exhaust the budget.
      const rest=junctions.length ? [...owners.keys(),...otherLines] : straight
      const slab=(!families.length || otherLines.length*rest.length>lineBudget) &&
        orderedLines(rest,rest,slabAxis(rest))
      if (slab) {
        for (const e of rest) owners.set(e,slab.siblings)
        allOrdered=true
      } else {
        const index=tree(rest)
        for (const e of otherLines) {
          const near:Source[]=[]
          candidates(index,e,near)
          for (const f of near) {
            if (e.ring<=f.ring && !owners.has(f)) continue
            if (!add(e,f)) return
          }
        }
        const empty=new Map<Source,Source[]>()
        for (const e of otherLines) owners.set(e,empty)
      }
      if (!record(pending)) return
    } else if (!junctions.length && owners.size<straight.length/4) return
  }
  // The slab already includes overlaps, ties and transverse pairs.
  if (!allOrdered) for (const [i,family] of families.entries()) {
    for (let j=0;j<i;j++) if (!transversePairs(families[j]!,family,add)) return
  }
  // Process in reverse extraction order. Each group queries the
  // parallel families and all previously indexed groups exactly once.
  for (const {lines,p,directions,siblings} of junctions.reverse()) {
    const queries:Source[]=[]
    for (const e of owners.keys()) {
      if (!lineThrough(e,p)) { queries.push(e); continue }
      // The only possible off-junction contacts are collinear. For
      // an interior crossing a single other direction witnesses p.
      const same=directions.get(directionKey(e))
      if (same) for (const f of siblings.get(same)??[same]) if (!add(e,f)) return
      if (covers(e,p) && !endpoint(e,p) && !add(e,lines[0]===same ? lines[1]! : lines[0]!)) return
    }
    if (queries.length) {
      const pending=orderedLinePairs(lines,[queries],lineBudget,true)
      if (!pending || !record(pending)) return
    }
    for (const e of lines) owners.set(e,siblings)
  }
  const primary=supports[0]!,members=primary.members
  for (const group of supports.slice(1)) for (const e of group.members) owners.set(e,group.siblings)
  for (const e of owners.keys()) members.add(e)
  const siblings={get(e:Source) {
    const same=(owners.get(e)??primary.siblings).get(e)??[]
    const cross=pairs.get(e)
    return cross ? same.concat(cross) : same
  }}
  const rest=edges.filter(e=>!members.has(e))
  return {members,siblings,cuts:junctions.length ? junctionCuts.concat(cuts) : cuts,
    required,other:rest.length ? tree(rest) : undefined}
}

const bundleSize=64
function lineBundle(edges:Source[]) {
  const lines=edges.filter(e=>!e.circle && e.dx && e.dy)
  if (lines.length<bundleSize || lines.length<edges.length/4) return
  const first=lines[0]!
  if (lines.every(e=>first.dx*e.dy===first.dy*e.dx)) return
  return {lines,x:widerAxis(lines)}
}

function widerAxis(lines:Source[]):'x'|'y' {
  let width=0n,height=0n
  for (const e of lines) { width+=abs(e.dx); height+=abs(e.dy) }
  return width>=height ? 'x' : 'y'
}

// Horizontal and vertical segments together rule out both coordinate
// axes. Each nonzero direction forbids at most one integer shear
// X=x+k*y, Y=y. Use it only for ordering, keeping all geometry intact.
type SlabAxis='x'|'y'|bigint
function slabAxis(lines:Source[]):SlabAxis {
  if (lines.every(e=>e.dx)) return 'x'
  if (lines.every(e=>e.dy)) return 'y'
  const excluded=new Set<bigint>()
  for (const {dx,dy} of lines) if (dy && dx%dy===0n) excluded.add(-dx/dy)
  let k=1n
  while (excluded.has(k)) k++
  return k
}
function along(p:Source['a'],x:SlabAxis) {
  return typeof x==='bigint' ? p.x+x*p.y : p[x]
}

// Many crossings between two internally ordered families need not be
// stored as a list of pairs. Split the left-sorted rows into runs whose
// supports are strictly ordered over the actual extent of each run.
// Rechecking that extent also excludes intersections of extensions past
// a short segment, even when another segment makes the global slab long.
function lineRuns(sources:Source[],x:SlabAxis) {
  const y=x==='y'?'x':'y'
  const rows=sources.map(source=>{
    const {a,b}=source,u=along(a,x),v=along(b,x)
    const d=abs(v-u),rise=v>u?b[y]-a[y]:a[y]-b[y]
    return {source,d,rise,offset:a[y]*d-u*rise,lo:min(u,v),hi:max(u,v),run:-1}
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

function slabRows(lines:Source[],x:SlabAxis) {
  const y=x==='y'?'x':'y'
  let lo=along(lines[0]!.a,x),hi=lo
  for (const {a,b} of lines) {
    const u=along(a,x),v=along(b,x)
    lo=min(lo,min(u,v))
    hi=max(hi,max(u,v))
  }
  return lines.map(source=>{
    const {a,b}=source,u=along(a,x),v=along(b,x)
    const d=abs(v-u), rise=v>u ? b[y]-a[y] : a[y]-b[y]
    return {source,d,left:a[y]*d+(lo-u)*rise,right:a[y]*d+(hi-u)*rise}
  })
}

// Strict order on both sides of a slab implies strict order throughout
// by linearity. Each inversion or tie is a candidate, not necessarily
// a segment hit. Reverse ties on the left and swap ties on the right
// so both boundary contacts and coincident supports remain candidates.
function orderedLines(edges:Source[],lines:Source[],x:SlabAxis) {
  const rows=slabRows(lines,x)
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
  // Ordering only checks common roots. It needs no subdivision index.
  const minimum=supportOrder ? 32 : 512
  if (edges.length<minimum) return
  const arcs=edges.filter(e=>e.circle)
  if (arcs.length<minimum) return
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
      // The support-order query only needs half representatives.
      // For subdivision, index all same-circle intervals locally.
      if (supportOrder && group.length>=8) continue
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
    return {members,siblings,groups,contacts,other:rest.length ? (supportOrder ? radialSupportIndex(rest) : tree(rest)) : undefined}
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
  // Support identity above is independent of the candidate list.
  // Long groups use their own tree. Trims sharing a single owner
  // already received all of their common endpoints in splitSharedHalf.
  const local=supportIndex([...family.groups.values()],true)
  return {members,cuts,required:0,siblings:local.siblings,other}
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

// Invert an endpoint fan about its shared tip. Each segment or bulge
// becomes a ray from the inverted opposite end in the direction of the
// inward tangent at the tip. Never invert a trim's supporting diameter.
function endpointFan(edges:Source[]) {
  if (edges.length<bundleSize || !edges.some(e=>!e.trim && e.circle)) return
  type Tip=Piece['a']
  const same=(p:Tip,q:Tip)=>p.x===q.x && p.y===q.y
  // Only propose a dominant tip. Every member is checked individually.
  const sample=[edges[0]!,edges[edges.length>>1]!,edges.at(-1)!]
  const tips=sample.flatMap(e=>e.trim ? [] : [e.a,e.b])
  const origin=tips.find(p=>sample.filter(e=>!e.trim && (same(p,e.a) || same(p,e.b))).length>=2)
  if (!origin) return
  type Ray={e:Source;x:bigint;y:bigint;w:bigint;u:bigint;v:bigint;pos:number}
  const cross=(a:Ray,b:Ray)=>a.u*b.v-a.v*b.u
  const rays:Ray[]=[]
  let misses=0
  for (const e of edges) {
    const forward=same(origin,e.a)
    if (e.trim || (!forward && !same(origin,e.b))) {
      if (++misses>16) return
      continue
    }
    const x=forward?e.dx:-e.dx,y=forward?e.dy:-e.dy
    const m=forward?e.m:-e.m,n=e.n,a=n*n-m*m,b=2n*m*n
    rays.push({e,x,y,w:x*x+y*y,u:a*x+b*y,v:a*y-b*x,pos:0})
  }
  if (rays.length<bundleSize || !rays.some(r=>r.e.circle)) return
  // A clockwise normal of the difference of the two extreme tangents
  // has positive dot product with both when their spread is below pi.
  // Verify the proposal on every ray, including wraparound cases.
  let lo=rays[0]!,hi=lo
  for (const r of rays) {
    if (cross(lo,r)<0n) lo=r
    if (cross(hi,r)>0n) hi=r
  }
  const dx=lo===hi?lo.u:hi.v-lo.v,dy=lo===hi?lo.v:lo.u-hi.u
  const start=(r:Ray)=>dx*r.x+dy*r.y
  if (rays.some(r=>dx*r.u+dy*r.v<=0n)) return
  // Sign of the height of a's start above the oriented line of b.
  const side=(a:Ray,b:Ray)=>b.u*(a.y*b.w-b.y*a.w)-b.v*(a.x*b.w-b.x*a.w)
  const order=(a:Ray,b:Ray)=>sign(start(a)*b.w-start(b)*a.w)
  rays.sort((a,b)=>sign(cross(b,a)) || sign(side(a,b)))
  rays.forEach((r,i)=>{ r.pos=i })
  const events=rays.slice().sort((a,b)=>order(b,a))
  const members=new Set(rays.map(r=>r.e))
  const before=new Int32Array(rays.length),after=new Int32Array(rays.length)
  // In reverse deletion order, insert a ray at its start. Its immediate
  // neighbors already extend rightwards. Ordered heights here and ordered
  // slopes at infinity imply ordering throughout the shared domain.
  // A tie is harmless only at BOTH starts with distinct slopes.
  function conflict() {
    let prev=-1
    for (const r of rays) if (members.has(r.e)) {
      before[r.pos]=prev
      if (prev>=0) after[prev]=r.pos
      prev=r.pos
    }
    after[prev]=-1
    function separates(a:Ray,b:Ray,direction:number) {
      const h=sign(side(a,b))
      return h===direction || (!h && !order(a,b) && cross(a,b)!==0n)
    }
    for (const a of events) if (members.has(a.e)) {
      const l=before[a.pos]!,h=after[a.pos]!
      if (l>=0 && !separates(a,rays[l]!,1)) return a.e
      if (h>=0 && !separates(a,rays[h]!,-1)) return a.e
      if (l>=0) after[l]=h
      if (h>=0) before[h]=l
    }
  }
  // A crossing need not invalidate the whole fan. Remove its witness,
  // then recheck every neighbor obligation from scratch. Exceptions use
  // the ordinary index in both directions, including mutual contacts.
  for (;;) {
    const hit=conflict()
    if (!hit) break
    if (++misses>16 || members.size<=bundleSize) return
    members.delete(hit)
  }
  const rest=edges.filter(e=>!members.has(e))
  return {members,siblings:new Map<Source,Source[]>(),cuts:[] as Source[],required:0,
    other:rest.length ? tree(rest) : undefined}
}

// Certify a whole ordered family of trimmed supports after the separate
// motion check. For a trim j, q=P-Cj lies in the common relative box.
// If each adjacent delta R² + 2 q·delta C is nonnegative throughout
// this box, summation gives the same inequality for every i<j. Adding
// |Cj-Ci|² puts P strictly outside disk i unless the centers coincide.
// The opposite sign proves separation in reverse order.
function orderedTrimSupports(edges:Source[]) {
  if (edges.length<bundleSize || edges.some(e=>!e.trim || !e.disk)) return
  const rows=edges.map(e=>({e,x:(e.a.x+e.b.x)/2n,y:e.a.y,r:abs(e.dx)/2n}))
  let left=0n,right=0n,low=0n,high=0n
  for (const [i,{e,x,y}] of rows.entries()) {
    const a=e.box.left-x*trimUnit,b=e.box.right-x*trimUnit
    const c=e.box.low-y*trimUnit,d=e.box.high-y*trimUnit
    left=i?min(left,a):a
    right=i?max(right,b):b
    low=i?min(low,c):c
    high=i?max(high,d):d
  }
  rows.sort((a,b)=>sign(a.x-b.x)||sign(a.y-b.y)||sign(a.r-b.r))
  let forward=true,backward=true
  for (let i=1;i<rows.length;i++) {
    const a=rows[i-1]!,b=rows[i]!,u=b.x-a.x,v=b.y-a.y
    const delta=(b.r-a.r)*(b.r+a.r)*trimUnit
    // Repeated supports are contiguous. Their common endpoints have
    // already been materialized by the same owner's shared half table.
    if (!u && !v && !delta && a.e.trim!.owner!==b.e.trim!.owner) return
    const x0=u*left,x1=u*right,y0=v*low,y1=v*high
    if (delta+2n*(min(x0,x1)+min(y0,y1))<0n) forward=false
    if (delta+2n*(max(x0,x1)+max(y0,y1))>0n) backward=false
    if (!forward && !backward) return
  }
  return {members:new Set(edges),siblings:new Map<Source,Source[]>(),cuts:[] as Source[],required:0,other:undefined}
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
    const separate=orderedTrimSupports(block) ?? endpointFan(block)
    if (separate) { ordered.push(separate); return }
    const mixed=parallelArcs(block)
    // An oblique gap can separate independent interior junctions.
    // Retain that ordering: it determines the native witnesses for
    // their homogeneous coordinates. Endpoints need no such pairing.
    if (mixed && (!mixed.required || !allowProjection)) { ordered.push(mixed); return }
    const bundle=lineBundle(block)
    if (bundle) {
      const order=!mixed && (obliqueStrips(block) ?? orderedLines(block,bundle.lines,bundle.x))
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
    if (mixed) ordered.push(mixed)
    else blocks.push(block)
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
  // In occupied mode checkTrimSupports already certified every event
  // that can affect incidence. Clip on the actual represented geometry.
  if (owner.occupied) return compare(X(index?end:start),X(p))<=0 && compare(X(p),X(index?start:end))<=0
  const left=owner.order(index ? end : start,p)
  const right=owner.order(p,index ? start : end)
  return left<=0 && right<=0
}

type Reservations=ReadonlyMap<Source,readonly (readonly Point[])[]>

// Check both inclusions by occurrence, including across reservation
// blocks. Before replay every delivered cut must be reserved. After
// replay every reservation must be delivered. Never copy planner points
// into the output. An extra native cut in the first attempt is an error.
function checkReservations(edges:Source[],planned:Reservations,after:boolean) {
  if (planned.size!==edges.length) reject('incomplete reservation sources','validation_failed')
  let deficit=false
  for (const e of edges) {
    const blocks=planned.get(e)
    if (!blocks) reject('incomplete reservation sources','validation_failed')
    const actual=e.cuts.length===2 ? e.cuts.slice().sort(auditCmp) : e.cuts
    let i=0,previous:Point|undefined
    for (const block of blocks) for (const p of block) {
      if (previous && auditCmp(previous,p)>=0) reject('unordered reserved cuts','validation_failed')
      previous=p
      if (after) while (i<actual.length && auditCmp(actual[i]!,p)<0) i++
      const order=i<actual.length ? auditCmp(actual[i]!,p) : 1
      if (order===0) i++
      else if (after || order<0) reject('incomplete reserved cuts','validation_failed')
      else deficit=true
    }
    if (!after && i!==actual.length) reject('incomplete reserved cuts','validation_failed')
  }
  if (!after && !deficit) reject('unconfirmed reservation deficit','validation_failed')
}

// Recovery deliberately ignores trim boxes, hubs and pair predicates.
// The whole chord plus outward-rounded sagitta encloses even a major
// arc. Closed boxes retain endpoint contacts and exact tangencies.
function completePartition(edges:Source[],emit:(a:Source,b:Source)=>void) {
  const rows=edges.map((e,id)=>({...bounds(e),size:1,id}))
  if (rows.length<2) return
  const root=buildAuditTree(rows.slice())
  function visit(a:AuditLeaf,b:AuditNode) {
    if (a.left>b.right || b.left>a.right || a.low>b.high || b.low>a.high) return
    if ('children' in b) {
      visit(a,b.children[0])
      visit(a,b.children[1])
    } else if (a.id>b.id) emit(edges[a.id]!,edges[b.id]!)
  }
  for (const row of rows) visit(row,root)
}

function partition(edges: Source[],index: Tree,exponent: number,run: (request: unknown)=>unknown,simple: boolean,open=false,copies?:Copies,spanLimit=arrangementSpanLimit,recount?:()=>void,complete=false,attempt?:ContactAttempt) {
  const ends=(e: Source)=>e.trim ? [e.trim.start,e.trim.end] : [at(e.a),at(e.b)]
  // Closed spans are consumed into compact incidence arrays. Networks
  // retain both directed face walks and the individual source uses.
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
  const {blocks,ordered}=complete ? {blocks:[],ordered:[]} : open && !simple ? networkBlocks(edges,bridges) : {blocks:simple?[]:[edges],ordered:[]}
  const hubs=[...blocks.map(block=>lineJunction(block,open)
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
  if (complete) {
    completePartition(edges,(e,f)=>{
      batch.push([e,f])
      if (batch.length===256) consume()
    })
  } else for (const e of edges) {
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
          plan=cutPlanner(edges,spans,simple,ends,active,spanLimit)
        }
      }
    }
  }
  if (batch.length) consume()
  if (complete || plan || spans>Math.min(16384,spanLimit) || copies?.size || recount) compact()
  const missing=plan?.verify()
  if (missing) {
    if (!attempt || complete || !open || simple) reject('incomplete reserved cuts','validation_failed')
    checkReservations(edges,missing,false)
    attempt.reserved=missing
    attempt.uses=spans
    if (copies) for (const [source,list] of copies) attempt.uses+=(source.cuts.length-1)*list.length
    const failure=new KJValidationError('Algebraic Boolean refused: incomplete reserved cuts',
      {status:'refused',code:'validation_failed',reason:'incomplete reserved cuts'})
    attempt.failure=failure
    throw failure
  }
  // Charge a repeated support once per use, after deduplicating cuts
  // shared by several contacts and before allocating graph vertices.
  if (copies?.size) {
    let expanded=spans
    for (const [source,list] of copies) {
      expanded+=(source.cuts.length-1)*list.length
      if (expanded>spanLimit) reject('subdivision budget','unsupported_geometry')
    }
  }
  recount?.()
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
    // Avoid retaining the spare growth capacity of many small cycles.
    walks.push(walk.length<16?walk.slice():walk)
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
    // A strict probe alone cannot detect a search that skips a column.
    // Verify monotonicity once and the duplicate-run boundary per query.
    for (let i=1;i<xs.length;i++) if (auditCompare(xs[i-1]!,xs[i]!)>0)
      reject('unordered section events','validation_failed')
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
        if (!last || auditCompare(last,left)) {
          let lo=0,hi=xs.length
          while (lo<hi) {
            const mid=(lo+hi)>>>1
            if (compare(xs[mid]!,left)<=0) lo=mid+1
            else hi=mid
          }
          if (lo===xs.length) reject('missing left slab','validation_failed')
          if (!lo || auditCompare(xs[lo-1]!,left)) reject('nonadjacent left slab','validation_failed')
          q=auditBetween(left,xs[lo]!)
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
      if (lo===xs.length || auditCompare(xs[lo]!,right)) reject('nonadjacent right slab','validation_failed')
      const x=xs[lo-1]!
      const q=auditBetween(x,right)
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
  angles.resolveJoint(points,upper)
  let retry=false
  for (let i=1;i<points.length;i++) {
    try {
      if (angles.order(points[i-1]!,points[i]!)>=0) reject('non-increasing angular cuts','validation_failed')
    } catch (error) {
      if (!(error instanceof RefineAngle)) throw error
      requestPrecision(requested,error,retry)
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

// Test the finite span, including major arcs. In parameter t in [0,1]
// the signed circle power has positive denominator n²+m²(1-2t)² and
// numerator W F(1-t)² + 2 B t(1-t) + W G t². Equality retains tangency.
function reachesGridCircle(f:Piece,x:bigint,y:bigint,rr:bigint) {
  const u=f.a.x-x,v=f.a.y-y,s=f.b.x-x,t=f.b.y-y
  const F=u*u+v*v-rr,G=s*s+t*t-rr
  if (!F || !G || (F<0n)!==(G<0n)) return true
  const {m,n}=f
  const M=m*m,N=n*n,W=M+N
  const B=(N-M)*(u*s+v*t-rr)+2n*m*n*(u*t-v*s)
  return (B<0n)!==(F<0n) && B*B>=W*W*F*G
}

// Freeze world-grid bounds before constructing trims. A fixed event
// constrains the open gap only once, regardless of its multiplicity.
// Originals and their orientation still participate in subdivision.
function gridEventIndex(inputs:Source[][]) {
  const disks:Source[]=[],spans:Source[]=[]
  const seen=new Set<string>()
  for (const list of inputs) for (const f of list) {
    if (!f.disk) {
      spans.push({...f,box:bounds(f)})
      continue
    }
    if (f.index!==0) continue
    const {a,b}=f,key=[a.x,b.x,a.y].join(',')
    if (seen.has(key)) continue
    seen.add(key)
    const radius=f.dx/2n
    disks.push({...f,box:{left:a.x,right:b.x,low:a.y-radius,high:a.y+radius}})
  }
  // Keep disk-only nodes for the strict nesting test even in mixed drawings.
  const roots=[disks,spans].filter(rows=>rows.length).map(rows=>tree(rows))
  return (host:Source)=>{
    const x=(host.a.x+host.b.x)/2n,y=host.a.y,r=host.dx/2n,rr=r*r
    const events:Point[]=[]
    function visit(node:Tree) {
      // Exact minimum and maximum squared distances to a closed box.
      const dx=max(0n,max(node.left-x,x-node.right)),dy=max(0n,max(node.low-y,y-node.high))
      if (dx*dx+dy*dy>rr) return
      const ux=max(x-node.left,node.right-x),uy=max(y-node.low,node.high-y)
      if (ux*ux+uy*uy<rr) return
      if ('children' in node) {
        if (node.disks && strictlyNested(host,node.disks)) return
        for (const child of node.children) visit(child)
        return
      }
      const f=node.leaf
      if (f.disk) {
        const s=f.dx/2n,dx=f.a.x+s-x,dy=f.a.y-y,d=dx*dx+dy*dy
        if (!d || d<(r-s)*(r-s) || d>(r+s)*(r+s)) return
      } else if (!reachesGridCircle(f,x,y,rr)) return
      const hits=intersections(host,f)
      if (!hits) {
        if (!f.disk) events.push(at(f.a),at(f.b))
      } else for (const p of hits) if (f.disk || covers(f,p)) events.push(p)
    }
    for (const root of roots) visit(root)
    return events
  }
}

// Each supporting circle has its own phase table and precision. The
// full diameter is on the lifted integer grid, even if its binary64
// endpoints would both round to the same world coordinate.
function angularFamily(ids: number[],curves: readonly KJNetworkSource[],inputs: Source[][],
    rows: Source[][],requested:TipRequests) {
  const id=ids[0]!, diameter=inputs[id]![0]!
  const {a,b}=diameter
  let ranks:ReadonlyMap<string,number>|undefined
  for (;;) {
    const angles=new AngularCuts(id,96,(a.x+b.x)/2n,a.y,(b.x-a.x)/2n,requested.get(id),requested.limit,requested.compact,ranks,requested.obstacles?.get(id),requested.occupied,
      requested.limit===96 && !requested.compact && requested.plan!==undefined && !requested.plan.narrowDyadic,requested.plan?.adjacent,requested.plan?.grid)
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
      if (angles.grid) {
        const events=requested.gridEvents??=gridEventIndex(inputs)
        angles.schedule(events(diameter))
      }
      const plan=angles.axisRanks()
      if (plan) {
        if (ranks) reject('repeated angular rank plan','validation_failed')
        ranks=plan
        if (!angles.applyAxisRanks(plan)) continue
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
type TipRequests = Map<number,Map<string,number>> & {
  gridEvents?:(host:Source)=>Point[]
  readonly limit:number;readonly compact:boolean;readonly occupied?:boolean;readonly plan?:ContactPlan
  obstacles?:Map<number,Map<string,NonNullable<RefineAngle['obstacle']>>>
}
// Only a scan of an already superseded graph can repeat a request.
// Every primary retry must increase a bounded per-phase coordinate.
function requestPrecision(requested: TipRequests,error: RefineAngle,replay=false) {
  const plan=requested.plan
  if (plan && error instanceof CoupledRefinement) {
    plan.coupled=true
    if (plan.repair) {
      plan.participants.add(error.group)
      plan.participants.add(error.alternate.group)
      // An owner whose neighbour was released later can now have a
      // different feasible placement. Try that owner before reinstating
      // the most recently dropped constraint on the same pair.
      const first=plan.released.get(error.group),second=plan.released.get(error.alternate.group)
      if (first!==undefined && (second===undefined || second<first)) error=error.alternate
    } else if (!plan.batch) {
      const i=plan.depth++
      plan.choices[i]??=false
      // Prefer the owner with fewer constrained phases. Replaying a
      // prefix recreates the same table before reading this decision.
      // A true bit always selects the other child, even on a tie.
      const primary=requested.obstacles?.get(error.group)?.size??0
      const alternate=requested.obstacles?.get(error.alternate.group)?.size??0
      const preferAlternate=primary>alternate
      if (plan.choices[i]!==preferAlternate) error=error.alternate
    }
  }
  if (!Number.isSafeInteger(error.bits) || error.bits<=0 || error.bits>requested.limit)
    reject('invalid angular precision','validation_failed')
  if (error.bits>=requested.limit) {
    if (error.obstacle && error.phase!==undefined && (requested.compact || plan?.adjacent)) {
      // An incidence replay on the old graph can reach the same phase
      // again. Keep the original event until the next full construction.
      const groups=requested.obstacles??=new Map()
      let events=groups.get(error.group)
      if (!events) groups.set(error.group,events=new Map())
      const key=error.phase.toString(16)
      const old=events.get(key)
      const extra=error.obstacle.extra?.length??0
      if (extra>=contactCapacity(requested.limit)) reject('angular obstacle count','validation_failed')
      if (old && extra<=(old.extra?.length??0)) {
        if (replay) return
        reject('stalled angular obstacle','validation_failed')
      }
      events.set(key,error.obstacle)
      return true
    }
    reject('angular endpoint isolation budget','precision_exhausted')
  }
  if (error.phase===undefined) reject('missing angular phase','validation_failed')
  let phases=requested.get(error.group)
  if (!phases) requested.set(error.group,phases=new Map())
  const key=error.phase.toString(16)
  const next=error.bits*2
  if (next>requested.limit) reject('invalid angular precision step','validation_failed')
  if (next<=(phases.get(key)??0)) {
    if (replay) return
    reject('stalled angular precision','validation_failed')
  }
  phases.set(key,next)
  return true
}

// Once both owners have discarded their temporary obstacles, imposing
// either side again can conflict with a newly visible fixed contact.
// Resolve the one-sided requests first. Independent unresolved pairs
// can still advance together, with at most one choice per owner.
function repairContacts(all:Source[],unique:Source[],requested:TipRequests,primary:CoupledRefinement,
    groups:Map<string,number[]>,curves:readonly KJNetworkSource[],inputs:Source[][]) {
  const taken=new Set<number>(),changed=new Set<number>(),pairs:CoupledRefinement[]=[]
  function defer(a:RefineAngle,b:RefineAngle) {
    if (taken.has(a.group) || taken.has(b.group)) return
    taken.add(a.group)
    taken.add(b.group)
    pairs.push(new CoupledRefinement(a,b))
  }
  defer(primary,primary.alternate)
  checkTrimSupports(all,requested,unique,{defer,changed})
  const byId=new Map<number,number[]>()
  for (const ids of groups.values()) byId.set(ids[0]!,ids)
  // Test one local constraint in isolation. Neither the prospective
  // owners nor their trial-local cuts and request maps can escape.
  const scratch:Source[][]=[]
  for (const pair of pairs) {
    if (changed.has(pair.group) || changed.has(pair.alternate.group)) continue
    const a=new RefineAngle(pair.group,pair.bits,pair.phase,pair.obstacle),b=pair.alternate
    const ranks=requested.plan!.released
    const [candidate,other]=ranks.get(a.group)!<ranks.get(b.group)! ? [a,b] as const : [b,a] as const
    const id=candidate.group
    const probe:TipRequests=Object.assign(new Map<number,Map<string,number>>(),{
      limit:requested.limit,compact:requested.compact,occupied:true
    })
    probe.set(id,new Map(requested.get(id)))
    probe.obstacles=new Map([[id,new Map(requested.obstacles?.get(id))]])
    try {
      requestPrecision(probe,candidate)
      angularFamily(byId.get(id)!,curves,inputs,scratch,probe)
    } catch (error) {
      if (!exhaustedContact(error)) throw error
      requestPrecision(requested,other)
      continue
    }
    requestPrecision(requested,candidate)
  }
}

/** Exhaustive contact replay on the original directed spans, before copy
 * elimination. This checks the subdivision, not the face embedding. */
export type KJNetworkContactAudit = {
  readonly spans:number
  /** Support pairs explicitly solved after any exact reductions. */
  readonly pairs:number
  readonly uses:number
} & ({readonly method:'all-pairs'} | {
  readonly method:'indexed-pairs'
  readonly separatedPairs:number
  readonly equivalentPairs:number
} | {
  readonly method:'atom-sweep'
  readonly branchPairs:number
  readonly branches:number
  readonly verticals:number
  readonly columns:number
  readonly tipTests:number
})

const directAuditLimit=128
const contactPairBudget=1_048_576
type AuditLeaf=Box & {id:number;size:number}
type AuditNode=AuditLeaf | (Box & {size:number;children:[AuditNode,AuditNode]})

// Keep audit ordering independent of the builder's scalar comparisons.
const auditCmp=(a:Point,b:Point)=>{
  // Keep replay independent of construction. Cross products also
  // handle equal rational coordinates with different homogeneous scales.
  if (a.r===0n && b.r===0n && a.w>0n && b.w>0n)
    return auditSign(a.x*b.w-b.x*a.w) || auditSign(a.y*b.w-b.y*a.w)
  return auditCompare(X(a),X(b)) || auditCompare(Y(a),Y(b))
}
function auditActive(e:Source,p:Point) {
  if (!auditCovers(e,p)) return false
  if (!e.trim) return true
  const {owner,start,end,index}=e.trim
  if (owner.occupied) return auditCompare(X(index?end:start),X(p))<=0 && auditCompare(X(p),X(index?start:end))<=0
  const left=owner.order(index?end:start,p,auditCompare)
  const right=owner.order(p,index?start:end,auditCompare)
  return left<=0 && right<=0
}

// Build fresh conservative boxes on the original lifted integer lattice.
// The contact checker never consumes the candidate tree or its trim bounds.
function auditBox(e:Source):Box {
  const {a,b,m,n,circle}=e
  const left=min(a.x,b.x),right=max(a.x,b.x),low=min(a.y,b.y),high=max(a.y,b.y)
  if (!circle) return {left,right,low,high}
  if (abs(m)<n) {
    // The circular segment is in the convex hull of its rational
    // quadratic Bezier controls. All weights are positive for |k|<1.
    // Middle control = chord midpoint + (dy,-dx) * k/(1-k^2).
    const q=n*n-m*m,d=2n*q
    const x=(a.x+b.x)*q+2n*m*n*e.dy,y=(a.y+b.y)*q-2n*m*n*e.dx
    // The middle control escapes to infinity near a semicircle. In
    // chord coordinates the signed normal displacement is between
    // zero and m/(2n) times (dy,-dx). Intersect both closed boxes.
    const sx=m*e.dy,sy=-m*e.dx,h=2n*n
    return {
      left:max(min(left,floorQuotient(x,d)),left+floorQuotient(min(0n,sx),h)),
      right:min(max(right,-floorQuotient(-x,d)),right-floorQuotient(min(0n,-sx),h)),
      low:max(min(low,floorQuotient(y,d)),low+floorQuotient(min(0n,sy),h)),
      high:min(max(high,-floorQuotient(-y,d)),high-floorQuotient(min(0n,-sy),h))
    }
  }
  // For major arcs and trimmed halves enclose the entire supporting
  // circle. No angular approximation or trigonometric call is needed.
  const {x,y,w,rr}=circle,r=floorRoot(rr)+1n
  return {left:floorQuotient(x-r,w),right:-floorQuotient(-x-r,w),
    low:floorQuotient(y-r,w),high:-floorQuotient(-y-r,w)}
}

function buildAuditTree(rows:AuditLeaf[]):AuditNode {
  if (rows.length===1) return rows[0]!
  let {left,right,low,high}=rows[0]!,size=0
  for (const r of rows) {
    left=min(left,r.left); right=max(right,r.right)
    low=min(low,r.low); high=max(high,r.high)
    size+=r.size
  }
  const x=right-left>=high-low
  rows.sort((a,b)=>sign(x?a.left+a.right-b.left-b.right:a.low+a.high-b.low-b.high))
  const k=rows.length>>>1
  return {left,right,low,high,size,children:[buildAuditTree(rows.slice(0,k)),buildAuditTree(rows.slice(k))]}
}

// A diagonal node contains all unordered pairs within it. Its disjoint
// children partition them into two diagonals and one Cartesian product.
// Off the diagonal split just one side, never both in opposite orders.
function indexedAudit(all:Source[],cuts:Set<number>[],visit:(i:number,j:number)=>Point[]|undefined,locate:(p:Point)=>number,
    junction:(lines:AuditLeaf[])=>Point|undefined) {
  const groups=new Map<string,AuditLeaf>(),copyOf=new Map<number,number>()
  let equivalentPairs=0,separatedPairs=0
  for (const [id,e] of all.entries()) {
    const {a,b,m,n,trim}=e
    // Compare original directed geometry, not projected endpoint IDs.
    // Reversed copies share the same set of cuts, but not their order.
    const flip=a.x>b.x || (a.x===b.x && a.y>b.y)
    const [p,q]=flip?[b,a]:[a,b]
    const data=[p.x,p.y,q.x,q.y,flip?-m:m,n]
    if (trim) data.push(flip?trim.toPhase:trim.fromPhase,flip?trim.fromPhase:trim.toPhase)
    const key=data.join('/')
    const group=groups.get(key)
    if (group) {
      const set=cuts[group.id]!
      if (set.size!==2 || [...cuts[id]!].some(point=>!set.has(point)))
        reject('inconsistent duplicate endpoints','validation_failed')
      equivalentPairs+=group.size++
      copyOf.set(id,group.id)
    } else groups.set(key,{...auditBox(e),id,size:1})
  }
  function cross(a:AuditNode,b:AuditNode):void {
    if (a.right<b.left || b.right<a.left || a.high<b.low || b.high<a.low) {
      separatedPairs+=a.size*b.size
      return
    }
    if ('children' in a && (!('children' in b) || a.size>=b.size)) {
      cross(a.children[0],b)
      cross(a.children[1],b)
    } else if ('children' in b) {
      cross(a,b.children[0])
      cross(a,b.children[1])
    } else if ('id' in a) {
      visit(a.id,b.id)
      equivalentPairs+=a.size*b.size-1
    } else reject('invalid audit partition','validation_failed')
  }
  function diagonal(a:AuditNode):void {
    if ('children' in a) {
      const [l,r]=a.children
      diagonal(l)
      diagonal(r)
      cross(l,r)
    }
  }
  // Equal-direction lines are disjoint unless their signed offsets
  // agree. Concentric supports are disjoint unless their radii agree.
  // Neither case needs a tolerance or a normalized binary64 normal.
  function classes(rows:AuditLeaf[],order:(a:AuditLeaf,b:AuditLeaf)=>number) {
    rows.sort(order)
    let previous=0,crossPairs=0
    for (let i=0;i<rows.length;) {
      let j=i+1
      while (j<rows.length && !order(rows[i]!,rows[j]!)) j++
      const bucket=rows.slice(i,j)
      // When the whole radius class consists of angular trims on the
      // same circle, x is monotone per horizontal half. Use exact ranks
      // of the realized endpoints, never rounded world coordinates.
      // Opposite halves can meet only at a diameter endpoint.
      let group:AuditNode
      if (bucket.length>directAuditLimit && bucket.every(r=>all[r.id]!.trim)) {
        const tips=bucket.flatMap(r=>{
          const t=all[r.id]!.trim!
          return [t.start,t.end]
        }).sort((a,b)=>auditCompare(X(a),X(b)))
        const rank=new Map<Point,bigint>()
        let value=0n
        for (const [k,p] of tips.entries()) {
          if (k && auditCompare(X(tips[k-1]!),X(p))) value++
          rank.set(p,value)
        }
        group=buildAuditTree(bucket.map(({id,size})=>{
          const t=all[id]!.trim!,a=rank.get(t.start)!,b=rank.get(t.end)!
          return {id,size,left:min(a,b),right:max(a,b),low:0n,high:0n}
        }))
      } else group=buildAuditTree(bucket)
      crossPairs+=previous*group.size
      previous+=group.size
      diagonal(group)
      i=j
    }
    return crossPairs
  }
  // A strict gap in the union of closed projections certifies every
  // cross pair at once. Apply this before detecting coherent families
  // so that a distant drawing cannot hide a local pencil or fan.
  function split(rows:AuditLeaf[],y:boolean) {
    const lo=y?'low':'left',hi=y?'high':'right'
    rows.sort((a,b)=>auditSign(a[lo]-b[lo]))
    const chunks:AuditLeaf[][]=[]
    let end:bigint|undefined,previous=0,weight=0
    for (const r of rows) {
      if (end===undefined || end<r[lo]) {
        chunks.push([])
        previous+=weight
        weight=0
        end=r[hi]
      }
      if (end<r[hi]) end=r[hi]
      separatedPairs+=previous*r.size
      weight+=r.size
      chunks.at(-1)!.push(r)
    }
    return chunks
  }
  const rows=[...groups.values()]
  const chunks=rows.length>directAuditLimit
    ? split(rows,false).flatMap(chunk=>chunk.length>directAuditLimit?split(chunk,true):[chunk])
    : [rows]
  for (const leaves of chunks) {
    if (leaves.length<2) continue
    const disks=leaves.filter(r=>all[r.id]!.circle)
    const lines=leaves.filter(r=>!all[r.id]!.circle)
    function radiusOrder(a:AuditLeaf,b:AuditLeaf) {
      const p=all[a.id]!.circle!,q=all[b.id]!.circle!
      return auditSign(p.rr*q.w*q.w-q.rr*p.w*p.w)
    }
    function nestedSupports() {
      disks.sort(radiusOrder)
      for (let i=1;i<disks.length;i++) {
        const p=all[disks[i-1]!.id]!.circle!,q=all[disks[i]!.id]!.circle!
        const x=p.x*q.w-q.x*p.w,y=p.y*q.w-q.y*p.w
        const a=p.rr*q.w*q.w,b=q.rr*p.w*p.w
        if (!x && !y && a===b) continue
        // Strict nesting is transitive. With a<=b the smaller disk
        // lies strictly inside iff b-a-d > 2*sqrt(a*d), d=distance².
        // Equality is a real internal tangent and must be visited.
        const d=x*x+y*y,t=b-a-d
        if (t<=0n || t*t<=4n*a*d) return false
      }
      return true
    }
    // With the quadratic coefficient normalized to one, a circle has
    // equation X²+Y²-2(x/w)X-2(y/w)Y+c/w=0. A line in the coefficient
    // triple space is a pencil. Any two distinct members span exactly
    // the same equations, including their common zero set.
    function pencil() {
      if (disks.length<=directAuditLimit) return
      const support=(r:AuditLeaf)=>all[r.id]!.circle!
      function difference(a:AuditLeaf,b:AuditLeaf) {
        const p=support(a),q=support(b)
        return [p.x*q.w-q.x*p.w,p.y*q.w-q.y*p.w,p.c*q.w-q.c*p.w] as const
      }
      // A few seeds are only hints. Every member is checked, and
      // outliers retain both their own diagonal and all cross products.
      for (const pos of [0,disks.length>>1,disks.length-1]) {
        const a=disks[pos]!
        let b:AuditLeaf|undefined
        for (let j=1;j<disks.length;j++) {
          const candidate=disks[(pos+j)%disks.length]!
          const [x,y]=difference(a,candidate)
          if (x || y) { b=candidate; break }
        }
        if (!b) return
        const [x,y,z]=difference(a,b)
        const members:AuditLeaf[]=[],rest:AuditLeaf[]=[]
        for (const row of disks) {
          const [u,v,t]=difference(a,row)
          if (x*v===y*u && x*t===z*u && y*t===z*v) members.push(row)
          else rest.push(row)
        }
        if (members.length<=directAuditLimit || members.length*2<disks.length) continue
        const roots=visit(a.id,b.id)
        if (!roots) reject('coincident pencil seeds','validation_failed')
        function order(l:AuditLeaf,r:AuditLeaf) {
          const [u,v]=difference(l,r)
          return auditSign(x?u:v)
        }
        // A common root is a cut only when two distinct supports
        // actually reach it on their finite, possibly trimmed spans.
        // The common roots also constrain moving endpoints against the
        // entire opposing ARC support, even without an occupied contact.
        const firstOwner=members.find(r=>all[r.id]!.trim)
        const fullOrder=firstOwner && members.some(r=>all[r.id]!.trim && order(r,firstOwner))
        for (const p of roots) {
          const base=members.filter(r=>auditCovers(all[r.id]!,p))
          if (!base.some(r=>order(r,base[0]!))) {
            if (fullOrder) for (const r of base) if (all[r.id]!.trim) auditActive(all[r.id]!,p)
            continue
          }
          const incident=base.filter(r=>auditActive(all[r.id]!,p))
          if (!incident.some(r=>order(r,incident[0]!))) continue
          const id=locate(p)
          for (const r of incident) cuts[r.id]!.add(id)
        }
        const between=classes(members,order)
        equivalentPairs+=between-1
        if (rest.length) {
          const other=buildAuditTree(rest)
          diagonal(other)
          cross(buildAuditTree(members),other)
        }
        return {members,rest,pole:roots.length===1?roots[0]:undefined}
      }
    }
    const nested=disks.length>0 && nestedSupports()
    const family=disks.length && !nested ? pencil() : undefined
    if (disks.length && !family) {
      if (nested) {
        // classes() also visits within-class products, updating the same
        // counter. Read that counter only after the traversal returns.
        const between=classes(disks,radiusOrder)
        separatedPairs+=between
      } else diagonal(buildAuditTree(disks))
    }
    if (lines.length) {
      const {dx,dy}=all[lines[0]!.id]!
      if (lines.every(r=>dx*all[r.id]!.dy===dy*all[r.id]!.dx)) {
        const between=classes(lines,(a,b)=>{
          const p=all[a.id]!.a,q=all[b.id]!.a
          return auditSign(dx*(p.y-q.y)-dy*(p.x-q.x))
        })
        separatedPairs+=between
      } else if (lines.length>directAuditLimit) {
        // A high-degree vertex is a hint, never an incidence oracle.
        // Recheck every segment against the candidate in exact arithmetic.
        // A missing hint merely falls back to the ordinary product tree.
        const p=junction(lines)
        const fan:AuditLeaf[]=[],other:AuditLeaf[]=[]
        for (const r of lines) {
          const s=all[r.id]!
          const on=p && !auditRadical((p.x-p.w*s.a.x)*s.dy-(p.y-p.w*s.a.y)*s.dx,
            p.u*s.dy-p.v*s.dx,p.r) && auditCovers(s,p)
          ;(on?fan:other).push(r)
        }
        const first=fan.length>directAuditLimit ? all[fan[0]!.id] : undefined
        const second=first && fan.find(r=>first.dx*all[r.id]!.dy!==first.dy*all[r.id]!.dx)
        if (p && second) {
          // Nonparallel supports intersect only at p. Collinear overlaps,
          // outliers and their cross products still need a full replay.
          visit(fan[0]!.id,second.id)
          const point=locate(p)
          for (const r of fan) cuts[r.id]!.add(point)
          const reduced=classes(fan,(a,b)=>{
            const u=all[a.id]!,v=all[b.id]!
            const forward=(s:Source)=>s.dx>0n || (!s.dx && s.dy>0n)
            return auditSign((u.dx*v.dy-u.dy*v.dx)*(forward(u)===forward(v)?1n:-1n))
          })
          equivalentPairs+=reduced-1
          if (other.length) {
            const rest=buildAuditTree(other)
            diagonal(rest)
            cross(buildAuditTree(fan),rest)
          }
        } else {
          // Use a fresh frame for the line-only diagonal. Coordinates
          // along and perpendicular to a nonzero representative segment
          // are linear and invertible, including for vertical bundles.
          const oriented=lines.map(({id,size})=>{
            const {a,b}=all[id]!
            const u=dx*a.x+dy*a.y,v=dx*b.x+dy*b.y
            const l=dx*a.y-dy*a.x,h=dx*b.y-dy*b.x
            return {id,size,left:min(u,v),right:max(u,v),low:min(l,h),high:max(l,h)}
          })
          diagonal(buildAuditTree(oriented))
        }
      } else diagonal(buildAuditTree(lines))
      const pole=family?.pole
      if (family && pole && !pole.r && lines.length>directAuditLimit) {
        // All centers in a tangent pencil are collinear with its pole.
        // For each side, a ray from the pole going away from the centers
        // has strictly positive circle power for all t>0. Its only
        // possible contact is its endpoint, already a line cut.
        if (family.rest.length) cross(buildAuditTree(lines),buildAuditTree(family.rest))
        const normal=(r:AuditLeaf)=>{
          const c=all[r.id]!.circle!
          return {x:c.x*pole.w-pole.x*c.w,y:c.y*pole.w-pole.y*c.w}
        }
        const ref=normal(family.members[0]!)
        for (const side of [1n,-1n]) {
          const rings=family.members.filter(r=>{
            const {x,y}=normal(r)
            return (x*ref.x+y*ref.y)*side>0n
          })
          if (!rings.length) continue
          const rest:AuditLeaf[]=[]
          let reduced=0
          for (const r of lines) {
            const {a,b,dx,dy}=all[r.id]!
            const atPole=(p:Piece['a'])=>p.x*pole.w===pole.x && p.y*pole.w===pole.y
            const dot=(dx*ref.x+dy*ref.y)*side
            if ((atPole(a) && dot<=0n) || (atPole(b) && dot>=0n)) reduced+=r.size
            else rest.push(r)
          }
          if (reduced) {
            const id=locate(pole)
            for (const r of rings) {
              equivalentPairs+=reduced*r.size
              if (auditActive(all[r.id]!,pole)) cuts[r.id]!.add(id)
            }
          }
          if (rest.length) cross(buildAuditTree(rest),buildAuditTree(rings))
        }
      } else if (disks.length) cross(buildAuditTree(lines),buildAuditTree(disks))
    }
  }
  for (const [i,j] of copyOf) cuts[i]=cuts[j]!
  return {method:'indexed-pairs' as const,separatedPairs,equivalentPairs}
}

// Audit nodes have integer bounds. For overlap against a moving tip,
// round the lower threshold UP and the upper threshold DOWN: an integer
// node maximum must reach ceil(low), its minimum must not exceed floor(high).
// A sub-unit interval can contain no integer at all. The two inequalities
// still characterize overlap, so never discard a range with left > right.
function motionRange(p:Point,r:bigint,bits:number):Box {
  if (p.w<=0n || p.u || p.v || p.r) reject('invalid moving proxy','validation_failed')
  const scale=1n<<BigInt(bits-3),den=p.w*scale,pad=r*p.w
  const x=p.x*scale,y=p.y*scale
  const down=(n:bigint)=>n>=0n ? n/den : (n-den+1n)/den
  return {left:-down(pad-x),right:down(x+pad),low:-down(pad-y),high:down(y+pad)}
}

// A second index for the motion audit. Keep the original integer-box
// traversal. For circular opponents, also bound the power of the tip
// using the horizontal and vertical diameters of the supporting circle.
// Outward rounding at this scale can only keep extra candidates.
const motionUnit=1n<<192n
type Extent={a0:bigint;a1:bigint;b0:bigint;b1:bigint;c0:bigint;c1:bigint}
type DiameterBounds={x:Extent;y:Extent}

function motionDiameters(index:AuditNode,all:Source[]) {
  const table=new Map<AuditNode,DiameterBounds>()
  function combine(l:Extent,r:Extent):Extent {
    return {a0:min(l.a0,r.a0),a1:max(l.a1,r.a1),b0:min(l.b0,r.b0),b1:max(l.b1,r.b1),
      c0:min(l.c0,r.c0),c1:max(l.c1,r.c1)}
  }
  function collect(node:AuditNode):DiameterBounds|undefined {
    let bounds:DiameterBounds
    if ('children' in node) {
      const a=collect(node.children[0]),b=collect(node.children[1])
      if (!a || !b) return
      bounds={x:combine(a.x,b.x),y:combine(a.y,b.y)}
    } else {
      const circle=all[node.id]!.circle
      if (!circle) return
      const {x,y,w,rr}=circle
      // Round the two poles on the cap grid. Rounding the center or
      // radius to whole drawing units first can hide an entire gap.
      const squared=rr*motionUnit*motionUnit
      const lo=floorRoot(squared),hi=lo*lo===squared ? lo : lo+1n
      const floor=(v:bigint)=>floorQuotient(v,w)
      const ceil=(v:bigint)=>-floor(-v)
      const axis=(u:bigint,v:bigint)=>({
        a0:floor(u-hi),a1:ceil(u-lo),b0:floor(u+lo),b1:ceil(u+hi),c0:floor(v),c1:ceil(v)
      })
      const X=x*motionUnit,Y=y*motionUnit
      bounds={x:axis(X,Y),y:axis(Y,X)}
    }
    table.set(node,bounds)
    return bounds
  }
  collect(index)
  return table
}

// The chord's normal component has length |chord|²/(2R). The
// tangential component is no longer than the chord. Use the full
// displacement bound R/S, independent of the builder's x interval.
function motionCap(p:Point,s:Source,bits:number):Box {
  const R=abs(s.dx)/2n,S=1n<<BigInt(bits-3)
  const x=p.x-(s.a.x+s.b.x)/2n*p.w,y=p.y-s.a.y*p.w
  const den=2n*S*S*p.w
  const dx=2n*S*abs(y)+R*p.w,dy=2n*S*abs(x)+R*p.w
  const u=2n*S*S*p.x,v=2n*S*S*p.y
  const down=(n:bigint)=>floorQuotient(n*motionUnit,den)
  return {left:down(u-dx),right:-down(-u-dx),low:down(v-dy),high:-down(-v-dy)}
}

// On [A,B] the identity (x-A)(B-x)=(y-C)^2 holds at every contact.
// All four factors in the product bounds are nonnegative. Test both
// directions and retain equality, including tangencies and coincidences.
function meetsDiameter(d:Extent,l:bigint,h:bigint,u:bigint,v:bigint) {
  if (h<d.a0 || l>d.b1) return false
  const far=max(v-d.c0,d.c1-u),near=max(0n,max(u-d.c1,d.c0-v))
  return (h-d.a0)*(d.b1-l)>=near*near && max(0n,l-d.a1)*max(0n,d.b0-h)<=far*far
}

// Only angular sources have integral horizontal diameters by construction.
// A common directed extremum fixes the tangent line. Distinct supporting
// circles then meet only there. Bits in order are west, east, south, north.
type AuditPole={x:bigint;y:bigint;r:bigint;mask:number}
function auditPole(s:Source):AuditPole {
  return {x:(s.a.x+s.b.x)/2n,y:s.a.y,r:abs(s.dx)/2n,mask:15}
}

function sharedPoles(a:AuditPole,b:AuditPole) {
  let mask=a.mask & b.mask
  if (a.y!==b.y) mask&=12
  if (a.x!==b.x) mask&=3
  if ((mask&1) && a.x-a.r!==b.x-b.r) mask&=14
  if ((mask&2) && a.x+a.r!==b.x+b.r) mask&=13
  if ((mask&4) && a.y-a.r!==b.y-b.r) mask&=11
  if ((mask&8) && a.y+a.r!==b.y+b.r) mask&=7
  return mask
}

function sweepPoles(index:AuditNode,all:Source[]) {
  const table=new Map<AuditNode,AuditPole>()
  // A query can meet its own circle in another subtree. Check owner
  // uniqueness across the whole input before skipping any such pair.
  const owners=new Map<string,AngularCuts>()
  let occupied:boolean|undefined
  for (const s of all) if (s.trim) {
    const {owner}=s.trim
    if (occupied!==undefined && occupied!==owner.occupied) return table
    occupied=owner.occupied
    const {x,y,r}=auditPole(s)
    const key=x.toString(16)+','+y.toString(16)+','+r.toString(16)
    const prior=owners.get(key)
    if (prior && prior!==owner) return table
    owners.set(key,owner)
  }
  function collect(node:AuditNode):AuditPole|undefined {
    let pole:AuditPole
    if ('children' in node) {
      const a=collect(node.children[0]),b=collect(node.children[1])
      if (!a || !b) return
      const mask=sharedPoles(a,b)
      if (!mask) return
      pole={...a,mask}
    } else {
      const s=all[node.id]!
      if (!s.trim) return
      pole=auditPole(s)
    }
    table.set(node,pole)
    return pole
  }
  collect(index)
  return table
}

// All moving tips must strictly clear the fixed contact. Adjacent ranked
// intervals may overlap, so inspect every closed interval on the half.
// Stationary tips can tie, exactly as in the full leaf check.
function safePoles(s:Source,list:Point[]) {
  const pole=auditPole(s),{x,r}=pole
  const value=(a:bigint):Value=>({a,b:0n,r:0n,w:1n})
  const west=value(x-r),east=value(x+r),middle=value(x)
  for (const tip of list) {
    const bound=s.trim!.owner.motionBounds(tip)
    if (!bound) continue
    const contains=(v:Value)=>auditCompare(bound.low,v)<=0 && auditCompare(bound.high,v)>=0
    if ((pole.mask&1) && contains(west)) pole.mask&=14
    if ((pole.mask&2) && contains(east)) pole.mask&=13
    if ((pole.mask&12) && contains(middle)) pole.mask&=3
    if (!pole.mask) break
  }
  return pole
}

// A sweep of rational representatives alone cannot rule out a contact
// hidden in an uncertain tip. Certify the motion of every moving tip
// along its own half-circle independently of the output subdivision.
function checkSweepTips(all:Source[]) {
  type Half={s:Source;tips:Map<Point,bigint>}
  const halves=new Map<number,Half>(),rows:AuditLeaf[]=[]
  const windows=new Map<Source,{starts:Value[];ends:Value[]}>()
  for (const [id,s] of all.entries()) {
    const t=s.trim
    if (t) {
      const key=2*t.owner.group+Number(auditSign(s.dx)===auditSign(s.m))
      let h=halves.get(key)
      if (!h) {
        h={s,tips:new Map()}
        halves.set(key,h)
        rows.push({...auditBox(s),id,size:1})
      }
      h.tips.set(t.start,t.fromPhase)
      h.tips.set(t.end,t.toPhase)
      if (t.owner.occupied) {
        let w=windows.get(h.s)
        if (!w) {
          w={starts:[],ends:[]}
          windows.set(h.s,w)
        }
        // Derive direction from represented coordinates independently
        // of the diameter index. The rank test below checks true order.
        const forward=auditCmp(t.start,t.end)<0
        const a=forward?t.start:t.end,b=forward?t.end:t.start
        w.starts.push(t.owner.motionBounds(a)?.low??X(a))
        w.ends.push(t.owner.motionBounds(b)?.high??X(b))
      }
    }
  }
  let tipTests=0
  if (!halves.size) return tipTests
  // The fixed opponent contributes its geometric locus only. Reversing
  // a chord and negating its bulge preserves that locus, including both
  // diameter endpoints. Keep each trim owner, directed use and cut list.
  const fixed=new Set<string>()
  for (const [id,s] of all.entries()) if (!s.trim) {
    const {a,b,m,n}=s
    const reverse=a.x>b.x || (a.x===b.x && a.y>b.y)
    const key=(reverse ? [b.x,b.y,a.x,a.y,-m,n] : [a.x,a.y,b.x,b.y,m,n]).join(':')
    if (fixed.has(key)) continue
    fixed.add(key)
    rows.push({...auditBox(s),id,size:1})
  }
  // Resolve ties on the other axis before the stable tree sort.
  rows.sort((a,b)=>auditSign(a.low+a.high-b.low-b.high) || auditSign(a.left+a.right-b.left-b.right))
  // Keep ordinary lines out of circular subtrees. A mixed node
  // cannot use the diameter filter, even for one exceptional line.
  const rounds=rows.filter(row=>all[row.id]!.circle)
  const lines=rows.filter(row=>!all[row.id]!.circle)
  const index=buildAuditTree(rounds)
  const segments=lines.length ? buildAuditTree(lines) : undefined
  // Project the outward cap onto a shared chord normal. Mixed
  // directions disable this node only. Angular owners keep their
  // complete support checks, independently of occupied intervals.
  type Band={x:bigint;y:bigint;lo:bigint;hi:bigint}
  const bands=new Map<AuditNode,Band>()
  function collect(node:AuditNode):Band|undefined {
    let band:Band
    if ('children' in node) {
      const a=collect(node.children[0]),b=collect(node.children[1])
      if (!a || !b || a.x!==b.x || a.y!==b.y) return
      band={x:a.x,y:a.y,lo:min(a.lo,b.lo),hi:max(a.hi,b.hi)}
    } else {
      const {a,b,dx,dy,m,n,trim}=all[node.id]!
      if (trim) return
      const d=directionDivisor(dx,dy),x=-dy/d,y=dx/d
      const h=(x*a.x+y*a.y)*motionUnit
      if (h!==(x*b.x+y*b.y)*motionUnit) return
      // The farthest point of the finite arc from its chord line is
      // its midpoint, displaced by (dy,-dx)*m/(2n), also for major arcs.
      const offset=m*(x*dy-y*dx)*motionUnit
      band={x,y,lo:h+floorQuotient(min(0n,offset),2n*n),
        hi:h-floorQuotient(min(0n,-offset),2n*n)}
    }
    bands.set(node,band)
    return band
  }
  if (segments) collect(segments)
  if (rounds.length>halves.size) collect(index)
  const diameters=motionDiameters(index,all)
  const poles=sweepPoles(index,all)
  // Count closed intervals by two independent endpoint searches. The
  // bound order need not agree with the order of the proxy coordinates.
  for (const {starts,ends} of windows.values()) {
    starts.sort(auditCompare)
    ends.sort(auditCompare)
  }
  function countBefore(values:Value[],x:Value,inclusive:boolean) {
    let a=0,b=values.length
    while (a<b) {
      const k=(a+b)>>>1
      const d=auditCompare(values[k]!,x)
      if (d<0 || (inclusive && !d)) a=k+1
      else b=k
    }
    return a
  }
  for (const {s,tips} of halves.values()) {
    const owner=s.trim!.owner,list=[...tips.keys()].sort(auditCmp)
    // Distance in phase units from the west seam increases with x on
    // either semicircle, including the wrap at phase zero. Recheck the
    // true and represented orders without using the builder's predicate.
    const west=884279719003555n*36n<<1074n
    const rank=(p:Point)=>abs(tips.get(p)!-west)
    for (let i=1;i<list.length;i++) {
      const a=list[i-1]!,b=list[i]!
      if (owner.order(a,b,auditCompare)>=0 || rank(a)>=rank(b) || auditCompare(X(a),X(b))>=0)
        reject('unordered sweep tips','validation_failed')
    }
    const safe=safePoles(s,list)
    const checked=new Set<AuditNode>()
    function search(node:AuditNode,box:Box,cap:Box) {
      if (node.left>box.right || node.right<box.left ||
          node.low>box.high || node.high<box.low) return
      if (checked.has(node)) return
      const pole=poles.get(node)
      if (pole && sharedPoles(safe,pole)) return
      const band=bands.get(node)
      if (band) {
        const {x,y,lo,hi}=band
        const u=x*cap.left,v=x*cap.right,w=y*cap.low,z=y*cap.high
        if (max(u,v)+max(w,z)<lo || min(u,v)+min(w,z)>hi) return
      }
      const d=diameters.get(node)
      if (d && (!meetsDiameter(d.x,cap.left,cap.right,cap.low,cap.high) ||
                !meetsDiameter(d.y,cap.low,cap.high,cap.left,cap.right))) return
      if ('children' in node) {
        const [a,b]=node.children
        search(a,box,cap)
        search(b,box,cap)
        // Each solved leaf checked all roots against this entire half.
        // A spatial miss alone never marks a node complete.
        if (checked.has(a) && checked.has(b)) checked.add(node)
        return
      }
      const other=all[node.id]!
      checked.add(node)
      if (other.trim?.owner===owner) return
      tipTests++
      // Compare every possible fixed contact with the ordered tips.
      // An angular opponent contributes both halves for ordering.
      // A line or bulge contributes only its finite base span.
      for (const p of branchContact(s,other)??[at(other.a),at(other.b)]) {
        if (!auditCovers(s,p) || (!other.trim && !auditCovers(other,p))) continue
        if (owner.occupied && other.trim) {
          const w=windows.get(other)
          if (!w) reject('missing angular window','validation_failed')
          if (!auditCovers(other,p)) continue
          const x=X(p)
          const depth=countBefore(w.starts,x,true)-countBefore(w.ends,x,false)
          if (depth<0) reject('negative angular coverage','validation_failed')
          if (!depth) continue
        }
        let l=0,r=list.length
        while (l<r) {
          const m=(l+r)>>>1
          if (owner.order(list[m]!,p,auditCompare)<0) l=m+1
          else r=m
        }
        // Certify the returned gap. Both lists are strictly increasing,
        // so just its neighbours suffice, even for overlapping bounds
        // within a ranked axis group. Only a stationary tip can tie.
        const a=list[l-1],b=list[l],x=X(p)
        if (a && auditCompare(owner.motionBounds(a)?.high??X(a),x)>=0)
          reject('angular predecessor crossed contact','validation_failed')
        if (b) {
          const bound=owner.motionBounds(b)
          if (bound ? auditCompare(bound.low,x)<=0 : auditCompare(X(b),x)<0)
            reject('angular successor crossed contact','validation_failed')
        }
      }
    }
    for (const p of list) {
      const bits=owner.motionBounds(p)?.bits
      if (bits!==owner.proxyBits(p)) reject('angular motion precision mismatch','validation_failed')
      if (bits) {
        const box=motionRange(p,abs(s.dx)/2n,bits),cap=motionCap(p,s,bits)
        search(index,box,cap)
        if (segments) search(segments,box,cap)
      }
    }
  }
  return tipTests
}

// Rebuild directed cuts from the published uses, ignoring every cut
// accumulated during a partial pair traversal. Exact incidence on a
// support is checked before invoking its finite-span predicate.
function recoverSweepCuts(all:Source[],points:Point[],edges:KJAlgebraicNetwork['edges'],cuts:Set<number>[]) {
  const bySource=new Map<number,number[]>()
  for (const [i,s] of all.entries()) {
    const list=bySource.get(s.ring)
    if (list) list.push(i)
    else bySource.set(s.ring,[i])
  }
  for (const {from,to,uses} of edges) for (const use of uses) {
    const [a,b]=use.reverse?[to,from]:[from,to]
    const p=points[a],q=points[b]
    if (!p || !q) reject('unknown sweep vertex','validation_failed')
    let selected:number|undefined
    for (const i of bySource.get(use.source)??[]) {
      const s=all[i]!
      if ((s.disk?s.index:undefined)!==use.half || !onSweepSource(s,p) || !onSweepSource(s,q)) continue
      const t=position(s,p),u=position(s,q)
      if (auditCompare(t,u)>=0) continue
      // A major angular source can visit the same half twice.
      if (s.trim && (auditCompare(t,position(s,s.trim.start))<0 || auditCompare(u,position(s,s.trim.end))>0)) continue
      if (selected!==undefined) reject('ambiguous sweep use','validation_failed')
      selected=i
    }
    if (selected===undefined) reject('off-source sweep use','validation_failed')
    cuts[selected]!.add(a).add(b)
  }
}

// Certify minimality independently of the pair solver. A source tip
// (including a prescribed seam) is always required. Every other vertex
// must join two distinct supports, even if both construction and pair
// replay proposed the same redundant cut. Only bound geometric edges
// count here. Copies and opposite traversals cannot justify each other.
function checkCutWitnesses(state:Int32Array,atoms:Selected[],sweep:boolean) {
  // -1 is witnessed, 0 unseen, i+1 remembers the first incident edge.
  function visit(id:number,i:number) {
    const prior=state[id]!
    if (prior<0) return
    if (!prior) { state[id]=i+1; return }
    const s=atoms[i]!.source,t=atoms[prior-1]!.source
    const a=s.circle,b=t.circle
    // Directed replay verifies incidence. At a shared point equal
    // centers fix the radius and parallel line directions fix the line.
    if (a && b ? a.x*b.w!==b.x*a.w || a.y*b.w!==b.y*a.w :
        a || b || s.dx*t.dy!==s.dy*t.dx) state[id]=-1
  }
  for (const [i,atom] of atoms.entries()) {
    visit(atom.a,i)
    visit(atom.b,i)
  }
  for (const mark of state) if (mark!==-1)
    reject(sweep?'unjustified sweep vertex':'unjustified contact vertex','validation_failed')
}

type ContactAttempt={failure?:unknown;uses:number;replay:boolean;reserved?:Reservations}
function auditAttempt(all:Source[],points:Point[],edges:KJAlgebraicNetwork['edges'],unique:Selected[],
    attempt:ContactAttempt,uses:number) {
  try {
    return auditContacts(all,points,edges,unique,attempt.replay)
  } catch (error) {
    const d=error instanceof KJValidationError ? error.details : null
    if (!attempt.replay && d && typeof d==='object' && 'code' in d && d.code==='validation_failed' &&
        'reason' in d && typeof d.reason==='string' &&
        ['missing network contact','unexpected network interval','unresolved contact in open slab',
          'unsplit vertical crossing','unsplit endpoint contact','unsplit interior contact',
          'unsplit vertical interval','unrepresented extremum contact','duplicate vertical interval',
          'overlapping atomic branches'].includes(d.reason)) {
      attempt.failure=error
      attempt.uses=uses
    }
    throw error
  }
}

function auditContacts(all:Source[],points:Point[],edges:KJAlgebraicNetwork['edges'],unique:Selected[],replay=false):KJNetworkContactAudit {
  for (let i=1;i<points.length;i++) if (auditCmp(points[i-1]!,points[i]!)>=0)
    reject('unordered network vertices','validation_failed')
  // Replay every directed interval, including each copy of a support.
  function locate(p:Point) {
    let lo=0,hi=points.length
    while (lo<hi) {
      const mid=(lo+hi)>>>1
      if (auditCmp(points[mid]!,p)<0) lo=mid+1
      else hi=mid
    }
    if (lo===points.length || auditCmp(points[lo]!,p)) reject('missing network contact','validation_failed')
    return lo
  }
  const tips=all.map(e=>e.trim ? [e.trim.start,e.trim.end] : [at(e.a),at(e.b)])
  const fresh=()=>tips.map(pair=>new Set(pair.map(locate)))
  let cuts=fresh()
  const witnesses=new Int32Array(points.length)
  for (const endpoints of cuts) for (const id of endpoints) witnesses[id]=-1
  let pairs=0
  const switchToSweep=Symbol('dense contact product')
  const switchAt=Math.min(contactPairBudget,Math.max(8192,all.length*32))
  function visit(i:number,j:number) {
    const e=all[i]!,f=all[j]!
    if (pairs>=switchAt) throw switchToSweep
    pairs++
    // On a common support the endpoints of either interval are the
    // only possible changes of coverage, including partial overlaps.
    const roots=intersections(e,f)
    for (const p of roots??[...tips[i]!,...tips[j]!]) {
      // Discard roots outside either finite base span before testing
      // angular enclosures. A remote segment's infinite extension must
      // not refine an unrelated arc in just one input order.
      const onE=auditCovers(e,p), onF=auditCovers(f,p)
      if (!onE || !onF) {
        // A separate ARC support constrains both orders. Do not add
        // a graph vertex for an intersection outside either base.
        if (roots && e.trim && f.trim) {
          if (onE) auditActive(e,p)
          if (onF) auditActive(f,p)
        }
        continue
      }
      const onFirst=auditActive(e,p), onSecond=auditActive(f,p)
      if (!onFirst || !onSecond) continue
      const id=locate(p)
      cuts[i]!.add(id)
      cuts[j]!.add(id)
    }
    return roots
  }
  // A distant high-degree junction must not mask a local fan. Cache
  // one hint per original source after counting every incident edge.
  // Only exact support and finite-span tests can admit a fan member.
  let hints:{degree:Uint32Array;vertices:Map<number,number>}|undefined
  function junction(lines:AuditLeaf[]) {
    if (!hints) {
      const degree=new Uint32Array(points.length),vertices=new Map<number,number>()
      for (const {from,to} of edges) {
        degree[from]=degree[from]!+1
        degree[to]=degree[to]!+1
      }
      for (const {from,to,uses} of edges) {
        const id=degree[from]!>=degree[to]! ? from : to
        for (const {source} of uses) {
          const old=vertices.get(source)
          if (old===undefined || degree[id]!>degree[old]!) vertices.set(source,id)
        }
      }
      hints={degree,vertices}
    }
    const {degree,vertices}=hints
    let best:number|undefined
    for (const row of lines) {
      const id=vertices.get(all[row.id]!.ring)
      if (id!==undefined && (best===undefined || degree[id]!>degree[best]!)) best=id
    }
    return best===undefined ? undefined : points[best]
  }
  let indexed:ReturnType<typeof indexedAudit>|undefined
  let sweepTips:number|undefined
  try {
    if (replay) throw switchToSweep
    if (all.length>directAuditLimit) indexed=indexedAudit(all,cuts,visit,locate,junction)
    else for (let i=1;i<all.length;i++) for (let j=0;j<i;j++) visit(i,j)
    if (pairs+(indexed?.equivalentPairs??0)+(indexed?.separatedPairs??0)!==all.length*(all.length-1)/2)
      reject('incomplete contact partition','validation_failed')
  } catch (error) {
    if (error!==switchToSweep) throw error
    cuts=fresh()
    sweepTips=checkSweepTips(all)
    recoverSweepCuts(all,points,edges,cuts)
  }
  // Encode the source, half and ordered vertex pair in radices 3,N,N.
  // A nonnegative integer prefix cannot round back into the safe range
  // after overflow. Keep exact string keys for all wider tuples.
  const size=points.length
  const expected=new Map<number|string,string>()
  function key(ring:number,half:number|undefined,a:number,b:number) {
    if (!Number.isSafeInteger(ring) || ring<0 || (half!==undefined && half!==0 && half!==1) ||
        !Number.isInteger(a) || !Number.isInteger(b) || a<0 || b<0 || a>=size || b>=size)
      reject('unexpected network interval','validation_failed')
    const id=((ring*3+(half===undefined?0:half+1))*size+a)*size+b
    return Number.isSafeInteger(id)?id:[ring,half,a,b].join(':')
  }
  for (const [i,e] of all.entries()) {
    const ordered=Array.from(cuts[i]!,id=>({id,t:position(e,points[id]!)})).sort((a,b)=>auditCompare(a.t,b.t))
    for (let j=1;j<ordered.length;j++) {
      const a=ordered[j-1]!,b=ordered[j]!
      const token=key(e.ring,e.disk?e.index:undefined,a.id,b.id)
      if (auditCompare(a.t,b.t)>=0 || expected.has(token)) reject('ambiguous network interval','validation_failed')
      expected.set(token,chordKey({source:e,a:a.id,b:b.id}))
    }
  }
  const uses=expected.size
  const seen=new Set<number|string>()
  for (const {from,to,uses:list} of edges) {
    let support:string|undefined
    for (const {source,reverse,half} of list) {
      const token=key(source,half,reverse?to:from,reverse?from:to)
      const found=expected.get(token)
      if (found===undefined || (support!==undefined && support!==found))
        reject('unexpected network interval','validation_failed')
      support=found
      expected.delete(token)
    }
    const lo=Math.min(from,to),hi=Math.max(from,to)
    // Only straight segments are determined by their endpoints alone.
    const span=support==='line' && size<=2**26 ? lo*size+hi : [lo,hi,support].join(':')
    if (support===undefined || seen.has(span)) reject('unmerged network interval','validation_failed')
    seen.add(span)
  }
  if (expected.size) reject('missing network interval','validation_failed')
  // Walks refer to the public edge by position. Replaying the multiset
  // of source uses alone would allow an edge permutation or reversing
  // both an edge and its uses, without updating the half-edge numbers.
  checkEdgeBinding(unique,edges)
  checkCutWitnesses(witnesses,unique,sweepTips!==undefined)
  if (sweepTips!==undefined) return {method:'atom-sweep',spans:all.length,pairs,uses,tipTests:sweepTips,
    ...checkSweep(points,unique,position)}
  // A shared omission in the builder and source-pair replay can leave
  // both paths intact but crossing. Recheck the output atoms with the
  // independent branch solver even when the pair budget was sufficient.
  checkSweepTips(all)
  checkSweep(points,unique,position)
  return {...(indexed??{method:'all-pairs' as const}),spans:all.length,pairs,uses}
}

function checkEdgeBinding(unique:Selected[],edges:KJAlgebraicNetwork['edges']) {
  if (unique.length!==edges.length) reject('edge binding count','validation_failed')
  for (const [i,e] of unique.entries()) {
    const {from,to,uses:list}=edges[i]!,s=e.source
    if (from!==e.a || to!==e.b || !list.some(u=>!u.reverse && u.source===s.ring &&
        u.half===(s.disk?s.index:undefined))) reject('edge binding mismatch','validation_failed')
  }
}

export async function constructNetwork(curves: readonly KJNetworkSource[], options: KJNetworkOptions): Promise<KJAlgebraicNetwork> {
  return (await buildNetwork(curves,options,false)).network
}

export async function constructAuditedNetwork(curves: readonly KJNetworkSource[], options: KJNetworkOptions) {
  // The public entry point supplies a normalized copy, never the caller's array.
  deepFreeze(curves)
  const {network,audit,embedding}=await buildNetwork(curves,options,true)
  if (!audit || !embedding) reject('missing network contact audit','validation_failed')
  return Object.freeze({network,audit:Object.freeze(audit),embedding})
}

// Retry only for the joined API. Keep the original sources and one
// global embedding, with exact virtual partitions on the requested axis.
export async function constructSlabNetwork(curves:readonly KJNetworkSource[],options:KJNetworkOptions,slabs:SlabCuts) {
  deepFreeze(curves)
  const {network,audit,embedding}=await buildNetwork(curves,options,true,slabs)
  if (!audit || !embedding) reject('missing joined contact audit','validation_failed')
  return network
}

async function buildNetwork(curves: readonly KJNetworkSource[], options: KJNetworkOptions,audited:boolean,slabs?:SlabCuts) {
  if (!options || typeof options!=='object' || Array.isArray(options)) reject('invalid network options')
  const {maxContactBranches,contactRecovery,...policy}=options
  if (contactRecovery==='grid') {
    try {
      return await buildNetwork(curves,{...policy,maxContactBranches,contactRecovery:'adjacent'} as KJNetworkOptions,audited,slabs)
    } catch (error) {
      if (!exhaustedContact(error)) throw error
    }
    // Never reuse an old trim, event index or placement. A recovery
    // always runs the complete audit, even from the ordinary API.
    return await buildTrial(curves,policy,true,{grid:true,narrowDyadic:true,
      batch:true,repair:false,choices:[],depth:0,coupled:false,
      participants:new Set(),released:new Map()},slabs)
  }
  const adjacent=contactRecovery==='adjacent'
  if (adjacent ? ((policy.angularContacts??'support')!=='support' || (policy.angularWitness??'dyadic')!=='dyadic') :
      (contactRecovery!==undefined && (contactRecovery!=='ranked' ||
      policy.angularContacts!=='occupied' || policy.angularWitness!=='compact')))
    reject('invalid contactRecovery')
  if (maxContactBranches!==undefined && maxContactBranches!=='all' &&
      (!Number.isSafeInteger(maxContactBranches) || maxContactBranches<1))
    reject('invalid maxContactBranches')
  const plan:ContactPlan={adjacent,batch:true,repair:false,choices:[],depth:0,coupled:false,
    participants:new Set(),released:new Map()}
  // Count only actual decision paths. The batch and local repair passes
  // never consume a leaf. In all-branches mode termination uses the path
  // stack alone, so no counter must represent an exponential tree size.
  const budget=maxContactBranches??Math.min(64,Math.max(1,Math.floor(arrangementSpanLimit/Math.max(1,curves.length))))
  let remaining=budget
  for (;;) {
    plan.depth=0
    try {
      return await buildTrial(curves,policy,audited,plan,slabs)
    } catch (error) {
      // One fresh trial for the entire network. Never update a window
      // after indexing, and never share old cuts or motion snapshots.
      if (error instanceof RetryDyadicOrder && policy.maxAngularBits===96 &&
          (policy.angularWitness??'dyadic')==='dyadic')
        return await buildTrial(curves,policy,audited,{...plan,narrowDyadic:true},slabs)
      if (!exhaustedContact(error) ||
          !plan.coupled || policy.angularContacts!=='occupied' ||
          policy.angularWitness!=='compact') throw error
      if (plan.batch) {
        plan.batch=false
        plan.repair=true
        continue
      }
      if (plan.repair) {
        plan.repair=false
        continue
      }
      // Depth-first traversal. Change the last untried decision and
      // forget the suffix, which referred to a different placement.
      plan.choices.length=plan.depth
      while (plan.choices.length && plan.choices[plan.choices.length-1]) plan.choices.pop()
      if (!plan.choices.length) throw error
      if (remaining!=='all' && --remaining===0) {
        if (contactRecovery==='ranked') {
          // No prior point, branch choice or obstacle survives this pass.
          // Plain callers also require a full audit for a recovered graph.
          try {
            return await buildTrial(curves,policy,true,{ranked:true,batch:true,repair:false,
              choices:[],depth:0,coupled:false,participants:new Set(),released:new Map()},slabs)
          } catch (candidate) {
            if (!(candidate instanceof RefineAngle) && !exhaustedContact(candidate)) throw candidate
          }
        }
        const reason='unvisited angular contact branches'
        throw new KJValidationError('Algebraic Boolean refused: '+reason,{
          status:'refused',code:'precision_exhausted',reason,
          contactSearch:'truncated',branchesTried:budget,pendingDepth:plan.choices.length
        })
      }
      plan.choices[plan.choices.length-1]=true
    }
  }
}

async function buildTrial(curves: readonly KJNetworkSource[],options:KJNetworkOptions,audited:boolean,plan:ContactPlan,slabs?:SlabCuts) {
  if (!options || typeof options!=='object' || Array.isArray(options)) reject('invalid network options')
  const {maxAngularBits:limit=6144,angularWitness='dyadic',angularContacts='support',
    maxSubdivisions=arrangementSpanLimit,maxInputSpans:_initial,...backend}=options
  if (!Number.isSafeInteger(maxSubdivisions) || maxSubdivisions<1 || maxSubdivisions>networkSubdivisionCeiling)
    reject('invalid maxSubdivisions')
  if (angularContacts!=='support' && angularContacts!=='occupied') reject('invalid angularContacts')
  if (angularWitness!=='dyadic' && angularWitness!=='compact') reject('invalid angularWitness')
  if (![96,192,384,768,1536,3072,6144,12288,24576].includes(limit))
    reject('invalid maxAngularBits')
  const paths=curves.map(c=>'center' in c ? c : ({closed:true as const,vertices:[{point:c.start,bulge:c.bulge},{point:c.end}]}))
  const {inputs,exponent}=sources(paths,false,true)
  const run=await eventRunner(backend)
  const groups=new Map<string,number[]>()
  // Each true use occupies at least one block. The sum only bounds
  // temporary allocation. The ledger below enforces each block separately.
  // With at most two vertices per interval, pair keys remain below 2^53.
  const capacity=slabs?Math.min(2**25,maxSubdivisions*(slabs.cuts.length+1+(slabs.adaptive?.maxExtraCuts??0))):maxSubdivisions
  let angularBudget=capacity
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
  const requested:TipRequests=Object.assign(new Map<number,Map<string,number>>(),{limit,compact:angularWitness==='compact',occupied:angularContacts==='occupied',plan})
  if (plan.grid && slabs && groups.size) {
    const fixed=gridEventIndex(inputs),append=slabGridEvents(slabs,exponent)
    requested.gridEvents=host=>{
      const events=fixed(host)
      append(host,events)
      return events
    }
  }
  for (;;) {
    const rows=inputs.slice(), circles: AngularCuts[]=[]
    let budget=angularBudget
    for (const ids of groups.values()) {
      const id=ids[0]!
      let family:ReturnType<typeof angularFamily>
      try {
        family=angularFamily(ids,curves,inputs,rows,requested)
      } catch (error) {
        // A neighbour may have moved away in the same batch. Try this
        // family once without its stale obstacles, leaving the other
        // owners intact. All events are checked again on the new graph.
        if (!plan.repair || !plan.participants.has(id) || plan.released.has(id) ||
            !exhaustedContact(error) || !requested.obstacles?.delete(id)) throw error
        plan.released.set(id,plan.released.size)
        family=angularFamily(ids,curves,inputs,rows,requested)
      }
      budget-=family.count
      circles.push(family.angles)
    }
    // Validate every sweep before classifying subdivision overflow.
    // A later zero sweep must not be hidden by a dense first circle.
    if (budget<0) reject('subdivision budget','unsupported_geometry')
    const all=rows.flat()
    if (all.length>capacity) reject('network exceeds '+capacity+' spans','unsupported_geometry')
    const checkPolicies=()=>{
      const inspect=(owner:AngularCuts)=>{
        if (owner.occupied!==(angularContacts==='occupied') || owner.compact!==(angularWitness==='compact') ||
            owner.grid!==!!plan.grid || owner.adjacent!==!!plan.adjacent)
          reject('changed angular owner policy','validation_failed')
      }
      for (const owner of circles) inspect(owner)
      for (const e of all) if (e.trim) inspect(e.trim.owner)
    }
    if (audited) checkPolicies()
    if (plan.ranked && !recoverContacts(all,limit)) reject('no ranked proposal','precision_exhausted')
    if (audited) checkSourceBinding(curves,exponent,all)
    const confirmMotion=audited && checkSourceMotion(curves,exponent,all)
    const {unique,copies}=uniqueSources(all)
    try {
      if (circles.length) {
        // An exact half can be represented by an earlier bulge copy.
        // Its original ARC still contributes its entire support.
        checkTrimSupports(all,undefined,all,undefined,plan)
        boundTrims(unique)
        materializeCuts(unique)
      }
      const recount=slabs?slabLedger(slabs,exponent,maxSubdivisions,unique,copies):undefined
      const attempt:ContactAttempt={uses:0,replay:false}
      let result:ReturnType<typeof finishNetwork>
      try {
        const {atoms,points}=unique.length ? partition(unique,tree(unique),exponent,run,false,true,copies,capacity,recount,false,audited?attempt:undefined) : {atoms:[],points:[]}
        if (audited) checkRepresentatives(curves,exponent,all,unique,copies)
        result=finishNetwork(curves,exponent,circles,atoms,points,copies,audited?all:undefined,unique,capacity,attempt)
      } catch (error) {
        if (!audited || !attempt.failure || error!==attempt.failure) throw error
        // The iterator may have consumed its cuts. Rebuild from original
        // directed tips and charge all copies against a fresh ledger.
        for (const e of unique) e.cuts=e.trim?[e.trim.start,e.trim.end]:[at(e.a),at(e.b)]
        const ledger=slabs?slabLedger(slabs,exponent,maxSubdivisions,unique,copies):undefined
        const fresh=partition(unique,tree(unique),exponent,run,false,true,copies,capacity,ledger,true)
        let expanded=fresh.capacity
        for (const [source,list] of copies) expanded+=(source.cuts.length-1)*list.length
        if (expanded<=attempt.uses) throw error
        if (attempt.reserved) checkReservations(unique,attempt.reserved,true)
        checkRepresentatives(curves,exponent,all,unique,copies)
        result=finishNetwork(curves,exponent,circles,fresh.atoms,fresh.points,copies,all,unique,capacity,{uses:0,replay:true})
        if (result.audit?.method!=='atom-sweep' || result.audit.uses!==expanded) throw error
      }
      if (audited) {
        checkPolicies()
        const expected=angularContacts==='occupied' && groups.size ? 'occupied' : undefined
        if (result.network.angularContacts!==expected || result.network.angleBounds?.some(b=>
            b.bits>limit || (b.startBits??0)>limit || (b.endBits??0)>limit))
          reject('changed angular policy','validation_failed')
      }
      if (confirmMotion) confirmMotion(result.network.angleBounds)
      return result
    } catch (error) {
      if (plan.ranked || !(error instanceof RefineAngle)) throw error
      // Advance precision or add a fixed-event constraint at the cap.
      // A second, read-only incidence pass batches other conflicts
      // without changing unrelated proxies. It only queues requests.
      // The next construction must certify every order again.
      if (plan.repair && error instanceof CoupledRefinement &&
          plan.released.has(error.group) && plan.released.has(error.alternate.group)) {
        boundTrims(unique)
        repairContacts(all,unique,requested,error,groups,curves,inputs)
      } else {
        requestPrecision(requested,error)
        boundTrims(unique)
        checkTrimSupports(all,requested,unique)
      }
      for (const list of inputs) for (const e of list) e.cuts=[at(e.a),at(e.b)]
    }
  }
}

// These owned tables form a fixed-depth data graph. Freeze every row
// and nested array in place without retaining a global visited set for
// millions of disjoint records. Only input sources need general traversal.
export function freezeNetwork(g:KJAlgebraicNetwork):KJAlgebraicNetwork {
  deepFreeze(g.sources)
  for (const p of g.points) Object.freeze(p)
  for (const e of g.edges) {
    for (const u of e.uses) Object.freeze(u)
    Object.freeze(e.uses)
    Object.freeze(e)
  }
  for (const w of g.walks) Object.freeze(w)
  for (const f of g.faces) {
    Object.freeze(f.holes)
    Object.freeze(f)
  }
  if (g.angleBounds) {
    for (const b of g.angleBounds) Object.freeze(b)
    Object.freeze(g.angleBounds)
  }
  Object.freeze(g.points)
  Object.freeze(g.edges)
  Object.freeze(g.walks)
  Object.freeze(g.faces)
  return Object.freeze(g)
}

function finishNetwork(curves: readonly KJNetworkSource[],exponent:number,circles:AngularCuts[],
    atoms: Iterable<Atom>,points: Point[],copies:Copies,auditSources:Source[]|undefined,elected:Source[],spanLimit=arrangementSpanLimit,
    attempt:ContactAttempt={uses:0,replay:false}) {
  const binding=auditSources ? bindAtoms(curves,exponent,auditSources,elected,points) : undefined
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
    binding?.add(s,i)
    const edge=edges[i]!
    const append=(curve: Source,flipped: boolean)=>{
      if (++uses>spanLimit) reject('subdivision budget','unsupported_geometry')
      const use={source:curve.ring,reverse:(s.a!==edge.from)!==flipped}
      const row=curve.disk ? {...use,half:curve.index as 0|1} : use
      if (edge.uses.length) edge.uses.push(row)
      else edge.uses=[row]
    }
    append(s.source,false)
    for (const copy of copies.get(s.source)??[]) append(copy.curve,copy.flipped)
  }
  candidates.clear()
  if (copies.size) for (const e of edges) e.uses.sort((a,b)=>a.source-b.source)
  // Preserve the ordered audit input across walk assembly and encoding.
  // Each algebraic point contains only bigint coefficients.
  const checkedPoints=auditSources ? points.map(p=>Object.freeze(p)) : undefined
  const audit=auditSources ? auditAttempt(auditSources,points,edges,unique,attempt,uses) : undefined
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
  const network=freezeNetwork({schema:'kjdraw.algebraic-network.v1',sources:curves,exponent,
    ...(angleBounds.length ? {angleBounds} : {}),
    ...(circles[0]?.occupied ? {angularContacts:'occupied'} : {}),
    points:points.map(encode),edges,walks,faces}) as KJAlgebraicNetwork
  // These frozen arrays must be the same ones that both audits inspect.
  if (audit && (network.edges!==edges || network.walks!==walks || network.faces!==faces || network.exponent!==exponent))
    reject('changed network topology','validation_failed')
  if (audit && checkedPoints) {
    if (network.schema!=='kjdraw.algebraic-network.v1' || points.length!==checkedPoints.length ||
        checkedPoints.some((p,i)=>p!==points[i])) reject('changed network geometry','validation_failed')
    checkEdgeBinding(unique,network.edges)
  }
  const embedding=audit ? checkEmbedding(points,unique,walks,faces,position) : undefined
  binding?.finish(unique)
  if (audit) checkDirectedCover(network,curves,points)
  return {network,audit,embedding}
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
