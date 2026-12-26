import { KJValidationError } from '../errors.js'

// A DXF angle is a binary64 fraction of a 360 degree turn. The drawing
// payload still uses SDK radians. Keep the original value for topology
// and exchange only while it agrees with the current endpoint.
export function arcRadians(degrees: number): number {
  const scaled = degrees * Math.PI
  return Number.isFinite(scaled) ? scaled / 180 : (degrees % 360) * Math.PI / 180
}

export function sourceArcDegrees(source: unknown, start: number, end: number) {
  const s = source as { format?: unknown; arcDegrees?: unknown } | null
  const pair = s?.format === 'DXF' ? s.arcDegrees : undefined
  if (!Array.isArray(pair) || pair.length !== 2) return {}
  const [a, b] = pair
  return {
    ...(Number.isFinite(a) && arcRadians(a) === start ? { startAngleDegrees: a as number } : {}),
    ...(Number.isFinite(b) && arcRadians(b) === end ? { endAngleDegrees: b as number } : {}),
  }
}

// Explicit SDK degree companions are a contract, unlike cached DXF
// metadata. Report inconsistent input instead of dropping a partial
// turn whose two degrees happen to decode to the same binary64 radian.
export function resolveArcDegrees(source: unknown, payload: object, start: number, end: number) {
  // PROPERTIES can change a degree by one ULP without changing the
  // decoded radian. The explicit endpoint overrides its own source tag.
  const result: { startAngleDegrees?: number; endAngleDegrees?: number } = sourceArcDegrees(source, start, end)
  for (const key of ['startAngleDegrees', 'endAngleDegrees'] as const) {
    if (!Object.hasOwn(payload, key)) continue
    const d = (payload as Record<string, unknown>)[key]
    const radians = key === 'startAngleDegrees' ? start : end
    if (typeof d !== 'number' || !Number.isFinite(d) || arcRadians(d) !== radians) {
      throw new KJValidationError('ARC degrees disagree with SDK radians')
    }
    result[key] = d
  }
  return result
}

// Binary64 PI = 884279719003555 * 2^-48. After cancelling 5 with
// 180, a dyadic radian value has a dyadic degree image exactly when
// its significand is divisible by the remaining odd factor. The
// quotient of a 53-bit significand by this factor is at most 50.
// Both operations in the exact branch therefore fit without rounding
// whenever the result is finite, including for subnormal inputs.
const oddFactor = (Math.PI / 5) * 2 ** 48
const bits = new DataView(new ArrayBuffer(8))
export function exactDegrees(radians: number) {
  bits.setFloat64(0, radians)
  const hi = bits.getUint32(0) & 0x7fffffff
  const m = ((hi & 0xfffff) + (hi < 0x100000 ? 0 : 0x100000)) * 2 ** 32 + bits.getUint32(4)
  if (m % oddFactor !== 0) return undefined
  const degrees = (radians / (Math.PI / 5)) * 36
  return Number.isFinite(degrees) ? degrees : ((radians % (2 * Math.PI)) / (Math.PI / 5)) * 36
}

// For an edited endpoint, try the adjacent degree value on the side
// indicated by the reader before accepting a lossy conversion. Never
// merge nearby angles by tolerance.
export function arcDegrees(radians: number): number {
  const exact = exactDegrees(radians)
  if (exact !== undefined) return exact
  const angle = radians * 180 / Math.PI
  if (!Number.isFinite(angle)) return (radians % (2 * Math.PI)) * 180 / Math.PI
  const decoded = arcRadians(angle)
  if (decoded === radians) return angle
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, angle)
  const step = (decoded < radians) === (angle > 0) ? 1n : -1n
  view.setBigUint64(0, view.getBigUint64(0) + step)
  const adjacent = view.getFloat64(0)
  return arcRadians(adjacent) === radians ? adjacent : angle
}
