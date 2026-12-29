// Reference construction for native ARC terminals. No SDK calls and no
// trigonometric constant used as evidence. One lattice for both angle units.
import {axis,binary,ensure,latitude,onCircle,point,sign} from './algebraic-audit-geometry.mjs'
import {compareParameter,fixedAbscissa} from './algebraic-audit-sector.mjs'
import {auditRadians} from './algebraic-audit-degrees.mjs'

function units(x) {
  const [m,e]=binary(x)
  return m<<BigInt(e+1074)
}
const rad=units(2*Math.PI),deg=units(360)
let a=rad,b=deg
while(b) [a,b]=[b,a%b]
const T=rad/a*deg,Q=T/4n
export const phaseGrid=Q

export function referencePhase(row,end) {
  const angle=row[end+'Angle'],degrees=row[end+'AngleDegrees']
  ensure(Number.isFinite(angle),'invalid angle')
  if(degrees!==undefined) ensure(angle===auditRadians(degrees,'sdk'),'inconsistent degrees')
  const base=degrees===undefined?rad:deg
  const n=units(degrees??angle)%base
  return (n<0n?n+base:n)*(T/base)
}

function rotate(q,x,y) {
  for(let i=0;i<q;i++) [x,y]=[-y,x]
  return [x,y]
}

// For native circles d=1. Keep the special directions stationary,
// including irrational coordinates at 30, 45 and 60 degrees.
function special(s,q,n) {
  const {cx:x,cy:y,radius:r}=s
  if(!n) {
    const [u,v]=rotate(q,r,0n)
    return point(x+u,y+v)
  }
  if(2n*n===Q) return point(2n*x,2n*y,2n,...rotate(q,r,r),2n)
  if(3n*n===Q || 3n*n===2n*Q) {
    const near=3n*n===Q
    const [i,j]=rotate(q,near?0n:r,near?r:0n)
    return point(2n*x+i,2n*y+j,2n,...rotate(q,near?r:0n,near?0n:r),3n)
  }
}

function project(s,q,n,D) {
  const w=D*D+n*n
  const [u,v]=rotate(q,D*D-n*n,2n*n*D)
  return point(s.cx*w+s.radius*u,s.cy*w+s.radius*v,w)
}

// A proposal only. Start with tan(z) ~ z, then use repeated doubling.
// The two strict integer comparisons below are required even if the
// proposal looks exact. A bad proposal merely costs a binary search.
const quarters=new Map()
function guess(n,bits) {
  const k=(bits>>1)+24,w=BigInt(bits+k+40),S=1n<<w
  let pi4=quarters.get(bits)
  if(!pi4) {
    function atan(base) {
      let sum=0n,p=base
      for(let i=1n;;i+=2n,p*=base*base) {
        const v=S/(p*i)
        if(!v) return sum
        sum+=i%4n===1n?v:-v
      }
    }
    pi4=atan(2n)+atan(3n)
    quarters.set(bits,pi4)
  }
  let v=(pi4*n/Q)>>BigInt(k)
  for(let i=0;i<k;i++) {
    if(v>=S) return 0n
    v=2n*v*S*S/(S*S-v*v)
  }
  return v>>BigInt(k+40)
}

// Nonspecial phases only. At each accepted cell lo/D < t < (lo+1)/D.
// The exported primitive permits tests with deliberately wrong guesses.
export function adjacentSites(n,bits,proposal=guess(n,bits)) {
  ensure(n>0n && n<Q && 2n*n!==Q && 3n*n!==Q && 3n*n!==2n*Q,'special chart phase')
  const D=1n<<BigInt(bits)
  const side=x=>compareParameter(x,0n,0n,D,n,Q)
  if(proposal>=0n && proposal<D && side(proposal)<0 && side(proposal+1n)>0)
    return {lo:proposal,D}
  let l=0n,h=D
  while(h-l>1n) {
    const m=(l+h)>>1n,c=side(m)
    ensure(c!==0,'unexpected dyadic equality')
    if(c<0) l=m
    else h=m
  }
  return {lo:l,D}
}

// Compare full-carrier events even if the opposing trim is empty at
// that point. A choice is admissible iff it has the same strict side as
// the true phase at every such event. No estimated clearance is needed.
function oneChart(s,rows,bits,stats) {
  const result=[]
  let previous=0n
  for(const tip of rows) {
    const {phase,q,n}=tip
    const {lo,D}=adjacentSites(n,bits)
    const ends=[project(s,q,lo,D),project(s,q,lo+1n,D)]
    const ok=[lo>previous,lo+1n>previous && lo+1n<D]
    if(!ok.some(Boolean)) return
    for(const p of s.fixed) {
      if(latitude(s,p)!==(q<2?1:-1)) continue
      const l=axis(ends[0],p),h=axis(ends[1],p)
      if(l && l===h) continue
      const side=fixedAbscissa({n:phase,d:T},s.cx,s.cy,s.radius,p)
      ensure(side,'unclassified exact contact')
      stats.decisions++
      if(l!==side) ok[0]=false
      if(h!==side) ok[1]=false
      if(!ok.some(Boolean)) return
    }
    const index=ok[0]?0:1
    previous=lo+BigInt(index)
    result.push({tip,p:ends[index],bits,index})
  }
  return result
}

export const tiers=Object.freeze([96,192,384,768,1536,3072,6144,12288,24576])
export function placeTerminals(s,stats,minimum=96) {
  ensure(s.d===1n && s.radius>0n && s.rr===s.radius*s.radius,'native support')
  ensure(tiers.includes(minimum),'bad starting grid')
  const charts=[[],[],[],[]]
  for(const [phase,tip] of s.tips) {
    const q=Number(phase/Q),n=phase%Q
    ensure(phase>=0n && phase<T,'phase out of turn')
    const p=special(s,q,n)
    Object.assign(tip,{phase,q,n,exact:!!p})
    if(p) {
      tip.p=p
      s.fixed.push(p)
      stats.exact++
    } else charts[q].push(tip)
  }
  for(const p of s.fixed) ensure(onCircle(s,p),'fixed event on wrong circle')
  for(const rows of charts) if(rows.length) {
    rows.sort((a,b)=>sign(a.n-b.n))
    let placed
    for(const bits of tiers) if(bits>=minimum) {
      placed=oneChart(s,rows,bits,stats)
      if(placed) break
      stats.retries++
    }
    ensure(placed,'top grid has no valid placement')
    for(const {tip,p,bits,index} of placed) {
      Object.assign(tip,{p,bits})
      stats.moving++
      stats.upper+=index
      stats.maxBits=Math.max(stats.maxBits,bits)
    }
  }
}
