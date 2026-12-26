import { KJValidationError } from '../errors.js'
import { arcExportIndex, type ExportCurve, type XY } from './arc-export-index.js'
import { AngularCuts, RefineAngle, normalizedArcPhase } from './angular-cuts.js'
import { covers, intersections, piece, radical, type Point } from './arc-certificate.js'
import { resolveArcDegrees } from './arc-angle-units.js'
import { dyadic } from './primitive-input.js'

type Entity = { source?: unknown; type: string; handle: string; ownerId: string | null; payload: Readonly<Record<string, unknown>> }
type Shape = ExportCurve & { payload: NonNullable<ExportCurve['payload']> }
const sign = (x: bigint) => x > 0n ? 1 : x < 0n ? -1 : 0
const square = (x: bigint, y: bigint) => x*x + y*y

// Simultaneously lift every operand to an exact integer grid. No
// distance or drawing tolerance can certify a tangency after rounding.
function grid(...values: number[]) {
  const parts = values.map(dyadic)
  const exponent = Math.min(...parts.map(([,e]) => e))
  return parts.map(([n,e]) => n << BigInt(e - exponent))
}

function trimPosition(curve: Shape, root: Point, x: bigint, y: bigint, radius: bigint) {
  if (curve.type !== 'ARC') return 1
  const p = curve.payload, cw = !!p.clockwise
  const side = radical(root.y-y*root.w,root.v,root.r)
  const d = resolveArcDegrees(curve.source,p,p.startAngle!,p.endAngle!)
  for (let bits=96; bits<=6144; bits*=2) {
    try {
      const angles = new AngularCuts(0,bits,x,y,radius)
      const parts = angles.split(0,p.startAngle!,p.endAngle!,cw,d.startAngleDegrees,d.endAngleDegrees)
      for (const part of parts) {
        if (side && (Boolean(part.index) !== cw) !== (side > 0)) continue
        const l = angles.order(part.start,root), h = angles.order(part.end,root)
        if (l*h > 0) continue
        if (!l && part.start === angles.ends[0]!.start) return 2
        if (!h && part.end === angles.ends[0]!.end) return 3
        return 1
      }
      return 0
    } catch (e) {
      if (!(e instanceof RefineAngle)) throw e
      bits = Math.max(bits,e.bits)
    }
  }
  throw new KJValidationError('Cannot certify ARC transform contact order')
}

// Count only roots on the actual trims. Track endpoint incidence
// separately, since sliding a hit into the interior changes valence
// even if both sides have exactly one intersection.
function arcRelation(arc: Shape, other: Shape) {
  const c = arc.payload.center!, p = other.payload
  const [x,y,r,u,v,q,w] = grid(c[0]!,c[1]!,arc.payload.radius!, ...(p.center ?
    [p.center[0]!,p.center[1]!,p.radius!,0] : [p.start![0]!,p.start![1]!,p.end![0]!,p.end![1]!])) as
    [bigint,bigint,bigint,bigint,bigint,bigint,bigint]
  const a = piece({x:x-r,y},{x:x+r,y},0,1n,1n)
  const b = p.center ? piece({x:u-q,y:v},{x:u+q,y:v},1,1n,1n) : piece({x:u,y:v},{x:q,y:w},1,0n,1n)
  const roots = intersections(a,b)
  if (!roots) return 'coincident'
  const signature: number[] = []
  for (const root of roots) {
    let second = 1
    if (!b.circle) {
      if (!covers(b,root)) continue
      if (!radical(root.x-u*root.w,root.u,root.r) && !radical(root.y-v*root.w,root.v,root.r)) second = 2
      if (!radical(root.x-q*root.w,root.u,root.r) && !radical(root.y-w*root.w,root.v,root.r)) second = 3
    } else second = trimPosition(other,root,u,v,q)
    if (!second) continue
    const first = trimPosition(arc,root,x,y,r)
    if (first) signature.push(roots.length*16 + first*4 + second)
  }
  return signature.sort().join(',')
}

