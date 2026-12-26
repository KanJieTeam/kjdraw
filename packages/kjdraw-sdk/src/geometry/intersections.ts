import { quadraticRounder, roundedRatio } from './dyadic-ratio.js'
import { KJValidationError } from '../errors.js'
import { invokeGeometryBackend } from './backend.js'
import { DEFAULT_TOLERANCE, type KJTolerance } from './tolerance.js'
import { dyadic, exactGrid, exactOrientation, primitivePoint, primitiveTolerance } from './primitive-input.js'
import { type Point2, type Point2Input } from './vector2.js'

export type LineDomain = 'line' | 'ray' | 'segment'
export type KJIntersectionKind = 'none' | 'point' | 'overlap'
export type Orientation = -1 | 0 | 1

export interface LineLineIntersectionOptions {
  tolerance?: KJTolerance
  modeA?: LineDomain
  modeB?: LineDomain
}

export interface LineCircleIntersectionOptions {
  tolerance?: KJTolerance
  mode?: LineDomain
}

export interface CircleCircleIntersectionOptions {
  tolerance?: KJTolerance
}

export interface OrientationOptions {
  tolerance?: KJTolerance
}

export interface KJIntersectionResult {
  kind: KJIntersectionKind
  points: Point2[]
  parametersA: number[]
  parametersB: number[]
  infinite?: boolean
}

export interface ClosestPointOnCircleResult {
  point: Point2
  distance: number
  angle: number
}

const none = (): KJIntersectionResult => ({
  kind: 'none',
  points: [],
  parametersA: [],
  parametersB: [],
})

const abs = (x: bigint) => x < 0n ? -x : x
const min = (a: bigint, b: bigint) => a < b ? a : b
const max = (a: bigint, b: bigint) => a > b ? a : b
const square = (x: bigint) => x * x

function lineDomain(mode: LineDomain): LineDomain {
  if (mode === 'segment' || mode === 'ray' || mode === 'line') return mode
  throw new KJValidationError(`Unknown line domain: ${String(mode)}`)
}

function checkedIntersection(label: string, result: KJIntersectionResult): KJIntersectionResult {
  const [first, second] = result.points
  if (!result.parametersA.every(Number.isFinite) || !result.parametersB.every(Number.isFinite) ||
      !result.points.every(point => point.every(Number.isFinite)) ||
      (first && second && first[0] === second[0] && first[1] === second[1])) {
    throw new KJValidationError(`${label} intersection cannot be represented by distinct finite points`)
  }
  return result
}

