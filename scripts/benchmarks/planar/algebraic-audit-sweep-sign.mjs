// Exact fallback for narrow peaks and non-dyadic double contacts.
// Interpret a homogeneous polynomial on the unit interval as P(w/v)
// with v=1-u, w=u. The multiplier v^8 is positive in the interior.
// Continuity covers both endpoints, including a vanishing leading term.
import assert from 'node:assert/strict'
import {checkSweepDrift,driftPolynomial} from './algebraic-audit-sweep-envelope.mjs'

const abs=x=>x<0n?-x:x
function primitive(p) {
  while (p.length && !p.at(-1)) p.pop()
  let g=0n
  for (let a of p) {
    if (g===1n) break
    a=abs(a)
    while (a) [g,a]=[a,g%a]
  }
  return g>1n?p.map(t=>t/g):p
}

// Up to a positive constant, return the *negative* Euclidean remainder.
// Removing positive content leaves all Sturm sign variations unchanged.
function negativeRemainder(a,b) {
  const lead=b.at(-1),factor=abs(lead)
  while (a.length>=b.length) {
    const offset=a.length-b.length,c=lead<0n?-a.at(-1):a.at(-1)
    a=primitive(a.map((t,i)=>t*factor-(i<offset?0n:b[i-offset]*c)))
  }
  return a.map(t=>-t)
}

function variations(chain,positiveInfinity) {
  let count=0,last
  for (const p of chain) {
    const sign=(positiveInfinity?p.at(-1):p.find(t=>t!==0n))>0n
    if (last!==undefined && last!==sign) count++
    last=sign
  }
  return count
}

// Sturm's theorem on (0,+infinity), using right limits at zero. The
// final nonzero remainder is gcd(P,P'). A common factor at repeated
// roots can be divided out of all members without changing variations.
function distinct(p) {
  const chain=[p]
  let next=primitive(p.slice(1).map((x,i)=>x*BigInt(i+1)))
  while (next.length) {
    const last=chain.at(-1)
    chain.push(next)
    next=negativeRemainder(last,next)
  }
  return {count:variations(chain,false)-variations(chain,true),gcd:chain.at(-1)}
}

// Each positive root of multiplicity m contributes once to each of the
// first m distinct counts. Alternating signs therefore count only odd
// multiplicities. A nonzero P is nonnegative iff it starts positive
// and has no such root. No root isolation or subdivision depth is used.
export function positiveAxis(coefficients) {
  assert.ok(Array.isArray(coefficients) && coefficients.length<=9)
  let p=primitive(Array.from(coefficients,x=>{
    assert.equal(typeof x,'bigint')
    return x
  }))
  const initial=p.length?(p.find(t=>t!==0n)<0n?-1:1):0
  const counts=[]
  let odd=0
  while (p.length>1) {
    const {count,gcd}=distinct(p)
    assert.ok(count>=0 && count<p.length && gcd.length<p.length)
    odd+=counts.length%2?-count:count
    counts.push(count)
    if (!count) break
    p=gcd
  }
  assert.ok(odd>=0)
  return {initial,counts,odd,nonnegative:initial>=0 && !odd}
}

// The quick test can return a point witness. In the fallback, a negative
// initial sign or an odd root proves violation without locating a point.
export function decideSweepDrift(graph,before,after,extra) {
  const quick=checkSweepDrift(graph,before,after,extra)
  if (quick.status!=='unresolved') return quick
  const bound=[BigInt(extra.mantissa),extra.exponent],signs=[]
  for (const [i,edge] of graph.edges.entries()) {
    const poly=driftPolynomial(edge,i,before,after,bound)
    if (poly.every(t=>t>=0n)) continue
    const result=positiveAxis(poly)
    signs.push({edge:i,...result})
    if (!result.nonnegative) return {status:'violated',signs}
  }
  return {status:'certified',signs}
}
