import { KJValidationError } from '../errors.js'
import { DEFAULT_TOLERANCE, KJTolerance, type KJToleranceOptions } from './tolerance.js'
import type { Point2, Point2Input, XYCoordinates } from './vector2.js'

// JS callers can also pass serialized settings, without class methods.
// Validate and fill missing fields before either the filter or exact path.
export function primitiveTolerance(value?: KJToleranceOptions): KJTolerance {
  if (value == null || value === DEFAULT_TOLERANCE) return DEFAULT_TOLERANCE
  return new KJTolerance(value)
}

// Predicates operate on supplied binary64 coordinates. In particular, null
// must not turn into a zero coordinate when switching between JS and WASM.
export function primitivePoint(value: Point2Input, label = 'point'): Point2 {
  const p = value as XYCoordinates
  const x = Array.isArray(value) ? value[0] : p?.x
  const y = Array.isArray(value) ? value[1] : p?.y
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    throw new KJValidationError(`${label} must contain finite x/y coordinates`)
  }
  return [x, y]
}

const binary64 = new DataView(new ArrayBuffer(8))

// Finite binary64 as mantissa * 2^exponent. Small integers already sit
// on the unit grid. For fractions, skip trailing zeros in one or two words.
export function dyadic(value: number): [bigint, number] {
  if (Number.isSafeInteger(value)) return [BigInt(value), 0]
  if (!Number.isFinite(value)) throw new KJValidationError('Expected a finite binary64 value')
  binary64.setFloat64(0, Math.abs(value))
  const top = binary64.getUint32(0), low = binary64.getUint32(4)
  const exponent = top >>> 20
  const high = (top & 0xfffff) | (exponent ? 0x100000 : 0)
  const zeros = low ? 31 - Math.clz32(low & -low) : 63 - Math.clz32(high & -high)
  const mantissa = BigInt(high * 2 ** 32 + low) >> BigInt(zeros)
  return [value < 0 ? -mantissa : mantissa, (exponent || 1) - 1075 + zeros]
}

// Lift before subtraction. On this grid, one represents 1 and margin
// represents distanceFor(1), including the floor on the relative scale.
export function exactGrid<T extends number[]>(tolerance: KJTolerance, ...values: T) {
  const parts = values.map(dyadic)
  const floor = dyadic(Math.max(tolerance.absolute, tolerance.relative))
  const ratio = dyadic(tolerance.relative)
  const scale = Math.min(0, floor[1], ratio[1], ...parts.map(([, e]) => e))
  const lift = ([m, e]: [bigint, number]) => m << BigInt(e - scale)
  const one = 1n << BigInt(-scale)
  const margin = lift(floor), relative = lift(ratio)
  const grid = parts.map(lift) as { [K in keyof T]: bigint }
  // Both the determinant and the product of lengths have squared units.
  const zeroDet = (det: bigint, lengthProductSquared: bigint) =>
    (det < 0n ? -det : det) <= margin * one || (det * one) ** 2n <= relative ** 2n * lengthProductSquared
  return { grid, scale, one, margin, relative, zeroDet }
}

export function exactOrientation(a: Point2, b: Point2, c: Point2, tolerance: KJTolerance): -1 | 0 | 1 {
  const { grid, zeroDet } = exactGrid(tolerance, ...a, ...b, ...c)
  const [ax, ay, bx, by, cx, cy] = grid
  const abx = bx - ax, aby = by - ay, acx = cx - ax, acy = cy - ay
  const det = abx * acy - aby * acx
  const product = (abx * abx + aby * aby) * (acx * acx + acy * acy)
  return zeroDet(det, product) ? 0 : det > 0n ? 1 : -1
}