function intersectLineLineReference2(
  a0: Point2Input,
  a1: Point2Input,
  b0: Point2Input,
  b1: Point2Input,
  options: LineLineIntersectionOptions = {},
): KJIntersectionResult {
  const tolerance = primitiveTolerance(options.tolerance)
  const modeA = lineDomain(options.modeA ?? 'segment')
  const modeB = lineDomain(options.modeB ?? 'segment')
  const p0 = primitivePoint(a0), p1 = primitivePoint(a1)
  const q0 = primitivePoint(b0), q1 = primitivePoint(b1)
  if (lineLineMiss(p0, p1, q0, q1, modeA, modeB, tolerance)) return none()
  const { grid, scale, one, margin, relative, zeroDet } =
    exactGrid(tolerance, ...p0, ...p1, ...q0, ...q1)
  const [x, y, ax, ay, bx, by, ex, ey] = grid
  const rx = ax - x, ry = ay - y, sx = ex - bx, sy = ey - by
  const rr = square(rx) + square(ry), ss = square(sx) + square(sy)
  if (rr <= margin * one || ss <= margin * one) {
    throw new KJValidationError('Line intersection requires non-zero directions')
  }
  // Every denominator is positive. Round coordinates directly from the
  // rational point, even when different parameters round to the same value.
  function result(d: bigint, numerators: bigint[], other?: bigint): KJIntersectionResult {
    return checkedIntersection('Line-line', {
      kind: numerators.length === 1 ? 'point' : 'overlap',
      points: numerators.map(n => [
        roundedRatio(x * d + rx * n, d, scale),
        roundedRatio(y * d + ry * n, d, scale),
      ]),
      parametersA: numerators.map(n => roundedRatio(n, d, 0)),
      parametersB: other === undefined ? [] : [roundedRatio(other, d, 0)],
    })
  }
  const ox = bx - x, oy = by - y
  const det = rx * sy - ry * sx
  const sign = det < 0n ? -1n : 1n, d = abs(det)
  const a = sign * (ox * sy - oy * sx), b = sign * (ox * ry - oy * rx)
  let project = zeroDet(d, rr * ss)
  if (project && (d || b)) {
    // At least one defining span must straddle the other support. A ray
    // or line can meet that span beyond its direction point. Clip the
    // remaining parameter below, before any rounding or construction.
    const inA = a >= 0n && a <= d, inB = b >= 0n && b <= d
    const crossing = d !== 0n && (inA || inB) &&
      (inA || modeA !== 'segment') && (inB || modeB !== 'segment')
    const near = (cross: bigint, length2: bigint, distance2: bigint) =>
      zeroDet(cross, length2 * max(square(one), distance2))
    // Even for lines and rays, both directions must agree on alignment.
    // The nearest endpoint makes the relative scale invariant on reversal.
    const p = square(ox) + square(oy)
    const q = square(ex - x) + square(ey - y)
    const u = square(bx - ax) + square(by - ay)
    const v = square(ex - ax) + square(ey - ay)
    project = near(b, rr, min(p, u)) && near(b - d, rr, min(q, v)) &&
      near(a, ss, min(p, q)) && near(a - d, ss, min(u, v))
    if (!project && !crossing) return none()
  }
  if (project) {
    // Opposite rays bound a finite interval by their two origins. Pick the
    // same axis in either order, even when the directions straddle 45°.
    const rays = modeA === 'ray' && modeB === 'ray'
    const useX = rays ? rx !== 0n && abs(rx * sx) >= abs(ry * sy) : abs(rx) >= abs(ry)
    const withSegment = modeA === 'segment' || modeB === 'segment'
    function clip(axis: bigint, from: bigint, to: bigint, first: LineDomain, second: LineDomain) {
      const span = abs(axis)
      const direction = axis < 0n ? -1n : 1n
      const t0 = direction * from, t1 = direction * to
      // A ray inherits its direction from the signed projection on A.
      // Missing bounds mean infinity, never a large finite sentinel.
      let start: bigint | undefined = min(t0, t1)
      let end: bigint | undefined = max(t0, t1)
      if (t0 !== t1) {
        if (second === 'line' || (second === 'ray' && t1 < t0)) start = undefined
        if (second === 'line' || (second === 'ray' && t1 > t0)) end = undefined
      }
      if (first !== 'line') start = max(0n, start ?? 0n)
      if (first === 'segment') end = min(span, end ?? span)
      if (start === undefined || end === undefined) return 'infinite' as const
      // For a gap both parameter domains must accept the contact. Compare in
      // projected units without dividing, using each operand's own origin.
      let epsilon = margin * span
      if (start > end) {
        epsilon = max(epsilon, relative * max(abs(start), abs(end)))
        if (t0 !== t1) {
          const scaleB = max(abs(start - t0), abs(end - t0))
          epsilon = min(epsilon, max(margin * abs(t1 - t0), relative * scaleB))
        }
      } else if (rays && t0 !== t1) {
        // A positive overlap is a local span. For opposing rays, both
        // parameters must allow merging the two origins.
        epsilon = min(epsilon, margin * abs(t1 - t0))
      }
      const gap = (start - end) * one
      if (gap > epsilon) return 'miss' as const
      return { start, end, span, collapse: -gap <= epsilon }
    }
    const primary = clip(useX ? rx : ry, useX ? ox : oy, useX ? ex - x : ey - y, modeA, modeB)
    if (primary === 'miss') return none()
    // Near 45° the other dominant axis may see a gap even if this one
    // overlaps. Check that axis too, without changing A's representation.
    const otherX = abs(sx) >= abs(sy)
    if (withSegment && useX !== otherX &&
        clip(otherX ? sx : sy, otherX ? -ox : -oy, otherX ? ax - bx : ay - by, modeB, modeA) === 'miss') {
      return none()
    }
    if (primary === 'infinite') {
      return { kind: 'overlap', points: [], parametersA: [], parametersB: [], infinite: true }
    }
    const { span, start, end, collapse } = primary
    return result(span, collapse ? [start] : [start, end])
  }
  if (!rootInDomain(a, 0n, 0n, d, modeA, tolerance) ||
      !rootInDomain(b, 0n, 0n, d, modeB, tolerance)) return none()
  return result(d, [a], b)
}

