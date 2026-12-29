// Outward-rounded fixed-point bounds. All internal integers represent
// multiples of 1/S. Only the public result uses the requested output grid.
type Interval = {lo: bigint; hi: bigint}

const quarterPi = new Map<number, Interval>()

// All uses below have a nonnegative numerator and a positive denominator.
function ceil(n: bigint, d: bigint): bigint {
  return (n + d - 1n) / d
}

// atan(1/q) = sum (-1)^i / ((2i+1) q^(2i+1)). The first omitted
// term is strictly below one unit and bounds the entire signed tail.
function reciprocalAtan(q: bigint, S: bigint): Interval {
  let lo = 0n, hi = 0n, power = q
  for (let j = 1n; ; j += 2n) {
    const term = S / (j * power)
    if ((j & 2n) === 0n) {
      lo += term
      hi += term + 1n
    } else {
      lo -= term + 1n
      hi -= term
    }
    if (!term) return {lo, hi}
    power *= q * q
  }
}

function piOverFour(bits: number, S: bigint): Interval {
  const cached = quarterPi.get(bits)
  if (cached) return cached
  // Machin's identity. Subtraction interchanges the two endpoints.
  const a = reciprocalAtan(5n, S), b = reciprocalAtan(239n, S)
  const result = {lo: 4n*a.lo - b.hi, hi: 4n*a.hi - b.lo}
  quarterPi.set(bits, result)
  return result
}

// Alternating Taylor series for x in [0,1]. The magnitude recurrence
// t_(j+2) = t_j x^2 / ((j+1)(j+2)) uses only positive factors.
// Once the next upper bound is at most one unit, include [0,1] with
// its proper sign for the whole remaining series, then stop.
function series(first: Interval, degree: bigint, square: Interval, shift: bigint): Interval {
  let {lo, hi} = first
  let a = lo, b = hi, subtract = true
  for (let j = degree + 1n; ; j += 2n) {
    const d = j * (j + 1n)
    // Divide by the power of two with a shift. For a positive integer
    // N, ceil(N/(S*d)) = 1 + floor(floor((N-1)/S)/d).
    a = ((a * square.lo) >> shift) / d
    const p = b * square.hi
    b = p ? 1n + ((p - 1n) >> shift) / d : 0n
    if (b <= 1n) return subtract ? {lo: lo-b, hi} : {lo, hi: hi+b}
    if (subtract) {
      lo -= b
      hi -= a
    } else {
      lo += a
      hi += b
    }
    subtract = !subtract
  }
}

/** Enclose 2^bits tan(pi num / (4 den)) for 0 <= num <= den, den > 0.
 * Width is at most four output units. No floating-point trigonometry. */
export function halfAngleInterval(num: bigint, den: bigint, bits: number): {lo: bigint; hi: bigint} {
  if (typeof num !== 'bigint' || typeof den !== 'bigint' || den <= 0n || num < 0n || num > den)
    throw new RangeError('Expected a rational number in [0, 1] with positive denominator')
  if (!Number.isInteger(bits) || bits < 1 || bits > 6144)
    throw new RangeError('Expected 1 to 6144 fractional bits')
  return adaptiveHalfAngleInterval(num, den, bits)
}

/** Extended grid for network endpoint isolation. The upper bound keeps
 * projected coordinates within the decimal graph replay budget. */
export function adaptiveHalfAngleInterval(num: bigint, den: bigint, bits: number): {lo: bigint; hi: bigint} {
  if (typeof num !== 'bigint' || typeof den !== 'bigint' || den <= 0n || num < 0n || num > den)
    throw new RangeError('Expected a rational number in [0, 1] with positive denominator')
  if (!Number.isInteger(bits) || bits < 1 || bits > 24576)
    throw new RangeError('Expected 1 to 24576 fractional bits')
  return witnessHalfAngleInterval(num, den, bits)
}

