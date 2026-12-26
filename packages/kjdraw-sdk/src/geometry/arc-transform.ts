import { KJValidationError } from '../errors.js'
import { arcRadians, exactDegrees, resolveArcDegrees, sourceArcDegrees } from './arc-angle-units.js'
import { directedArc } from './arc-measure.js'
import type { AffineMatrix3Input } from './matrix3.js'

type Payload = Record<string, unknown>

function axisSign(matrix: AffineMatrix3Input) {
  const scale = Number(matrix[0])
  if (Number(matrix[1]) !== 0 || Number(matrix[2]) !== 0 || scale <= 0) return 0
  return Number(matrix[3]) === scale ? 1 : Number(matrix[3]) === -scale ? -1 : 0
}

// Make source angles available to the payload-only affine operator.
// A copy receives fresh provenance. Its angle hints must stand alone.
export function withArcTips(entity: { type: string; payload: Readonly<Payload>; source?: unknown }, inPlace?: AffineMatrix3Input) {
  const p = entity.payload
  if (entity.type !== 'ARC' || !entity.source || (inPlace && axisSign(inPlace) === 1)) return p
  return { ...sourceArcDegrees(entity.source, Number(p.startAngle), Number(p.endAngle)), ...p }
}

// Whole-payload grip changes and COPY payload patches can retain a
// previously valid degree companion after editing the radian field.
export function retireArcTips(previous: Payload, updated: Payload) {
  for (const key of ['startAngle', 'endAngle'] as const) {
    const field = key + 'Degrees', prior = previous[field]
    if (typeof prior === 'number' && updated[field] === prior &&
        arcRadians(prior) === previous[key] && updated[key] !== previous[key]) delete updated[field]
  }
}

// Reduce the original turn before transforming. Periodic aliases such
// as 30 and 390 degrees must always land on the same endpoint.
function centered(x: number, period: number) {
  const r = x % period
  return r >= period/2 ? r - period : r < -period/2 ? r + period : r
}

// Quarter-turn and reflected axes change an exact phase by a dyadic
// multiple of a quarter turn. Retain the degree only if the sum is exact.
function quadrantTip(matrix: AffineMatrix3Input, d: number) {
  const [a,b,c,e] = matrix.map(Number) as [number,number,number,number]
  let offset: number, sign: number
  if (b === 0 && c === 0 && a !== 0 && Math.abs(a) === Math.abs(e)) {
    offset = a < 0 ? 180 : 0
    sign = a === e ? 1 : -1
  } else if (a === 0 && e === 0 && b !== 0 && Math.abs(b) === Math.abs(c)) {
    offset = b > 0 ? 90 : -90
    sign = b === c ? -1 : 1
  } else return undefined
  const x = sign * d
  if (x + offset >= 180) offset -= 360
  else if (x + offset < -180) offset += 360
  const sum = x + offset
  const z = sum - x
  return (x - (sum - z)) + (offset - z) === 0 ? sum : undefined
}

export function transformArcTips(p: Payload, result: Payload, matrix: AffineMatrix3Input,
    transformAngle: (matrix: AffineMatrix3Input, angle: unknown) => number) {
  const sign = axisSign(matrix)
  const a = Number(p.startAngle), b = Number(p.endAngle)
  const degrees = resolveArcDegrees(undefined, p, a, b)
  if (sign) {
    // Translation, positive uniform scaling and horizontal reflection
    // need no trigonometric round trip, even for unwrapped angles.
    result.startAngle = sign * a
    result.endAngle = sign * b
    if (degrees.startAngleDegrees !== undefined) result.startAngleDegrees = sign * degrees.startAngleDegrees
    if (degrees.endAngleDegrees !== undefined) result.endAngleDegrees = sign * degrees.endAngleDegrees
    return result
  }
  function tip(angle: number, original: number | undefined) {
    const exact = original ?? exactDegrees(angle)
    const phase = exact === undefined ? undefined : centered(exact, 360)
    const d = phase === undefined ? undefined : quadrantTip(matrix, phase)
    const radians = phase === undefined ? centered(angle, 2*Math.PI) : arcRadians(phase)
    return { degrees: d, angle: d === undefined ? transformAngle(matrix, radians) : arcRadians(d) }
  }
  const start = tip(a, degrees.startAngleDegrees), end = tip(b, degrees.endAngleDegrees)
  if (a === b && (start.degrees === undefined || end.degrees === undefined) &&
      degrees.startAngleDegrees !== degrees.endAngleDegrees) {
    throw new KJValidationError('ARC transform would collapse distinct endpoints')
  }
  result.startAngle = start.angle
  result.endAngle = end.angle
  if (start.degrees !== undefined) result.startAngleDegrees = start.degrees
  else delete result.startAngleDegrees
  if (end.degrees !== undefined) result.endAngleDegrees = end.degrees
  else delete result.endAngleDegrees
  // The comparison is periodic and includes the clockwise reversal.
  // A mixed radian/degree difference is a multiple of
  // 2^-1074 * 2^-50 / 360, since binary64 tau is a multiple of
  // 2^-50. Scale by 2^64 to distinguish every nonzero phase from
  // zero even when the unscaled difference is below one subnormal.
  const scale = 2 ** 64
  const before = directedArc(a, b, !!p.clockwise, scale, degrees.startAngleDegrees, degrees.endAngleDegrees)
  const after = directedArc(start.angle, end.angle, !!result.clockwise, scale, start.degrees, end.degrees)
  if ((before === 0) !== (after === 0)) {
    throw new KJValidationError('ARC transform would collapse distinct endpoints or split a coincident pair')
  }
  if (Math.abs(before - after) > scale * Math.PI) {
    throw new KJValidationError('ARC transform would switch the sweep by more than half a turn')
  }
  return result
}