// Sign of a + b sqrt(d). Only opposite signs need a magnitude comparison.
function radical(a: bigint, b: bigint, d: bigint): number {
  if (b && d) {
    if (!a || (a < 0n) === (b < 0n)) return b < 0n ? -1 : 1
    const diff = square(a) - square(b) * d
    if (!diff) return 0
    if (diff < 0n) return b < 0n ? -1 : 1
  }
  return a === 0n ? 0 : a < 0n ? -1 : 1
}

// Evaluate the usual distanceFor(t) domain tolerance before rounding t.
// For relative < 1 the exact limits are -max(absolute,relative) and
// max(1 + absolute, 1 / (1 - relative)). Otherwise every t is admissible.
function rootInDomain(a: bigint, b: bigint, disc: bigint, d: bigint,
    mode: LineDomain, tolerance: KJTolerance) {
  if (mode === 'line') return true
  if (tolerance.relative >= 1) return true
  const [m, e] = dyadic(Math.max(tolerance.absolute, tolerance.relative))
  const scale = 1n << BigInt(Math.max(-e, 0))
  const margin = d * (m << BigInt(Math.max(e, 0)))
  if (radical(a * scale + margin, b * scale, disc) < 0) return false
  if (mode === 'ray' || radical((a - d) * scale - margin, b * scale, disc) <= 0) return true
  const [relative, exponent] = dyadic(tolerance.relative)
  const one = 1n << BigInt(-exponent)
  return radical(a * (one - relative) - d * one, b * (one - relative), disc) <= 0
}

function intersectLineCircleReference2(
  start: Point2Input,
  end: Point2Input,
  center: Point2Input,
  radius: number,
  options: LineCircleIntersectionOptions = {},
): KJIntersectionResult {
  const tolerance = primitiveTolerance(options.tolerance)
  const mode = lineDomain(options.mode ?? 'segment')
  const resolvedStart = primitivePoint(start)
  const resolvedEnd = primitivePoint(end)
  const resolvedCenter = primitivePoint(center)
  const resolvedRadius = Number(radius)
  if (!Number.isFinite(resolvedRadius) || resolvedRadius < 0) {
    throw new KJValidationError('Circle radius must be non-negative')
  }
  if (lineCircleMiss(resolvedStart, resolvedEnd, resolvedCenter, resolvedRadius, tolerance)) return none()
  const { grid, scale, one, margin } =
    exactGrid(tolerance, ...resolvedStart, ...resolvedEnd, ...resolvedCenter, resolvedRadius)
  const [x, y, ex, ey, cx, cy, r] = grid
  const dx = ex - x, dy = ey - y, u = cx - x, v = cy - y
  const length2 = square(dx) + square(dy)
  if (length2 <= margin * one) {
    throw new KJValidationError('Line-circle intersection requires a non-zero line')
  }
  // The line roots are (projection +/- sqrt(disc)) / length2.
  const projection = u * dx + v * dy
  const disc = square(r) * length2 - square(dx * v - dy * u)
  if (disc < 0n) return none()
  const baseX = x * length2 + dx * projection, baseY = y * length2 + dy * projection
  let round: ReturnType<typeof quadraticRounder> | undefined
  const points: Point2[] = [], parametersA: number[] = []
  for (const sign of disc ? [-1n, 1n] : [0n]) {
    if (!rootInDomain(projection, sign, disc, length2, mode, tolerance)) continue
    round ??= quadraticRounder(disc, length2)
    parametersA.push(round(projection, sign, 0))
    // Reconstruct each coordinate directly. A rounded parameter can be
    // identical for two distinct points on a very long segment.
    points.push([round(baseX, sign * dx, scale), round(baseY, sign * dy, scale)])
  }
  if (!points.length) return none()
  return checkedIntersection('Line-circle', { kind: 'point', points, parametersA, parametersB: [] })
}

