// Enclose the area of a closed bulged polyline on the binary grid of
// the supplied coordinates. Sum equal and opposite arcs before evaluating
// transcendental terms. Only round when both bounds give the same double.
import { KJValidationError } from '../errors.js'
import { dyadic } from './primitive-input.js'
import { roundedRatio } from './dyadic-ratio.js'
import type { Point2 } from './vector2.js'

type Interval = readonly [bigint, bigint]

// For x in [0,1/2] retain a lower integer bound on each scaled power.
// Truncation loses less than 1 + 1/4 + ... = 4/3 units per power.
// Dividing by an integer denominator and truncating costs <3 units
// total per term. At power zero the alternating tail costs <2 more.
function series(n: bigint, d: bigint, unit: bigint, area: boolean): Interval {
  const num = n * n, den = d * d
  let power = area ? unit : unit * n / d
  let sum = 0n, error = 2n
  for (let j = 1n; power; j += 2n) {
    // atan(x) uses 1/j. The area series uses
    // 1/((2-j)j(j+2)) for j=1,3,5,... with alternating signs.
    const divisor = area ? (2n - j) * j * (j + 2n) : j
    const term = power / divisor
    sum += j % 4n === 1n ? term : -term
    error += 3n
    power = power * num / den
  }
  return [sum - error, sum + error]
}

// Segment area divided by squared chord is
// ((1+b²)² atan(b) - b(1-b²)) / (8b²) for a positive bulge b.
// For shallow arcs, expand before subtracting and factor out b.
// For larger arcs reduce atan to arguments no greater than 1/2.
function coefficient(b: number, unit: bigint, quarterPi: () => Interval): [bigint, bigint, number] {
  const [m, e] = dyadic(b)
  const n = m << BigInt(Math.max(0, e)), d = 1n << BigInt(Math.max(0, -e))
  if (b <= 0.5) {
    const [lo, hi] = series(n, d, unit, true)
    return [m * lo, m * hi, e]
  }
  const [p, q] = quarterPi()
  let low: bigint, high: bigint
  if (b >= 2) {
    const [lo, hi] = series(d, n, unit, false)
    low = 2n * p - hi
    high = 2n * q - lo
  } else {
    const [lo, hi] = series(n >= d ? n - d : d - n, n + d, unit, false)
    low = p + (n >= d ? lo : -hi)
    high = q + (n >= d ? hi : -lo)
  }
  const u = n * n, v = d * d
  const factor = (u + v) ** 2n, sub = n * d * (v - u) * unit, den = 8n * u * v
  return [(factor * low - sub) / den, (factor * high - sub + den - 1n) / den, 0]
}

export function bulgedArea(points: readonly Point2[], bulges: readonly number[]): number {
  let grid = 0
  const coordinates = points.map(([x, y]) => {
    const [a, i] = dyadic(x), [b, j] = dyadic(y)
    grid = Math.min(grid, i, j)
    return [a, i, b, j] as const
  })
  const scaled = coordinates.map(([x, i, y, j]) => [x << BigInt(i - grid), y << BigInt(j - grid)] as const)
  const weights = new Map<number, bigint>()
  let twice = 0n
  for (let i = 0; i < scaled.length; i++) {
    const [x, y] = scaled[i]!, [u, v] = scaled[(i + 1) % scaled.length]!
    twice += x * v - y * u
    const b = bulges[i]!, key = Math.abs(b)
    if (!Number.isFinite(b)) throw new KJValidationError('Expected a finite arc bulge')
    if (!b) continue
    const chord2 = (x - u) ** 2n + (y - v) ** 2n
    weights.set(key, (weights.get(key) ?? 0n) + (b < 0 ? -chord2 : chord2))
  }
  for (let bits = 96; bits <= 6144; bits *= 2) {
    const unit = 1n << BigInt(bits)
    let pi: Interval | undefined
    function quarterPi(): Interval {
      if (!pi) {
        // Machin's identity gives pi/4 directly.
        const [a, b] = series(1n, 5n, unit, false)
        const [c, d] = series(1n, 239n, unit, false)
        pi = [4n * a - d, 4n * b - c]
      }
      return pi
    }
    let low = twice * (unit >> 1n), high = low, floor = 0
    for (const [b, w] of weights) {
      if (!w) continue
      const [lo, hi, exponent] = coefficient(b, unit, quarterPi)
      if (exponent < floor) {
        low <<= BigInt(floor - exponent)
        high <<= BigInt(floor - exponent)
        floor = exponent
      }
      const weight = w << BigInt(exponent - floor)
      low += weight * (weight < 0 ? hi : lo)
      high += weight * (weight < 0 ? lo : hi)
    }
    const scale = 2 * grid + floor - bits
    const lower = roundedRatio(low, 1n, scale), upper = roundedRatio(high, 1n, scale)
    if (Object.is(lower, upper)) {
      if (!Number.isFinite(lower)) throw new KJValidationError('Signed area exceeds binary64 range')
      return lower
    }
  }
  throw new KJValidationError('Cannot certify the rounded arc area within the precision budget')
}
