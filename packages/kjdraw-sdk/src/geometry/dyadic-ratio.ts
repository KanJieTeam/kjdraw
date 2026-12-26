const abs = (x: bigint) => x < 0n ? -x : x
const exponentView = new DataView(new ArrayBuffer(8))
const chunkLimit = 1n << 1023n

// Positive integers only. Keep the leading chunk finite as a binary64.
// Conversion may round it up to the next power of two, so check the
// proposed leading bit against the integer itself.
function bitLength(x: bigint): number {
  let bits = 0
  while (x >= chunkLimit) {
    x >>= 1023n
    bits += 1023
  }
  exponentView.setFloat64(0, Number(x))
  const e = (exponentView.getUint32(0) >>> 20) - 1023
  return bits + e + (x >> BigInt(e) ? 1 : 0)
}

// Round (n / d) * 2^scale to binary64, ties to even. With a nonzero
// delta, certify the whole interval from n to n + delta in one division.
// NaN requests a narrower enclosure from quadraticRounder.
export function roundedRatio(n: bigint, d: bigint, scale: number, dBits = bitLength(d), delta = 0n): number {
  if (!n) return delta ? NaN : 0
  const negative = n < 0n
  let magnitude = negative ? -n : n
  // Start at the endpoint nearer zero so ULPs can only grow. Refine
  // across zero to preserve the sign even for results rounding to zero.
  if (delta && negative !== (delta < 0n)) {
    magnitude -= abs(delta)
    if (magnitude <= 0n) return NaN
  }
  let exponent = bitLength(magnitude) - dBits
  if ((magnitude << BigInt(-exponent)) < d) exponent--
  const unit = Math.max(-1074, scale + exponent - 52)
  const shift = scale - unit
  const top = shift > 0 ? magnitude << BigInt(shift) : magnitude
  const bottom = shift < 0 ? d << BigInt(-shift) : d
  const quotient = top / bottom
  const twiceRemainder = (top - quotient * bottom) << 1n
  const up = twiceRemainder > bottom || (twiceRemainder === bottom && (quotient & 1n))
  if (delta) {
    // The next midpoint is at least quotient + 1/2 (or + 3/2 if
    // rounded up). Strict containment leaves boundary ties to refinement.
    const twiceWidth = abs(delta) << BigInt(1 + Math.max(0, shift))
    if (twiceRemainder + twiceWidth >= (up ? 3n * bottom : bottom)) return NaN
  }
  const rounded = Number(up ? quotient + 1n : quotient) * 2 ** unit
  return negative ? -rounded : rounded
}

const min = (a: bigint, b: bigint) => a < b ? a : b
const square = (x: bigint) => x * x

// Integer Newton iteration from an upper bound. Stop at floor(sqrt(n))
// even when the last two candidates would alternate.
export function floorRoot(n: bigint): bigint {
  if (n < 2n) return n
  let root = 1n << BigInt(Math.ceil(bitLength(n) / 2))
  for (;;) {
    const step = (root - n / root + 1n) >> 1n
    if (step <= 0n) return root
    root -= step
  }
}

// Extend a positive prefix of floor(sqrt(n)) by the remaining bits.
// For each k-bit extension, seed <= sqrt(head) < seed + 2^k. One
// Newton step overshoots by (sqrt(head) - seed)^2 / (2 * seed) < 1
// since 2^k <= 2 * prefix. Its floor needs at most one correction.
function extendRoot(n: bigint, prefix: bigint, bits: bigint): bigint {
  while (bits) {
    const k = min(bits, BigInt(bitLength(prefix)))
    bits -= k
    const head = n >> (2n * bits)
    const seed = prefix << k
    const next = (seed + head / seed) >> 1n
    prefix = square(next) > head ? next - 1n : next
  }
  return prefix
}

const largeDiscriminant = 1n << 512n

// Share the square-root enclosure across both roots and all coordinates.
// Dropping 2k low bits before floorRoot gives floor(sqrt(D) / 2^k).
// For large D, start with 96 root bits and restore all dropped bits on
// ambiguity. Only nonsquares can then need fractional bits, and their
// irrational values eventually separate from every rounding midpoint.
export function quadraticRounder(discriminant: bigint, denominator: bigint) {
  const dBits = bitLength(denominator)
  let drop = discriminant >= largeDiscriminant ? BigInt(Math.ceil(bitLength(discriminant) / 2) - 96) : 0n
  let extra = 0n
  let lower = floorRoot(discriminant >> (2n * drop))
  let exact = (square(lower) << (2n * drop)) === discriminant
  return (a: bigint, b: bigint, scale: number) => {
    if (!b || !discriminant) return roundedRatio(a, denominator, scale, dBits)
    for (;;) {
      const numerator = (a << extra) + ((b * lower) << drop)
      const delta = exact ? 0n : b << drop
      const rounded = roundedRatio(numerator, denominator, scale - Number(extra), dBits, delta)
      if (!Number.isNaN(rounded)) return rounded
      const bits = drop || extra || 64n
      if (drop) drop = 0n
      else extra += bits
      lower = extendRoot(discriminant << (2n * extra), lower, bits)
      exact = !extra && square(lower) === discriminant
    }
  }
}
