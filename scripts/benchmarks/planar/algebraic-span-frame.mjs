// Uniform local coordinates for the bounded contour preview. All
// equalities are on the exact 2^-1074 grid, including subnormals.
import {binary,ensure} from './algebraic-audit-geometry.mjs'
import {neighbor} from './algebraic-audit-recovery-contact.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {inspectRecoveryImage,replayRecovery,restoreBulges} from './algebraic-audit-recovery.mjs'

const limit=1e9
function ticks(x) {
  const [n,e]=binary(x)
  return n<<BigInt(e+1074)
}
const min=(a,b)=>a<b?a:b
const max=(a,b)=>a>b?a:b
const bits=n=>(n<0n?-n:n).toString(2).length
const largest=ticks(Number.MAX_VALUE)

function exactAxis(values,origin,divisor) {
  if (!Number.isFinite(origin)) return false
  const offset=ticks(origin),d=BigInt(divisor)
  return values.every(x=>{
    const y=(x-origin)/divisor
    return Math.abs(y)<=limit && ticks(y)*d+offset===ticks(x) && y*divisor+origin===x
  })
}

// Search arbitrary binary64 origins after the simple offsets fail.
// In ticks, each distance |x-origin| must fit a 53-bit significand.
// Include x=0 to constrain the origin itself. Some extreme is farthest.
// Its distance lies between half the span and span + divisor*limit.
// Guess its binary spacing P, fixing origin modulo P. All distances
// then have a known low bit below P, or are multiples of P. In either
// case representability reduces to an interval about each x.
function latticeOrigin(values,divisor) {
  const a=values.map(ticks),width=ticks(limit)*BigInt(divisor)
  const lo=a.reduce(min,0n),hi=a.reduce(max,0n),span=hi-lo
  const word=(1n<<53n)-1n
  // At least one coordinate exceeds 1e9, hence P is even. Halving
  // requires a common tick parity for the original coordinates.
  if (divisor===2 && a.some(x=>(x-a[0])&1n)) return null
  for (let k=bits((span+1n)/2n)-53;k<=bits(span+width)-53;k++) {
    const P=1n<<BigInt(k)
    for (const end of [lo,hi]) {
      if (divisor===2 && ((a[0]-end)&1n)) continue
      const radius=x=>{
        const delta=x-end
        return word*(delta?min(P,delta & -delta):P)
      }
      let right=min(largest,radius(0n)),left=-right
      for (const x of a) {
        const r=min(width,radius(x))
        left=max(left,x-r)
        right=min(right,x+r)
        if (left>right) break
      }
      const t=left+((end-left)&(P-1n))
      if (t>right) continue
      const shift=Math.max(0,bits(t)-53)
      const origin=Number(t>>BigInt(shift))*2**(shift-1074)
      if (exactAxis(values,origin,divisor)) return origin
    }
  }
  return null
}

function axisOrigin(values,divisor) {
  let lo=0,hi=0
  for (const x of values) {
    lo=Math.min(lo,x)
    hi=Math.max(hi,x)
  }
  const within=lo>=-limit && hi<=limit
  if (within && divisor===1) return 0
  if (exactAxis(values,0,divisor)) return 0
  // Leave an already bounded axis untouched. Odd subnormal ticks
  // cannot be halved about zero without changing their coordinates.
  if (within) return null
  for (const x of [limit,-limit,2**29,-(2**29),values[0],lo/2+hi/2])
    if (exactAxis(values,x,divisor)) return x
  return latticeOrigin(values,divisor)
}

export function exactFrame(points) {
  ensure(Array.isArray(points),'invalid frame points')
  const xs=[],ys=[]
  for (const p of points) {
    ensure(Array.isArray(p) && p.length===2 && Number.isFinite(p[0]) &&
      Number.isFinite(p[1]),'invalid frame coordinate')
    xs.push(p[0])
    ys.push(p[1])
  }
  for (const divisor of [1,2]) {
    const x=axisOrigin(xs,divisor)
    if (x===null) continue
    const y=axisOrigin(ys,divisor)
    if (y!==null) return {origin:[x,y],divisor,
      points:xs.map((u,i)=>[(u-x)/divisor,(ys[i]-y)/divisor])}
  }
  return null
}

// An odd tick cannot survive division by two. Prefer returning to its
// nearest-even home, then an adjacent even tick. The replacement is a
// distinct certificate and must pass the entire one-step replay.
function evenTick(x,home) {
  if (x/2*2===x) return x
  if (home/2*2===home) return home
  return neighbor(home,home<0?1:-1)
}

export function reframeRecovery(raw,graph,network,proof) {
  if (proof?.result?.status!=='certified' || proof.assignment.kind!=='assigned' ||
    exactFrame(proof.assignment.points)) return null
  const {assignment,base,bulges,block}=replayRecovery(raw,graph,proof)
  const points=assignment.points.map((p,i)=>p.map((x,j)=>evenTick(x,base.points[i][j])))
  if (!exactFrame(points) || new Set(points.map(p=>p.join('/'))).size!==points.length) return null
  const distance=verifyRecoveryBase(raw,graph,network,base)
  const {status,...details}=inspectRecoveryImage(raw,graph,network,base,
    {points,bulges},distance,restoreBulges(raw,graph,base))
  if (status!=='certified' || !details.moved && block) return null
  const fixed=details.moved?proof.result.fixed:'certified'
  return replayRecovery(raw,graph,{...proof,assignment:{kind:'assigned',points},
    result:{status,fixed,...details}})
}