function relation(circle: Shape, other: Shape) {
  if (circle.type === 'ARC') return arcRelation(circle,other)
  const c = circle.payload.center!, r = circle.payload.radius!, p = other.payload
  if (other.type === 'CIRCLE') {
    const [x,y,a,u,v,b] = grid(c[0]!,c[1]!,r,p.center![0]!,p.center![1]!,p.radius!) as
      [bigint,bigint,bigint,bigint,bigint,bigint]
    const d = square(x-u,y-v)
    return sign(d - (a+b)**2n)*3 + sign(d - (a-b)**2n)
  }
  // Endpoint signs plus the minimum signed squared distance on the
  // finite segment distinguish tangency, secancy and endpoint hits.
  const [x,y,a,u,v,w,z] = grid(c[0]!,c[1]!,r,p.start![0]!,p.start![1]!,p.end![0]!,p.end![1]!) as
    [bigint,bigint,bigint,bigint,bigint,bigint,bigint]
  const dx = w-u, dy = z-v, len = square(dx,dy)
  const start = square(x-u,y-v) - a*a, end = square(x-w,y-z) - a*a
  const dot = (x-u)*dx + (y-v)*dy
  const low = dot <= 0n ? start : dot >= len ? end : start*len - dot*dot
  return sign(start)*9 + sign(end)*3 + sign(low)
}

function changed(a: Shape, b: Shape): never {
  throw new KJValidationError('Transform would change circle contact after binary64 rounding',
    { status: 'refused', code: 'precision_exhausted', handles: [a.handle,b.handle] })
}

// Index both directions. A lost contact may be spatially disjoint in
// the result, and an invented one may be disjoint in the input.
// Equality classes and circular order on a common support must agree.
// The first input tip is a stable origin, also across the zero seam.
function ringOrder(shapes: Shape[], ids: number[], reverse: boolean) {
  const tips = ids.flatMap(i => {
    const shape = shapes[i]!, p = shape.payload
    const a = p.startAngle!, b = p.endAngle!, d = resolveArcDegrees(shape.source,p,a,b)
    return [
      { phase: normalizedArcPhase(a,d.startAngleDegrees), id: 2*i },
      { phase: normalizedArcPhase(b,d.endAngleDegrees), id: 2*i+1 },
    ]
  })
  tips.sort((a,b) => a.phase === b.phase ? a.id-b.id : (a.phase < b.phase) !== reverse ? -1 : 1)
  const first = tips.findIndex(t => t.id === 2*ids[0]!)
  return tips.map((_,j) => {
    const i = (first+j)%tips.length
    const t = tips[i]!, next = tips[(i+1)%tips.length]!
    return 2*t.id + Number(t.phase === next.phase)
  })
}

function compare(from: Shape[], to: Shape[], order = false) {
  const index = arcExportIndex(from)
  const positions = new Map<XY,number>()
  for (let i=0; i<from.length; i++) {
    const p = from[i]!.payload
    positions.set(p.center ?? p.start!, i)
  }
  // The index skips concentric supports. Two distinct circles rounded
  // onto the same support are detected in the reverse pass.
  const groups = new Map<string,number[]>()
  const seen = new Map<string,number>()
  for (let i=0; i<from.length; i++) {
    const a = from[i]!
    if (a.type === 'LINE') continue
    const key = JSON.stringify([a.ownerId,a.payload.center,a.payload.radius])
    if (order && a.type === 'ARC') {
      const ids = groups.get(key)
      if (ids) ids.push(i)
      else groups.set(key,[i])
    }
    const duplicate = seen.get(key)
    if (duplicate !== undefined) {
      const p = to[i]!.payload, q = to[duplicate]!.payload
      if (p.radius !== q.radius || p.center![0] !== q.center![0] || p.center![1] !== q.center![1]) changed(a,from[duplicate]!)
    }
    seen.set(key,i)
    for (const candidate of index(a)) {
      const j = positions.get('center' in candidate ? candidate.center : candidate.a)!
      const b = from[j]!
      if (b.type !== 'LINE' && (b.type === a.type ? j <= i : a.type !== 'ARC')) continue
      if (relation(a,b) !== relation(to[i]!,to[j]!)) changed(a,b)
    }
  }
  for (const ids of groups.values()) {
    if (ids.length < 2) continue
    const i = ids[0]!, flip = !!from[i]!.payload.clockwise !== !!to[i]!.payload.clockwise
    const input = ringOrder(from,ids,false), output = ringOrder(to,ids,flip)
    if (input.some((v,j) => v !== output[j])) changed(from[i]!,from[ids[1]!]!)
  }
}

