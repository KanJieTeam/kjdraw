// Independent audit of t = tan(pi * n / (4 d)). No construction-side
// constants, trigonometric intervals or floating-point evaluations.
type Range = {lo:bigint;hi:bigint}

// For q = 3 or 7, enclose atan(1/q) on a grid of step 1/S. A block
// [i,j) stores sum (-1)^k / ((2k+1) q^(2(k-i))) as a rational number.
// The omitted alternating tail has magnitude less than one grid unit.
function inverse(q:bigint,p:number,S:bigint) {
  const base=q*q
  function terms(i:number,j:number):[bigint,bigint] {
    if (j-i===1) return [i%2 ? -1n : 1n,BigInt(2*i+1)]
    const m=(i+j)>>>1
    const [a,b]=terms(i,m),[c,d]=terms(m,j)
    const v=d*base**BigInt(m-i)
    return [a*v+b*c,b*v]
  }
  const count=Math.ceil(p/(q===3n?3:5))
  const [a,b]=terms(0,count)
  const t=S*a/(b*q)
  return {lo:t-1n,hi:t+2n}
}

// 2 atan(1/3) + atan(1/7) is in (0,pi/2) and has tangent 1.
const constants=new Map<number,Range>()
function quarter(p:number,S:bigint) {
  const old=constants.get(p)
  if (old) return old
  const a=inverse(3n,p,S),b=inverse(7n,p,S)
  const pair={lo:2n*a.lo+b.lo,hi:2n*a.hi+b.hi}
  if (constants.size>=16) constants.clear()
  constants.set(p,pair)
  return pair
}

// Lambert's continued fraction with an explicit tail enclosure.
// For I_j = integral_0^1 (1-u^2)^j cos(xu) du, put
// F_j = I_(j+1) / (2(j+1) I_j). Then 0 < F_j <= 1/2 and
// F_j = 1/(2j+3 - x^2 F_(j+1)), tan(x) = x/(1 - x^2 F_0).
export function auditTangent(n:bigint,d:bigint,bits:number):Range {
  if (typeof n!=='bigint' || typeof d!=='bigint' || d<=0n || n<0n || n>d ||
      !Number.isInteger(bits) || bits<1 || (bits>393216 && bits!==397312))
    throw new RangeError('Invalid audit angle or grid')
  if (!n) return {lo:0n,hi:0n}
  const unit=1n<<BigInt(bits)
  if (n===d) return {lo:unit,hi:unit}

  const k=Math.ceil(Math.sqrt(bits+64)/2),p=bits+3*k+64
  const shift=BigInt(p),S=1n<<shift
  const pi=quarter(p,S),den=d<<BigInt(k)
  const down=pi.lo*n/den,up=(pi.hi*n+den-1n)/den
  const low=down*down>>shift,high=(up*up+S-1n)>>shift
  let a=0n,b=S/2n
  const one=S*S
  for (let j=Math.ceil(p/(2*k))-1;j>=0;j--) {
    const odd=BigInt(2*j+3)*S
    const l=odd-((high*b+S-1n)>>shift),h=odd-(low*a>>shift)
    if (l<=0n) throw new RangeError('Invalid continued fraction')
    a=one/h
    b=(one+l-1n)/l
  }
  const l=S-((high*b+S-1n)>>shift),h=S-(low*a>>shift)
  if (l<=0n) throw new RangeError('Invalid tangent divisor')
  a=S*down/h
  b=(S*up+l-1n)/l
  // tan(2x) is strictly increasing in tan(x) below the pole.
  for (let i=0;i<k;i++) {
    const u=one-a*a,v=one-b*b
    if (v<=0n) throw new RangeError('Invalid double angle')
    a=2n*one*a/u
    b=(2n*one*b+v-1n)/v
  }
  const scale=S/unit
  const lo=a/scale,hi=b>=S ? unit : (b+scale-1n)/scale
  if (lo<0n || hi<lo || hi-lo>2n) throw new RangeError('Unresolved tangent interval')
  return {lo,hi}
}
