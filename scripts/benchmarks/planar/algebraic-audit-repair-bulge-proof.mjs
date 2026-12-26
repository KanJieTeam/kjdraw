// Replay a single outgoing tangent without solving for the bulge.
const limit=1n<<8192n
// Both parts of a reduced rational root divide the nonzero cross product
// (the leading and constant coefficients). Include room for the sign.
const maxLength=String(-2n*limit*limit).length

function check(ok,why) {
  if (!ok) throw new Error('invalid bulge '+why)
}

function vector(p) {
  check(p && typeof p==='object' && !Array.isArray(p),'vector')
  const {x,y}=p
  check(typeof x==='bigint' && x>-limit && x<limit &&
    typeof y==='bigint' && y>-limit && y<limit && (x || y),'vector')
  return [x,y]
}

function field(proof,key) {
  const desc=Object.getOwnPropertyDescriptor(proof,key)
  check(desc?.enumerable && Object.hasOwn(desc,'value'),'proof field '+key)
  return desc.value
}

function integer(s) {
  check(typeof s==='string' && s.length<=maxLength && /^-?[1-9][0-9]*$/.test(s),'integer')
  return BigInt(s)
}

function square(r) {
  // Test the root one bit at a time, independently of the solver's
  // Newton iteration. At bit b, r is the remainder after subtracting
  // a² and twice is 2ab, where a contains the accepted higher bits.
  let twice=0n
  for (let bit=1n<<BigInt((r.toString(2).length-1)&~1);bit;bit>>=2n) {
    const delta=twice+bit
    twice>>=1n
    if (r>=delta) {
      r-=delta
      twice+=bit
    }
  }
  return !r
}

function binaryKind(n,d,proof) {
  if (d & (d-1n)) return 'non-dyadic'
  // Express the magnitude in units of the least positive subnormal.
  const scaled=(n<0n?-n:n)<<1074n
  if (scaled%d) return 'below grid'
  const ticks=scaled/d
  if (ticks>=1n<<2098n) return 'overflow'
  const shift=BigInt(Math.max(0,ticks.toString(2).length-53))
  const mantissa=ticks>>shift
  if ((mantissa<<shift)!==ticks) return 'significand'

  // For normals the implicit leading bit adds one to the exponent field.
  // Subnormals have shift zero and no leading bit at position 52.
  const bits=(n<0n?1n<<63n:0n)+(shift<<52n)+mantissa
  const value=field(proof,'value')
  check(Number.isFinite(value),'value')
  const view=new DataView(new ArrayBuffer(8))
  view.setFloat64(0,value)
  check(view.getBigUint64(0)===bits,'binary64 bits')
  return 'exact'
}

export function verifyBulge(chord,target,turn,proof) {
  const [x,y]=vector(chord),[u,v]=vector(target)
  check(turn===1 || turn===-1,'turn')
  check(proof && typeof proof==='object' && !Array.isArray(proof),'proof')
  const kind=field(proof,'kind'),size=Reflect.ownKeys(proof).length
  const cross=x*v-y*u,dot=x*u+y*v
  if (!cross) {
    check(size===1 && kind===(dot>0n?'straight':'antipodal'),'parallel case')
    return
  }
  if (turn!==(cross>0n?-1:1)) {
    check(size===1 && kind==='wrong turn','turn case')
    return
  }
  if (kind==='irrational') {
    // cross*(1-k²) + 2*dot*k = 0 has discriminant 4 |chord|² |target|².
    check(size===1 && !square((x*x+y*y)*(u*u+v*v)),'irrational claim')
    return
  }

  check(size===(kind==='exact'?4:3),'fraction fields')
  const n=integer(field(proof,'numerator')),d=integer(field(proof,'denominator'))
  check(d>0n,'denominator')
  let a=n<0n?-n:n,b=d
  while (b) [a,b]=[b,a%b]
  check(a===1n,'unreduced fraction')

  // Cross and dot of d² T with target. The second root points backwards.
  const along=d*d-n*n,normal=-2n*n*d
  check(along*cross-normal*dot===0n && along*dot+normal*cross>0n,'tangent direction')
  check(kind===binaryKind(n,d,proof),'representation')
}