function intersectCircleCircleReference2(
  centerA: Point2Input,
  radiusA: number,
  centerB: Point2Input,
  radiusB: number,
  options: CircleCircleIntersectionOptions = {},
): KJIntersectionResult {
  const tolerance = primitiveTolerance(options.tolerance)
  const resolvedCenterA = primitivePoint(centerA)
  const resolvedCenterB = primitivePoint(centerB)
  const resolvedRadiusA = Number(radiusA)
  const resolvedRadiusB = Number(radiusB)
  if (![resolvedRadiusA, resolvedRadiusB].every(value => Number.isFinite(value) && value >= 0)) {
    throw new KJValidationError('Circle radii must be non-negative')
  }
  if (circleCircleMiss(resolvedCenterA, resolvedRadiusA, resolvedCenterB, resolvedRadiusB, tolerance)) return none()
  const { grid, scale, one, margin, relative } =
    exactGrid(tolerance, ...resolvedCenterA, ...resolvedCenterB, resolvedRadiusA, resolvedRadiusB)
  const [x, y, bx, by, ra, rb] = grid
  const dx = bx - x, dy = by - y
  const d2 = square(dx) + square(dy), ra2 = square(ra), rb2 = square(rb)
  const sum = ra + rb, diff = abs(ra - rb)
  // Keep the extra factor of one² in epsilon²: relative * distance
  // can have twice as many fractional bits as either input.
  const one2 = square(one)
  const eps2 = max(square(margin) * one2, square(relative) * max(d2, max(ra2, rb2)))
  function pointContact(): KJIntersectionResult {
    const point: Point2 = !ra && !rb
      ? [roundedRatio(x + bx, 2n, scale), roundedRatio(y + by, 2n, scale)]
      : !ra ? [resolvedCenterA[0] + 0, resolvedCenterA[1] + 0]
        : [resolvedCenterB[0] + 0, resolvedCenterB[1] + 0]
    return { kind: 'point', points: [point], parametersA: [], parametersB: [] }
  }
  if (d2 * one2 <= eps2) {
    if (square(diff) * one2 > eps2) return none()
    if (!ra || !rb) return pointContact()
    return { kind: 'overlap', points: [], parametersA: [], parametersB: [], infinite: true }
  }

  const outer = square(sum) - d2, inner = d2 - square(diff)
  let disc = outer * inner
  if (disc < 0n) {
    // Both the squared gap (sqrt(d2) - boundary)² and the imaginary
    // half-chord squared (-disc / (4 d2)) must fit the tolerance.
    const boundary = outer < 0n ? sum : diff
    const gap = (d2 + square(boundary)) * one2 - eps2
    if (radical(gap, -2n * boundary * one2, d2) > 0 ||
        -disc * one2 > 4n * d2 * eps2) return none()
    disc = 0n
  }
  // After both tolerance checks, a point circle has just one possible
  // contact. The radical axis foot can even lie beyond binary64 range.
  if (!ra || !rb) return pointContact()
  const d = 2n * d2, n = d2 + ra2 - rb2
  const baseX = x * d + dx * n, baseY = y * d + dy * n
  const round = quadraticRounder(disc, d)
  const points: Point2[] = [[round(baseX, -dy, scale), round(baseY, dx, scale)]]
  if (disc) points.push([round(baseX, dy, scale), round(baseY, -dx, scale)])
  return checkedIntersection('Circle-circle', { kind: 'point', points, parametersA: [], parametersB: [] })
}

// Restrict the filter to a range where even the product of the two
// squared lengths stays normal for nonzero vectors.
function inFilterRange(value: number): boolean {
  const magnitude = Math.abs(value)
  return magnitude === 0 || (magnitude >= 1e-70 && magnitude <= 1e70)
}

// One-sided tests, matching kjcore's geometry/filters.rs. In this range
// the error in a determinant, including the differences, is below 4 EPS
// times the product of the two L1 norms. Allow for two determinants, the
// error bounds and the comparison. An uncertain result goes to exactGrid.
const filterGuard = 64 * Number.EPSILON

