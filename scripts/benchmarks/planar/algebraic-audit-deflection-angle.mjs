// Outward-rounded integer intervals, in units of 2^-bits radians.
const outputBits=68, guard=16n, baseBits=BigInt(outputBits)+guard, limit=1n<<16384n
const ceilShift=(n,bits)=>-((-n)>>bits)
const subtract=([a,b],[c,d])=>[a-d,b-c]
const multiply=([lo,hi],k)=>[lo*k,hi*k]

// 0 <= n/d <= 1/2. Keep the odd powers at the same scale as the
// argument, so even a very small ratio needs only one large division
// per endpoint. The next power contracts by at least a factor of four
// before rounding, and the initial upper endpoint is at most 2^85.
function atanSmall(n,d,bits) {
  const scaled=n<<bits, shift=2n*bits
  let lower=scaled/d, upper=(scaled+d-1n)/d
  const squareLo=lower*lower, squareHi=upper*upper
  let lo=0n, hi=0n
  for (let odd=1n;;odd+=2n) {
    const positive=(odd&2n)===0n, b=(upper+odd-1n)/odd
    // The entire alternating tail lies between zero and its first term.
    if (b<=1n) return positive ? [lo,hi+b] : [lo-b,hi]
    const a=lower/odd
    if (positive) { lo+=a; hi+=b }
    else { lo-=b; hi-=a }
    lower=(lower*squareLo)>>shift
    upper=ceilShift(upper*squareHi,shift)
  }
}

// Machin's identity for pi/4. Reflections of the argument only need
// this constant when the requested exponent is -68 or -69.
const quarterPi=subtract(multiply(atanSmall(1n,5n,baseBits),4n),atanSmall(1n,239n,baseBits))

function angle(cross,dot,bits) {
  if (2n*cross<=dot) return atanSmall(cross,dot,bits)
  const quarter=multiply(quarterPi,1n<<(bits-baseBits))
  const x=dot<0n?-dot:dot
  const [n,d]=cross>x ? [x,cross] : [cross,x]
  // atan(t) = pi/4 - atan((1-t)/(1+t)) for 1/2 < t <= 1.
  let value=2n*n>d ? subtract(quarter,atanSmall(d-n,d+n,bits)) : atanSmall(n,d,bits)
  if (cross>x) value=subtract(multiply(quarter,2n),value)
  if (dot<0n) value=subtract(multiply(quarter,4n),value)
  return value
}

export function boundDeflection(cross,dot) {
  if (typeof cross!=='bigint' || typeof dot!=='bigint') throw new TypeError('expected BigInt cross and dot')
  if (cross<0n || cross>=limit || dot<=-limit || dot>=limit || (!cross && !dot)) {
    throw new RangeError('invalid deflection cross or dot')
  }
  if (!cross && dot>0n) return {lo:'0',hi:'0',exponent:0}

  let exponent=-outputBits
  if (cross<dot) {
    // The bit-length difference gives one of two possible binades.
    const gap=dot.toString(2).length-cross.toString(2).length
    exponent-=gap
    if ((cross<<BigInt(gap))<dot) exponent--
  }
  const [lo,hi]=angle(cross,dot,guard-BigInt(exponent))
  // Power widths stay <= 4 (next width <= width/4 + 1/2 + 2).
  // At most 44 terms of width <= 6, even with Machin and reflections
  // (combined factor <= 7*2*5+1), give less than one output tick.
  // Round outwards again, then reserve one full output tick at each end.
  return {lo:String((lo>>guard)-1n),hi:String(ceilShift(hi,guard)+1n),exponent}
}
