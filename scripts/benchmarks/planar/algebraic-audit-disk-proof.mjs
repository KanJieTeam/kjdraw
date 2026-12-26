// Independent replay of angular disks. Only the rational turn determines
// the direction. Cache approximations, never a verdict about a given center.
const scales=new Map(),directions=new Map()

function series(bits) {
  if (scales.has(bits)) return scales.get(bits)
  const S=1n<<bits
  // pi/2 = 3 asin(1/2). The binomial series starts at 3/2 and
  // term j / term (j-1) = (2j-1)^2 / (8j(2j+1)) < 1/4.
  // After m terms the tail is < 2S/4^m <= 1/2. Backward floors
  // lose < 4/3 more, so 0 <= S*pi/2 - quarter < 2.
  let quarter=0n
  for (let j=bits/2n+2n;j>0n;j--)
    quarter=3n*S/2n+quarter*(2n*j-1n)**2n/(8n*j*(2n*j+1n))
  let degree=1n
  for (let factorial=1n;factorial<S;) factorial*=++degree
  const params={S,quarter,degree}
  if (scales.size>=64) scales.clear()
  scales.set(bits,params)
  return params
}

function direction(n,d,bits) {
  const key=`${n}/${d}/${bits}`
  if (directions.has(key)) return directions.get(key)
  const {S,quarter,degree}=series(bits)
  const q=(8n*n+d)/(2n*d),r=4n*n-q*d
  // Nearest quarter turn gives |r| <= d/2. The argument error
  // (hence chord error) is < 2/S including the final division.
  const a=quarter*(r<0n?-r:r)/d
  // Horner evaluation of exp(i*a/S), a/S < 1. The integral remainder
  // is bounded by 1/(degree+1)! < 1/S. Each step floors two nonnegative
  // products, losing < sqrt(2) scaled units in norm. Later multipliers
  // attenuate this to a total < sqrt(2) sum 1/j! < 5. Thus the final
  // Euclidean error is < (2+1+5)/S, including angle reduction.
  let x=S,y=0n
  for (let k=degree;k>0n;k--)
    [x,y]=[S-((a*y)>>bits)/k,((a*x)>>bits)/k]
  if (r<0n) y=-y
  for (let i=0n;i<q;i++) [x,y]=[-y,x]
  if (directions.size>=1024) directions.clear()
  directions.set(key,[x,y])
  return [x,y]
}

const integer=s=>typeof s==='string' && s.length<=8192 && /^-?\d+$/.test(s)

function check(n,d,disk,name) {
  const {precision,cos,sin,radius}=disk??{}
  if (radius!==10 || !Number.isInteger(precision) || precision<1 || precision>24576 ||
      !integer(cos) || !integer(sin)) throw new Error('invalid angular '+name)
  const x=BigInt(cos),y=BigInt(sin)
  // Compare in guard-bit units. Refine only if the error ball straddles
  // the boundary, e.g. a subnormal phase next to an axis.
  for (let guard=32n;guard<=4096n;guard*=2n) {
    const [c,s]=direction(n,d,BigInt(precision)+guard)
    const distance2=((x<<guard)-c)**2n+((y<<guard)-s)**2n
    const limit=10n<<guard
    if (distance2<=(limit-8n)**2n) return
    if (distance2>=(limit+8n)**2n) throw new Error('direction outside angular '+name)
  }
  throw new Error('inconclusive angular '+name)
}

export function verifyDisks(angles) {
  for (const {evidence:{turn,exact,disk,orderDisk}} of angles) {
    if (exact===true && disk===undefined && orderDisk===undefined) continue
    if (exact!==false || !Array.isArray(turn) || turn.length!==2 || !turn.every(integer))
      throw new Error('invalid angular disk evidence')
    const [n,d]=turn.map(BigInt)
    if (n<0n || n>=d) throw new Error('invalid angular disk turn')
    check(n,d,disk,'disk')
    if (orderDisk!==undefined) check(n,d,orderDisk,'orderDisk')
  }
}