function lineLineMiss(a: Point2, b: Point2, c: Point2, d: Point2,
    modeA: LineDomain, modeB: LineDomain, t: KJTolerance): boolean {
  if ((modeA === 'line' && modeB === 'line') || t.relative > 0.5) return false
  const rx = b[0] - a[0], ry = b[1] - a[1]
  const sx = d[0] - c[0], sy = d[1] - c[1]
  const ox = c[0] - a[0], oy = c[1] - a[1]
  const det = rx * sy - ry * sx, den = Math.abs(det)
  const sign = det < 0 ? -1 : 1
  const na = sign * (ox * sy - oy * sx), nb = sign * (ox * ry - oy * rx)
  // The rounded parameters can only request the exact path here.
  const checkA = modeA !== 'line' && (na < 0 || (modeA === 'segment' && na > den))
  const checkB = modeB !== 'line' && (nb < 0 || (modeB === 'segment' && nb > den))
  if (!checkA && !checkB) return false
  const margin = Math.max(t.absolute, t.relative)
  if (![rx, ry, sx, sy, ox, oy].every(inFilterRange) ||
      rx * rx + ry * ry <= 2 * margin || sx * sx + sy * sy <= 2 * margin) return false
  const r = Math.abs(rx) + Math.abs(ry), s = Math.abs(sx) + Math.abs(sy)
  const offset = Math.abs(ox) + Math.abs(oy)
  const scale = r * s
  // Never shortcut the near-parallel projection convention.
  if (den <= 2 * Math.max(margin, Math.max(t.relative, filterGuard) * scale)) return false
  // The true denominator is < 2*den. For relative <= 1/2 a segment's
  // allowed parameters lie in [-margin, 1 + 2*margin].
  const padA = filterGuard * (scale + offset * s) + 4 * margin * den
  const padB = filterGuard * (scale + offset * r) + 4 * margin * den
  return (checkA && (na < -padA || na > den + padA)) ||
    (checkB && (nb < -padB || nb > den + padB))
}

function lineCircleMiss(a: Point2, b: Point2, c: Point2, radius: number, t: KJTolerance): boolean {
  const x = b[0] - a[0], y = b[1] - a[1], u = c[0] - a[0], v = c[1] - a[1]
  const length2 = x * x + y * y
  const area = Math.abs(x * v - y * u)
  const reach = radius * Math.sqrt(length2)
  if (area <= reach || length2 <= 2 * Math.max(t.absolute, t.relative) ||
      ![x, y, u, v, radius].every(inFilterRange)) return false
  const scale = (Math.abs(x) + Math.abs(y)) * (Math.abs(u) + Math.abs(v))
  return area > reach + filterGuard * (scale + reach)
}

function circleCircleMiss(a: Point2, ra: number, b: Point2, rb: number, t: KJTolerance): boolean {
  const x = b[0] - a[0], y = b[1] - a[1]
  const distance = Math.sqrt(x * x + y * y)
  const small = Math.min(ra, rb), large = Math.max(ra, rb)
  if (distance <= ra + rb && large <= small + distance) return false
  if (![x, y, ra, rb].every(inFilterRange)) return false
  const scale = Math.max(distance, large)
  // Only exclude gaps exceeding the circle tolerance, inside or outside.
  const pad = filterGuard * scale + 2 * Math.max(t.absolute, t.relative * Math.max(scale, 1))
  return distance > ra + rb + pad || large > small + distance + pad
}

function orientationReference2(
  a: Point2Input,
  b: Point2Input,
  c: Point2Input,
  options: OrientationOptions = {},
): Orientation {
  const tolerance = primitiveTolerance(options.tolerance)
  const resolvedA = primitivePoint(a)
  const resolvedB = primitivePoint(b)
  const resolvedC = primitivePoint(c)
  const x = resolvedB[0] - resolvedA[0], y = resolvedB[1] - resolvedA[1]
  const u = resolvedC[0] - resolvedA[0], v = resolvedC[1] - resolvedA[1]
  if (inFilterRange(x) && inFilterRange(y) && inFilterRange(u) && inFilterRange(v)) {
    const left = x * v, right = y * u, det = left - right
    const bound = 8 * Number.EPSILON * (Math.abs(left) + Math.abs(right))
    const threshold = tolerance.distanceFor(Math.sqrt((x * x + y * y) * (u * u + v * v)))
    // Leave room for rounding in both the determinant and the threshold.
    if (Math.abs(det) > 2 * Math.max(bound, threshold)) return det > 0 ? 1 : -1
  }
  return exactOrientation(resolvedA, resolvedB, resolvedC, tolerance)
}