function planar(entity: Entity): Shape | undefined {
  const {type, handle, ownerId} = entity
  const p = entity.payload as ExportCurve['payload']
  if (!p) return
  if ((type === 'CIRCLE' || type === 'ARC') && p.center && p.radius !== undefined) {
    const n = p.normal
    if (n && (n[0] !== 0 || n[1] !== 0 || !(n[2]! > 0))) return
    return { type, handle, source: entity.source, ownerId: JSON.stringify([ownerId,p.center[2] ?? 0]),
      payload: { ...p, center: [p.center[0]!,p.center[1]!], radius: p.radius } }
  }
  if (type === 'LINE' && p.start && p.end && (p.start[2] ?? 0) === (p.end[2] ?? 0)) {
    return { type, handle, ownerId: JSON.stringify([ownerId,p.start[2] ?? 0]),
      payload: { start: [p.start[0]!,p.start[1]!], end: p.end } }
  }
}

// If the entire similarity is exactly represented, there is no need
// to build two spatial indexes. Restrict the filter to a positive
// power-of-two scale and translation. Reversibility of the product
// excludes underflow. TwoSum certifies each translated coordinate.
function exactPlacement(results: readonly Entity[], original: (i: number) => Entity, matrix: readonly unknown[]) {
  const scale = Number(matrix[0]), dx = Number(matrix[4]), dy = Number(matrix[5])
  if (matrix[1] !== 0 || matrix[2] !== 0 || matrix[3] !== scale || !(scale > 0) ||
      2 ** Math.round(Math.log2(scale)) !== scale) return false
  function coordinate(x: number, shift: number, actual: number) {
    const v = x * scale
    if (v / scale !== x || actual !== v + shift) return false
    const z = actual - v
    return (v - (actual-z)) + (shift-z) === 0
  }
  function point(a: XY | undefined, b: XY | undefined) {
    return !!a && !!b && coordinate(a[0]!, dx, b[0]!) && coordinate(a[1]!, dy, b[1]!)
  }
  for (let i=0; i<results.length; i++) {
    const item = results[i]!
    if (item.type !== 'CIRCLE' && item.type !== 'ARC' && item.type !== 'LINE') continue
    const a = original(i).payload as NonNullable<ExportCurve['payload']>
    const b = item.payload as NonNullable<ExportCurve['payload']>
    if (item.type === 'LINE') {
      if (!point(a.start,b.start) || !point(a.end,b.end)) return false
    } else if (!point(a.center,b.center) || a.radius! * scale !== b.radius || b.radius! / scale !== a.radius) return false
  }
  return true
}

export function checkCircleTransforms(results: readonly Entity[], original: (index: number) => Entity, matrix: readonly unknown[]) {
  if (results.length < 2 || !results.some(e => e.type === 'CIRCLE' || e.type === 'ARC')) return
  if (exactPlacement(results,original,matrix)) return
  const a: Shape[] = [], b: Shape[] = []
  results.forEach((entity,i) => {
    const next = planar(entity)
    if (!next) return
    const prior = planar(original(i))
    if (!prior) return
    a.push(prior)
    b.push(next)
  })
  compare(a,b,true)
  compare(b,a)
}
