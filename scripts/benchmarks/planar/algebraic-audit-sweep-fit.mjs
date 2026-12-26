// Minimize the *certified drift upper bound* for a fixed image and a
// fixed binary grid. No geometric optimality claim is made for that bound.
// Each translated coordinate must be exactly m * 2^gridExponent with
// |m| <= 2^53-1. A single translation applies to every atom and component.
import {binary,ensure} from './algebraic-audit-geometry.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'

const S=1n<<1074n,M=(1n<<53n)-1n
const abs=n=>n<0n?-n:n
const max=(a,b)=>a>b?a:b
const min=(a,b)=>a<b?a:b
const norm=(x,y)=>abs(x)+abs(y)
const zero={mantissa:'0',exponent:0}
function ticks(x) {
  const [m,e]=binary(x)
  return m<<BigInt(e+1074)
}

// In units of 2^-2149 each circular atom contributes
// C + S |u+v+2T|_1, with u,v the two vertex displacements before
// translation T. C is the smaller of the two fixed chord terms of
// recoveryDrift. A line uses the larger of 2S|u+T|_1 and 2S|v+T|_1.
// As |(x,y)|_1=max(|x+y|,|x-y|), take the maximum intercept separately
// for each of the four slopes. No sampling of the arcs is needed.
function planes(graph,base,points,bulges) {
  const source=base.points.map(p=>p.map(ticks))
  const shifts=points.map(([x,y],i)=>[x-source[i][0],y-source[i][1]])
  let limits
  function include(x,y,c) {
    const a=S*(x+y),b=S*(x-y),row=[c+a,c-a,c+b,c-b]
    limits=limits?row.map((v,i)=>max(v,limits[i])):row
  }
  for (const [i,{from,to}] of graph.edges.entries()) {
    const b=ticks(base.bulges[i]),k=ticks(bulges[i])
    const [x,y]=shifts[from],[u,v]=shifts[to]
    if (!b && !k) {
      include(2n*x,2n*y,0n)
      include(2n*u,2n*v,0n)
      continue
    }
    // A change between zero and nonzero has a different envelope.
    if (b*k<=0n) return null
    const delta=norm(x-u,y-v),step=abs(k-b)
    const length=a=>norm(a[from][0]-a[to][0],a[from][1]-a[to][1])
    const c=min(delta*max(S,abs(k))+step*length(source),
      delta*max(S,abs(b))+step*length(points))
    include(x+u,y+v,c)
  }
  return limits
}

// The inequalities for i+j and i-j are integer intervals. Project the
// bounds on j onto i, then recover j in the original coordinates. This
// enforces equal parity of the two sums, even for negative grid indices.
function solve([a,b,c,d],bits,[[xl,xh],[yl,yh]]) {
  const unit=1n<<bits
  function feasible(limit) {
    const p=-((limit-b)>>bits),P=(limit-a)>>bits
    const q=-((limit-d)>>bits),Q=(limit-c)>>bits
    if (p>P || q>Q) return null
    const i=max(max(xl,p-yh),max(yl+q,(p+q+1n)>>1n))
    const j=max(yl,max(p-i,i-Q))
    if (i>xh || j>yh || i+j>P || i-j<q) return null
    return [i,j]
  }

  // Search whole units first. The range from the cheapest individual
  // lower bounds to one common corner is at most 4*(2^53-1) units.
  let low=max(max(a+unit*(xl+yl),b-unit*(xh+yh)),
    max(c+unit*(xl-yh),d-unit*(xh-yl)))>>bits
  let high=low+4n*M+1n
  low--
  while (high-low>1n) {
    const mid=(low+high)>>1n
    if (feasible(mid<<bits)) high=mid
    else low=mid
  }
  // The maximum is attained by one of four planes. Only four possible
  // residues remain in the final half-open interval (low,high].
  const scores=[a,b,c,d].map(v=>(low<<bits)+1n+((v-1n)&(unit-1n)))
  for (const score of scores.sort((l,r)=>Number(l>r)-Number(l<r))) {
    const indices=feasible(score)
    if (indices) return {score,indices}
  }
  throw new Error('inconsistent translation envelope')
}

