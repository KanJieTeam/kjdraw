// Independent replay of a dyadic angle by rotating the supplied direction.
const limit=1n<<16384n

function check(ok,why) {
  if (!ok) throw new Error('invalid deflection '+why)
}

function fractionBits(cross,dot) {
  if (cross>=dot) return 68
  // Smallest k with cross * 2^k >= dot, including exact powers of two.
  const k=dot.toString(2).length-cross.toString(2).length
  return 68+k+((cross<<BigInt(k))<dot ? 1 : 0)
}

// Enclose scale*cos(x) or scale*sin(x)/x, with x² = square / 2^shift.
// Round the positive magnitudes outwards before alternating their signs.
function series(square,shift,scale,offset) {
  let lo=scale,hi=scale,a=scale,b=scale
  for (let j=offset+2n;;j+=2n) {
    const divisor=(j*(j-1n))<<shift
    a=a*square/divisor
    b=(b*square+divisor-1n)/divisor
    // For j >= 4 the next ratio is < 16/((j+1)(j+2)) < 1.
    // The entire omitted tail is bounded by this first omitted term.
    if (j>=4n && b<=1n) return [lo-1n,hi+1n]
    if (j&2n) {
      lo-=b
      hi-=a
    } else {
      lo+=a
      hi+=b
    }
  }
}

// At x = t / 2^bits, a*cos(x) - b*sin(x)/x has the sign of sin(theta-x).
// Factoring out x keeps the working precision relative even for tiny angles.
function compare(cross,dot,t,bits) {
  const a=cross<<bits,b=dot*t
  if (a<=b) return -1 // positive dot and theta < cross/dot <= x
  const square=t*t,shift=2n*bits
  // A positive rational x cannot have a rational tangent or be a pole.
  // Refine until the two possible signs separate, even next to a tick.
  for (let precision=96n;;precision*=2n) {
    const scale=1n<<precision
    const [c0,c1]=series(square,shift,scale,0n)
    const [s0,s1]=series(square,shift,scale,1n)
    if (a*c0>b*(b<0n?s0:s1)) return 1
    if (a*c1<b*(b<0n?s1:s0)) return -1
  }
}

// The normalized small-angle value is below 2^69 ticks. All others
// are at most pi * 2^68 ticks, so 22 digits suffice even with padding.
const decimal=s=>typeof s==='string' && s.length<=22 && /^(0|[1-9][0-9]*)$/.test(s)

export function verifyDeflection(cross,dot,bound) {
  check(typeof cross==='bigint' && cross>=0n && cross<limit &&
    typeof dot==='bigint' && dot>-limit && dot<limit && (cross || dot),'direction')
  check(bound && typeof bound==='object' && !Array.isArray(bound) &&
    Reflect.ownKeys(bound).length===3 && ['lo','hi','exponent'].every(key=>
      Object.prototype.propertyIsEnumerable.call(bound,key)),'bound')
  const {lo,hi,exponent}=bound
  if (!cross && dot>0n) {
    check(lo==='0' && hi==='0' && Object.is(exponent,0),'zero')
    return
  }
  check(decimal(lo) && decimal(hi),'endpoints')
  const bits=fractionBits(cross,dot)
  check(exponent===-bits,'exponent')
  const l=BigInt(lo),h=BigInt(hi)
  check(l>0n && h-l>=3n && h-l<=6n,'width')
  // Keep |theta-x| < pi even if the upper endpoint crosses pi.
  // For dot >= 0, theta <= pi/2 and x < 2. Otherwise theta > pi/2
  // and 0 < x < 4. Thus the rotation sign orders the angles directly.
  const shift=BigInt(bits)
  check(h<((dot<0n?4n:2n)<<shift),'range')
  check(compare(cross,dot,l+1n,shift)>0 && compare(cross,dot,h-1n,shift)<0,
    'enclosure or tick margin')
}