export function orientation2(
  a: Point2Input,
  b: Point2Input,
  c: Point2Input,
  options: OrientationOptions = {},
): Orientation {
  return invokeGeometryBackend('orientation2', [a, b, c, options], () => orientationReference2(a, b, c, options))
}

export function intersectLineLine2(
  a0: Point2Input,
  a1: Point2Input,
  b0: Point2Input,
  b1: Point2Input,
  options: LineLineIntersectionOptions = {},
): KJIntersectionResult {
  return invokeGeometryBackend(
    'intersectLineLine2',
    [a0, a1, b0, b1, options],
    () => intersectLineLineReference2(a0, a1, b0, b1, options),
  )
}

export function intersectLineCircle2(
  start: Point2Input,
  end: Point2Input,
  center: Point2Input,
  radius: number,
  options: LineCircleIntersectionOptions = {},
): KJIntersectionResult {
  return invokeGeometryBackend(
    'intersectLineCircle2',
    [start, end, center, radius, options],
    () => intersectLineCircleReference2(start, end, center, radius, options),
  )
}

export function intersectCircleCircle2(
  centerA: Point2Input,
  radiusA: number,
  centerB: Point2Input,
  radiusB: number,
  options: CircleCircleIntersectionOptions = {},
): KJIntersectionResult {
  return invokeGeometryBackend(
    'intersectCircleCircle2',
    [centerA, radiusA, centerB, radiusB, options],
    () => intersectCircleCircleReference2(centerA, radiusA, centerB, radiusB, options),
  )
}

export function closestPointOnCircle2(
  point: Point2Input,
  center: Point2Input,
  radius: number,
  tolerance: KJTolerance = DEFAULT_TOLERANCE,
): ClosestPointOnCircleResult {
  const resolvedPoint = primitivePoint(point)
  const resolvedCenter = primitivePoint(center)
  const resolvedRadius = Number(radius)
  if (!Number.isFinite(resolvedRadius) || resolvedRadius < 0) {
    throw new KJValidationError('Circle radius must be non-negative')
  }
  const { grid, scale, margin } = exactGrid(primitiveTolerance(tolerance), ...resolvedPoint, ...resolvedCenter, resolvedRadius)
  const [x, y, cx, cy, r] = grid
  const dx = x - cx, dy = y - cy
  const d2 = square(dx) + square(dy)
  let closest: Point2, distance: number, angle: number
  if (d2 <= square(margin)) {
    // The existing centre convention chooses the positive X direction.
    closest = [roundedRatio(cx + r, 1n, scale), roundedRatio(cy, 1n, scale)]
    distance = quadraticRounder(square(dx - r) + square(dy), 1n)(0n, 1n, scale)
    angle = 0
  } else {
    // c + r v / |v| and ||v| - r| share a radical. Neither calculation
    // needs to form an overflowing length or a rounded unit vector.
    const round = quadraticRounder(d2, d2)
    closest = [round(cx * d2, dx * r, scale), round(cy * d2, dy * r, scale)]
    distance = Math.abs(round(-r * d2, d2, scale))
    const vx = resolvedPoint[0] - resolvedCenter[0], vy = resolvedPoint[1] - resolvedCenter[1]
    angle = Number.isFinite(vx) && Number.isFinite(vy)
      ? Math.atan2(vy, vx)
      : Math.atan2(roundedRatio(dy, 2n, scale), roundedRatio(dx, 2n, scale))
  }
  if (!closest.every(Number.isFinite) || !Number.isFinite(distance)) {
    throw new KJValidationError('Closest point and distance must be representable as finite numbers')
  }
  return { point: closest, distance, angle }
}