export function fitTranslation(graph,base,candidate,gridExponent) {
  if (!Number.isSafeInteger(gridExponent) || gridExponent< -1074 || gridExponent>1023 ||
      !graph.edges.length || !candidate.points.length) return null
  const bits=BigInt(gridExponent+1074),step=1n<<bits
  const limit=min(M,ticks(Number.MAX_VALUE)>>bits)
  const origin=candidate.points[0].map(ticks)
  const points=candidate.points.map(p=>p.map((v,j)=>ticks(v)-origin[j]))
  const ranges=[[-limit,limit],[-limit,limit]]
  for (const p of points) for (const [j,x] of p.entries()) {
    if (x%step) return null
    const t=x>>bits,range=ranges[j]
    range[0]=max(range[0],-limit-t)
    range[1]=min(range[1],limit-t)
    if (range[0]>range[1]) return null
  }
  const limits=planes(graph,base,points,candidate.bulges)
  if (!limits) return null
  const {score,indices}=solve(limits,bits+1075n,ranges)
  const image={points:points.map(p=>p.map((x,j)=>Number((x>>bits)+indices[j])*2**gridExponent)),
    bulges:candidate.bulges.slice()}
  // Cross-check the analytic objective against the per-atom verifier.
  const {extra}=recoveryDrift(graph,base,image,zero)
  ensure((BigInt(extra.mantissa)<<BigInt(extra.exponent+2149))===score,
    'translation score does not match drift')
  return {image,extra,gridExponent}
}

function extent(points) {
  const span=d=>{
    const values=points.map(p=>p[d])
    return Math.max(...values)-Math.min(...values)
  }
  return Math.max(span(0),span(1))
}

// The grid subproblems are exact. The finite list of orientations and
// scales is only a search heuristic. An improvement must be strict and
// the caller verifies the final embedding again.
export function fitForest(graph,base,candidate,closure=false) {
  const score=cost=>BigInt(cost.mantissa)<<BigInt(cost.exponent+2149)
  let best=candidate,value=score(recoveryDrift(graph,base,candidate,zero).extra)
  if (!value || base.bulges.some((b,i)=>!b && candidate.bulges[i])) return best
  const source=extent(base.points),target=extent(candidate.points)
  const coordinates=candidate.points.flat().filter(Boolean)
  const grid=Math.min(...coordinates.map(v=>binary(v)[1]))
  const scale=Math.floor(Math.log2(source)-Math.log2(target))
  const peak=Math.max(...base.points.flat().map(Math.abs))
  const coarse=Math.floor(Math.log2(peak))-51-grid
  const exponents=[0,scale-1,scale,scale+1,coarse]
  if (closure) {
    exponents.push(coarse-1,coarse-2,coarse-3,coarse-4)
    // Some remote drawings have finer tails than any common translated
    // grid can represent. A power-of-two similarity about zero needs no
    // common grid. Check its exact reversibility on every coordinate.
    const points=candidate.points.map(p=>p.map(x=>x/65536))
    if (points.every((p,i)=>p.every((x,j)=>x*65536===candidate.points[i][j]))) {
      const small={points,bulges:candidate.bulges}
      const v=score(recoveryDrift(graph,base,small,zero).extra)
      if (v<value) { best=small; value=v }
    }
  }
  for (const e of new Set(exponents)) {
    if (!Number.isFinite(e) || grid+e< -1074 || grid+e>1023 || e< -1074 || e>1023) continue
    let points=candidate.points.map(p=>p.map(t=>t*2**e))
    if (points.some(p=>!p.every(Number.isFinite))) continue
    for (let i=0;i<4;i++) {
      const result=fitTranslation(graph,base,{points,bulges:candidate.bulges},grid+e)
      if (result && score(result.extra)<value) {
        value=score(result.extra)
        best=result.image
      }
      points=points.map(([x,y])=>[-y,x])
    }
  }
  return best
}
