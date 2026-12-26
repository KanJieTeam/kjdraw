// Check maxima without searching for an extremizing pair. The caller has
// verified the signed original tangent labels. For each group, the first
// reconstruction supplied implicit curvatures, and the second supplied
// projected directions from exact centers and directed segments.
import {ensure,sign} from './algebraic-audit-geometry.mjs'
import {verifyDeflection} from './algebraic-audit-deflection-angle-proof.mjs'

const abs=x=>x<0n?-x:x
// At one vertex with a fixed oriented tangent, the signed curvature
// determines the supporting circle uniquely. Zero denotes the line.
// Compare squared magnitudes only within the same sign class.
function curvature(a,b) {
  return a.k-b.k || a.k*sign(a.n*b.d-b.n*a.d)
}

function limit(witness,same,rays) {
  if (witness===null) return {x:1n,y:0n}
  const {pair,cross,dot,radians}=witness
  ensure(Object.keys(witness).length===4 && Array.isArray(pair) && pair.length===2 &&
    pair.every(i=>Number.isSafeInteger(i) && i>=0 && i<rays.length) && pair[0]<pair[1],
    'invalid deflection witness')
  const [p,q]=pair.map(h=>rays[h])
  ensure(p.id===q.id && (!curvature(p,q))===same,'wrong deflection class')
  let x=p.x*q.x+p.y*q.y,y=abs(p.x*q.y-p.y*q.x)
  ensure(y || x<0n,'zero deflection witness')
  let a=abs(x),b=y
  while (b) [a,b]=[b,a%b]
  x/=a
  y/=a
  ensure(cross===String(y) && dot===String(x),'deflection ray mismatch')
  verifyDeflection(y,x,radians)
  return {x,y}
}

const norm=p=>p.x*p.x+p.y*p.y
function within(p,q,bound) {
  // Cosine decreases on [0,pi]. Check signs before squaring.
  const d=p.x*q.x+p.y*q.y,s=sign(d)
  if (s!==sign(bound.x)) return s>sign(bound.x)
  return s*sign(d*d*norm(bound)-bound.x*bound.x*norm(p)*norm(q))>=0
}

// Cut the circular order just after the downward vertical axis.
const side=p=>Number(p.x<0n || !p.x && p.y<0n)
const compare=(a,b)=>side(a)-side(b)||sign(b.x*a.y-b.y*a.x)
function index(group,key,strict) {
  let lo=0,hi=group.length
  while (lo<hi) {
    const mid=(lo+hi)>>1,c=compare(group[mid],key)
    if (c<0 || !c && strict) lo=mid+1
    else hi=mid
  }
  return lo
}

function checkGroup(group,same,external) {
  if (group.length===1) return
  if (group.length===2) {
    const [p,q]=group
    ensure(within(p,q,curvature(p,q)?external:same),'deflection exceeds maximum')
    return
  }
  group.sort(curvature)
  for (let i=1;i<group.length;i++) if (!curvature(group[i-1],group[i])) {
    ensure(i===1 || curvature(group[i-2],group[i]),'repeated support ray')
    ensure(within(group[i-1],group[i],same),'continuation exceeds maximum')
  }

  const {x,y}=external
  if (!y) {
    // At least two supports participate. A zero bound forces every
    // adjusted ray to agree, by transitivity across supports.
    if (x>0n) for (const q of group)
      ensure(within(group[0],q,external),'missing external deflection')
    return // A pi bound has no forbidden direction.
  }
  group.sort(compare)
  for (const p of group) {
    // For 0 < B < pi the forbidden open sector extends CCW from
    // R(+B)p to R(-B)p. Its ends have rational coordinates up to a
    // common positive multiplier. No trigonometric rounding is needed.
    const left={x:x*p.x-y*p.y,y:x*p.y+y*p.x}
    const right={x:x*p.x+y*p.y,y:x*p.y-y*p.x}
    const begin=index(group,left,true)
    const end=index(group,right,false)+(compare(left,right)>0?group.length:0)
    // Only a same-support mate can be inside a valid forbidden sector.
    for (let i=begin;i<end;i++)
      ensure(!curvature(p,group[i%group.length]),'external deflection exceeds maximum')
  }
}

export function verifyMaximumDeflection(before,original,projected,proof) {
  ensure(proof && Object.keys(proof).length===2 && Object.hasOwn(proof,'same') &&
    Object.hasOwn(proof,'external'),'invalid deflection proof')
  const groups=new Map()
  const rays=before.map((label,h)=>{
    const {x,y}=projected[h],{k,n,d}=original[h]
    const id=Math.abs(label),s=label<0?-1:1
    const ray={id,k:k*s,n,d,x:BigInt(s)*x,y:BigInt(s)*y}
    if (!groups.has(id)) groups.set(id,[])
    groups.get(id).push(ray)
    return ray
  })
  const same=limit(proof.same,true,rays),external=limit(proof.external,false,rays)
  for (const group of groups.values()) checkGroup(group,same,external)
}
