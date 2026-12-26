// Offline distance bound for two projections of the same oriented atoms.
// Collapsed chords are allowed here. This does not certify an embedding.
import {binary,ensure,sign} from './algebraic-audit-geometry.mjs'

const S=1n<<1074n
const abs=x=>x<0n?-x:x
const max=(a,b)=>a>b?a:b
const length=(x,y)=>abs(x)+abs(y)

function ticks(value) {
  const [m,e]=binary(value)
  return m<<BigInt(e+1074)
}

function lift({points,bulges},vertices,edges) {
  ensure(Array.isArray(points) && points.length===vertices &&
    Array.isArray(bulges) && bulges.length===edges,'recovery geometry shape')
  return Array.from(points,p=>{
    ensure(Array.isArray(p) && p.length===2,'recovery coordinate pair')
    return [ticks(p[0]),ticks(p[1])]
  })
}

function checkTurn(graph,edge,b,c) {
  ensure(!b || sign(b)===sign(c),'recovery changed arc direction')
  // With connectivity alone a zero baseline cannot distinguish a line
  // from an underflowed arc. A verified network supplies the source turn.
  const use=edge.uses?.[0]
  if (!use || !graph.sources) return
  const source=graph.sources[use.source]
  const turn='bulge' in source?Math.sign(source.bulge):source.clockwise?-1:1
  ensure(sign(c)===(use.reverse?-turn:turn),'recovery changed source turn')
}

// In complex coordinates P = (A+B)/2 + D F(k,t), D = B-A,
// F(k,t) = (t-i k)/(2(1-i k t)), -1 <= t <= 1. This includes k=0.
// 4|F|² = (t²+k²)/(1+k²t²) <= max(1,k²). Subtracting fractions gives
// 2|F(c)-F(b)| = |c-b|(1-t²)/(|1-i c t| |1-i b t|) <= |c-b|.
//
// For endpoint shifts u,v the fixed-k change is (u+v)/2 + (v-u)F(k).
// Bound each vector's Euclidean norm by its L1 length. At k=0 the
// change is a convex interpolation of u and v. With both changes,
// D1 F(c) - D0 F(b) = (v-u) F(c) + D0 (F(c)-F(b))
//                   = (v-u) F(b) + D1 (F(c)-F(b)).
// Each expansion includes the mixed term (v-u)(F(c)-F(b)). Take the
// smaller bound. Inputs are in 1/S units, results in 1/(2 S²) units.
function atom([x,y],[X,Y],[p,q],[P,Q],b,c) {
  const ux=p-x,uy=q-y,vx=P-X,vy=Q-Y
  const sum=length(ux+vx,uy+vy)*S,diff=length(vx-ux,vy-uy)
  const fixed=k=>k?sum+diff*max(S,abs(k)):2n*S*max(length(ux,uy),length(vx,vy))
  if (b===c) return fixed(b)
  const step=abs(c-b)
  const first=fixed(c)+length(X-x,Y-y)*step
  const second=fixed(b)+length(P-p,Q-q)*step
  return first<second?first:second
}

function dyadic(n,e) {
  if (!n) return {mantissa:'0',exponent:0}
  const low=n & -n
  return {mantissa:String(n/low),exponent:e+(low.toString(2).length-1)}
}

export function recoveryDrift(graph,baseline,candidate,upper) {
  const {mantissa,exponent}=upper
  ensure(typeof mantissa==='string' && /^(0|[1-9][0-9]*)$/.test(mantissa) &&
    Number.isSafeInteger(exponent),'invalid recovery upper bound')
  const prior=BigInt(mantissa)
  ensure(prior?prior&1n:exponent===0,'noncanonical recovery upper bound')
  const vertices=graph.points?.length??baseline.points.length,edges=graph.edges.length
  const before=lift(baseline,vertices,edges),after=lift(candidate,vertices,edges)
  let peak=0n
  for (const [i,edge] of graph.edges.entries()) {
    const {from,to}=edge
    ensure(Number.isSafeInteger(from) && Number.isSafeInteger(to) &&
      before[from] && before[to] && from!==to,'invalid recovery edge')
    const b=ticks(baseline.bulges[i]),c=ticks(candidate.bulges[i])
    checkTurn(graph,edge,b,c)
    peak=max(peak,atom(before[from],before[to],after[from],after[to],b,c))
  }
  // Add the certified original-to-baseline bound once by the triangle
  // inequality. Align exponents before adding, even below the product grid.
  const extra=dyadic(peak,-2149)
  if (!peak) return {extra,upper:dyadic(prior,exponent)}
  const base=Math.min(exponent,-2149)
  const total=(prior<<BigInt(exponent-base))+(peak<<BigInt(-2149-base))
  return {extra,upper:dyadic(total,base)}
}
