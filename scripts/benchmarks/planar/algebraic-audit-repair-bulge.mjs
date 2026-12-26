const limit=1n<<8192n
const abs=n=>n<0n?-n:n
const bits=n=>n.toString(2).length

function components({x,y}) {
  if (typeof x!=='bigint' || typeof y!=='bigint') throw new TypeError('expected BigInt vector')
  if ((!x && !y) || abs(x)>=limit || abs(y)>=limit) throw new RangeError('invalid bulge vector')
  return [x,y]
}

// Start above the positive root and descend to its integer floor.
function isqrt(n) {
  let x=1n<<BigInt((bits(n)+1)>>1)
  for (;;) {
    const next=(x+n/x)>>1n
    if (next>=x) return x
    x=next
  }
}

function gcd(a,b) {
  while (b) [a,b]=[b,a%b]
  return a
}

function classify(n,d) {
  const common=gcd(abs(n),d)
  n/=common
  d/=common
  const fraction={numerator:String(n),denominator:String(d)}
  if (d&(d-1n)) return {kind:'non-dyadic',...fraction}

  // Factor k as odd * 2^exponent before converting either part to binary64.
  const low=n&-n
  const odd=n/low, exponent=bits(low)-bits(d)
  if (exponent < -1074) return {kind:'below grid',...fraction}
  const width=bits(abs(odd))
  if (exponent+width-1>1023) return {kind:'overflow',...fraction}
  if (width>53) return {kind:'significand',...fraction}
  return {kind:'exact',...fraction,value:Number(odd)*2**exponent}
}

export function solveBulge(chord,target,turn) {
  const [x,y]=components(chord), [u,v]=components(target)
  if (turn!==1 && turn!==-1) throw new RangeError('invalid bulge turn')
  const dot=x*u+y*v, cross=x*v-y*u
  if (!cross) return {kind:dot<0n?'antipodal':'straight'}
  // For noncollinear vectors the same-direction root has a strictly
  // positive denominator, so its sign is known even for irrational roots.
  if ((cross<0n?1:-1)!==turn) return {kind:'wrong turn'}
  const square=dot*dot+cross*cross, root=isqrt(square)
  if (root*root!==square) return {kind:'irrational'}
  return classify(-cross,dot+root)
}
