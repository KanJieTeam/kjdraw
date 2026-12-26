import { resolveArcDegrees } from './arc-angle-units.js'
import { AngularCuts, RefineAngle } from './angular-cuts.js'
import { at, compare, covers, floorRoot, intersections, piece, radical, type Point, type Value } from './arc-certificate.js'
import { dyadic } from './planar-certificate.js'
import { KJValidationError } from '../errors.js'
import type { ExportCurve, Primitive, XY } from './arc-export-index.js'

// A point on a unit semicircle is totally ordered by x. Keep the radical
// terms of every intersection, including both sides of a near tangency.
type Cut = { point: Point; x: Value }
export type Cell = (degrees: number) => number
export type ContactOrder = (radians: number) => Cell | undefined

type Settled = ReadonlyMap<string, readonly [number,number]>

// On a retry, remove roots outside the other ARC's actual sweep.
// Earlier groups are at their final DXF angles. Later groups still
// use the input drawing. This serial order prevents two independently
// moved tips from both crossing a previously inactive intersection.
function containsRoot(arc: ExportCurve, p: Point, settled: Settled) {
  const payload = arc.payload!, clockwise = payload.clockwise === true
  const start = payload.startAngle!, end = payload.endAngle!
  const written = settled.get(arc.handle)
  const angles = resolveArcDegrees(arc.source, payload, start, end)
  const a = written?.[0] ?? angles.startAngleDegrees
  const b = written?.[1] ?? angles.endAngleDegrees
  const side = radical(p.y,p.v,p.r)
  for (let bits=96; bits<=6144; bits*=2) {
    try {
      const angles = new AngularCuts(0,bits,0n,0n,1n)
      const parts = angles.split(0,start,end,clockwise,a,b)
      return parts.some(part => {
        const upper = Boolean(part.index) !== clockwise
        if (side && upper !== (side > 0)) return false
        return angles.order(part.start,p) * angles.order(part.end,p) <= 0
      })
    } catch (error) {
      if (error instanceof KJValidationError) return true
      if (!(error instanceof RefineAngle)) throw error
      bits = Math.max(bits,error.bits)
    }
  }
  return true // never discard a root on an inconclusive trim
}

function collect(center: XY, radius: number, other: Primitive, upper: Cut[], lower: Cut[], settled?: Settled) {
  const points = 'center' in other ? [other.center] : [other.a, other.b]
  const coords = [center[0]!, center[1]!, radius]
  for (const p of points) coords.push(p[0]!, p[1]!)
  if ('center' in other) coords.push(other.radius)
  const parts = coords.map(dyadic)
  const exponent = Math.min(...parts.map(p => p[1]))
  const grid = parts.map(([m,e]) => m << BigInt(e-exponent))
  function circle(i: number) {
    const x = grid[i]!, y = grid[i+1]!, r = grid[i+2]!
    return piece({x:x-r,y}, {x:x+r,y}, 0, 1n, 1n)
  }
  const support = circle(0)
  const curve = 'center' in other ? circle(3) : (() => {
    const [m,e] = dyadic(other.bulge)
    return piece({x:grid[3]!, y:grid[4]!}, {x:grid[5]!, y:grid[6]!}, 1,
      m << BigInt(Math.max(0,e)), 1n << BigInt(Math.max(0,-e)))
  })()
  if (!curve.dx && !curve.dy) return
  const roots = intersections(support, curve)
  // When a bulge lies on the same circle, its rational endpoints
  // delimit the overlap. Center-based ARC endpoints are planned jointly.
  for (const p of roots ?? ('center' in other ? [] : [at(curve.a),at(curve.b)])) {
    if (roots && !('center' in other) && !covers(curve, p)) continue
    const side = radical(p.y-grid[1]!*p.w, p.v, p.r)
    if (!side) continue // horizontal seams are fixed in the planner
    if (settled && 'center' in other && other.arc && !containsRoot(other.arc, {
      x:p.x-grid[3]!*p.w, y:p.y-grid[4]!*p.w, w:grid[5]!*p.w, u:p.u, v:p.v, r:p.r,
    }, settled)) continue
    const x = { a:p.x-grid[0]!*p.w, b:p.u, w:grid[2]!*p.w, r:p.r }
    const point = {x:x.a, u:x.b, w:x.w, r:x.r, y:p.y-grid[1]!*p.w, v:p.v}
    ;(side > 0 ? upper : lower).push({point,x})
  }
}

