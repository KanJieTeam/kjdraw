import { KJValidationError } from '../errors.js'
import { arcRadians, resolveArcDegrees, sourceArcDegrees } from './arc-angle-units.js'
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
  result.startAngle = transformAngle(matrix, a)
  result.endAngle = transformAngle(matrix, b)
  delete result.startAngleDegrees
  delete result.endAngleDegrees
  // The comparison is periodic and includes the clockwise reversal.
  // A mixed radian/degree difference is a multiple of
  // 2^-1074 * 2^-50 / 360, since binary64 tau is a multiple of
  // 2^-50. Scale by 2^64 to distinguish every nonzero phase from
  // zero even when the unscaled difference is below one subnormal.
  const scale = 2 ** 64
  const before = directedArc(a, b, !!p.clockwise, scale, degrees.startAngleDegrees, degrees.endAngleDegrees)
  const after = directedArc(Number(result.startAngle), Number(result.endAngle), !!result.clockwise, scale)
  if ((before === 0) !== (after === 0)) {
    throw new KJValidationError('ARC transform would collapse distinct endpoints or split a coincident pair')
  }
  if (Math.abs(before - after) > scale * Math.PI) {
    throw new KJValidationError('ARC transform would switch the sweep by more than half a turn')
  }
  return result
}