/** Internal comparison grid only. Never emit its doubled scale as a proxy. */
export function witnessHalfAngleInterval(num: bigint, den: bigint, bits: number): {lo: bigint; hi: bigint} {
  if (typeof num !== 'bigint' || typeof den !== 'bigint' || den <= 0n || num < 0n || num > den)
    throw new RangeError('Expected a rational number in [0, 1] with positive denominator')
  if (!Number.isInteger(bits) || bits < 1 || bits > 49152)
    throw new RangeError('Expected 1 to 49152 fractional bits')
  if (num === 0n) return {lo: 0n, hi: 0n}
  const scale = 1n << BigInt(bits)
  if (num === den) return {lo: scale, hi: scale}

  // Bucket precisions so the cache has at most ten entries. With P
  // working bits each atan and Taylor series uses at most P+2 terms.
  // The Taylor magnitude contracts by >= 2 at each step, so rounding
  // error in the final sum grows at most quadratically with P.
  let bucket = 96
  while (bucket < bits) bucket *= 2
  const work = bucket + 64, shift = BigInt(work), S = 1n << shift
  const pi = piOverFour(work, S)
  const x = {lo: pi.lo * num / den, hi: ceil(pi.hi * num, den)}
  const square = {lo: x.lo*x.lo / S, hi: ceil(x.hi*x.hi, S)}
  const sin = series(x, 1n, square, shift)
  const cos = series({lo: S, hi: S}, 0n, square, shift)
  if (cos.lo <= 0n) throw new RangeError('Cosine lower bound is not positive')
  // Monotonicity gives 0 <= sin(x) / cos(x) <= 1 over the input range.
  const lo = sin.lo <= 0n ? 0n : sin.lo * scale / cos.hi
  const hi = sin.hi >= cos.lo ? scale : ceil(sin.hi * scale, cos.lo)
  if (hi < lo || hi - lo > 4n) throw new RangeError('Angular enclosure exceeded its width budget')
  return {lo, hi}
}

// Binary splitting sums the first n terms of q atan(1/q). A block
// represents z -> T/Q + (P/Q) z. The next term is below one S-unit.
function splitAtan(q: bigint, work: number, S: bigint): Interval {
  const square=q*q
  function block(i:number,j:number):[bigint,bigint,bigint] {
    if (j===i+1) {
      const p=BigInt(2*i+1), d=(p+2n)*square
      return [-p,d,d]
    }
    const m=Math.floor((i+j)/2)
    const [p,d,t]=block(i,m), [a,b,c]=block(m,j)
    return [p*a,d*b,t*b+p*c]
  }
  const [,d,t]=block(0,Math.ceil(work/(q===5n?4:14)))
  const floor=S*t/(d*q)
  return {lo:floor-1n,hi:floor+2n}
}

let lastContactPi: {work:number; pi:Interval} | undefined

/** Internal contact comparison only. Never use this scale in the graph. */
export function contactHalfAngleInterval(num:bigint,den:bigint,bits:number): {lo:bigint;hi:bigint} {
  if (typeof num !== 'bigint' || typeof den !== 'bigint' || den <= 0n || num < 0n || num > den)
    throw new RangeError('Expected a rational number in [0, 1] with positive denominator')
  if (!Number.isInteger(bits) || bits<=49152 || bits>393216)
    throw new RangeError('Expected 49153 to 393216 contact bits')
  if (!num) return {lo:0n,hi:0n}
  const D=1n<<BigInt(bits)
  if (num===den) return {lo:D,hi:D}

  // Reduce the angle before summation. Each doubling expands interval
  // widths by at most four plus two rounding units on the positive arc.
  const k=Math.ceil(Math.sqrt(bits)), work=bits+3*k+128
  const shift=BigInt(work), S=1n<<shift
  if (lastContactPi?.work!==work) {
    const a=splitAtan(5n,work,S), b=splitAtan(239n,work,S)
    lastContactPi={work,pi:{lo:4n*a.lo-b.hi,hi:4n*a.hi-b.lo}}
  }
  const {pi}=lastContactPi, d=den<<BigInt(k)
  const x={lo:pi.lo*num/d,hi:ceil(pi.hi*num,d)}
  const up=(p:bigint)=>(p+S-1n)>>shift
  const square={lo:x.lo*x.lo>>shift,hi:up(x.hi*x.hi)}
  const sin=series(x,1n,square,shift)
  const cos=series({lo:S,hi:S},0n,square,shift)
  let sl=sin.lo<0n?0n:sin.lo, sh=sin.hi, cl=cos.lo, ch=cos.hi>S?S:cos.hi
  for (let i=0;i<k;i++) {
    if (cl<=0n) throw new RangeError('Cosine lower bound is not positive')
    sl=2n*sl*cl>>shift
    sh=up(2n*sh*ch)
    cl=(2n*cl*cl>>shift)-S
    ch=up(2n*ch*ch)-S
    if (sh>S) sh=S
  }
  if (cl<=0n) throw new RangeError('Cosine lower bound is not positive')
  const lo=sl*D/ch, hi=sh>=cl?D:ceil(sh*D,cl)
  if (hi<lo || hi-lo>4n) throw new RangeError('Angular enclosure exceeded its width budget')
  return {lo,hi}
}