// Even ranks are open cells. Odd ranks identify actual contacts.
// The start and the DXF candidate must have the same rank. Do not
// infer the order from approximate angular positions or rounded XY.
function rank(cuts: Cut[], radians: number, degrees?: number) {
  const direction = radians > 0 ? -1 : 1
  for (let bits=96; bits<=6144; bits*=2) {
    try {
      const angles = new AngularCuts(0, bits, 0n, 0n, 1n)
      angles.split(0, radians, 0, false, degrees, 0)
      const tip = angles.ends[0]!.start
      let lo=0, hi=cuts.length
      while (lo<hi) {
        const mid = (lo+hi) >>> 1
        const order = direction * angles.order(tip, cuts[mid]!.point)
        if (!order) return 2*mid + 1
        if (order < 0) hi=mid
        else lo=mid+1
      }
      return 2*lo
    } catch (error) {
      if (!(error instanceof RefineAngle)) throw error
      bits = Math.max(bits, error.bits)
    }
  }
  throw new KJValidationError('DXF ARC could not isolate a support contact within 6144 bits',
    {status:'refused', code:'precision_exhausted'})
}

export function arcContactOrder(target: ExportCurve, candidates: Primitive[], settled?: Settled): ContactOrder | undefined {
  if (!candidates.length) return
  const p = target.payload!, upper: Cut[] = [], lower: Cut[] = []
  for (const other of candidates) collect(p.center!, p.radius!, other, upper, lower, settled)
  if (!upper.length && !lower.length) return
  upper.sort((a,b) => compare(b.x,a.x))
  lower.sort((a,b) => compare(a.x,b.x))
  return radians => {
    const cuts = radians > 0 ? upper : lower
    if (!cuts.length) return
    const original = rank(cuts, radians)
    const cache = new Map<number,number>()
    return degree => {
      const known = cache.get(degree)
      if (known !== undefined) return known
      const order = rank(cuts, radians, degree) - original
      cache.set(degree, order)
      return order
    }
  }
}

// Bound the entire movement on the unit semicircle before testing
// other supports. Limit this filter to a provisional assignment. If a
// single possible contact survives, the planner reconsiders *all*
// candidates, since an adjusted tip can travel outside the first box.
export function unitSweep(radians: number, degrees: number) {
  const angles = new AngularCuts(0,96,0n,0n,1n)
  angles.split(0,radians,0,false,undefined,degrees)
  const {start,end} = angles.ends[0]!
  // On this grid each quotient truncates by less than one unit.
  // The only nonrational tips have |u/w|, |v/w| <= 1 and use a
  // square root rounded down by less than a unit. Rational proxies
  // have absolute error <= 8 * 2^-96. Three units cover all terms.
  const unit = 1n << 50n
  function coords(p: Point) {
    const root = floorRoot(p.r * unit * unit)
    return {
      x:Number((p.x*unit + p.u*root)/p.w),
      y:Number((p.y*unit + p.v*root)/p.w),
    }
  }
  const a=coords(start), b=coords(end), scale=Number(unit)
  const box={
    left:(Math.min(a.x,b.x)-3)/scale, right:(Math.max(a.x,b.x)+3)/scale,
    low:(Math.min(a.y,b.y)-3)/scale, high:(Math.max(a.y,b.y)+3)/scale,
  }
  // x is monotone. y can turn at the vertical diameter.
  if ((Math.abs(radians) < Math.PI/2) !== (Math.abs(degrees) < 90)) {
    if (radians < 0) box.low = -1
    else box.high = 1
  }
  return box
}
