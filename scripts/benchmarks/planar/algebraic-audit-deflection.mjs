// Across all originally parallel outgoing half-edge pairs, bound the
// change in their relative angle. Negate originally opposite directions
// before taking the angle so that a reversal contributes pi, not zero.
// No absolute tangent at an approximate angular tip is assumed exact.
import {ensure,sign} from './algebraic-audit-geometry.mjs'
import {boundDeflection} from './algebraic-audit-deflection-angle.mjs'

const abs=x=>x<0n?-x:x
const lower=p=>Number(p.y<0n || !p.y && p.x<0n)
const polar=(a,b)=>lower(a)-lower(b) || sign(a.y*b.x-a.x*b.y)

// Nonzero angles are in (0,pi], so the sign of sin(a-b) orders
// them exactly, including when the two dots have opposite signs.
export function greaterDeflection(a,b) {
  return !!a && (!b || BigInt(a.cross)*BigInt(b.dot)>BigInt(b.cross)*BigInt(a.dot))
}

function maximum(current,a,b) {
  const cross=abs(a.x*b.y-a.y*b.x),dot=a.x*b.x+a.y*b.y
  if (!cross && dot>0n || !greaterDeflection({cross,dot},current)) return current
  return {cross,dot,pair:a.h<b.h?[a.h,b.h]:[b.h,a.h]}
}

function certificate(value) {
  if (!value) return null
  let {cross,dot,pair}=value
  let a=cross,b=abs(dot)
  while (b) [a,b]=[b,a%b]
  cross/=a
  dot/=a
  return {pair,cross:String(cross),dot:String(dot),radians:boundDeflection(cross,dot)}
}
export {certificate as deflectionCertificate}

function oppositeIndex(group,p) {
  const antipode={x:-p.x,y:-p.y}
  let lo=0,hi=group.length
  while (lo<hi) {
    const i=(lo+hi)>>1
    if (polar(group[i],antipode)<0) lo=i+1
    else hi=i
  }
  return lo
}

// carriers[i] identifies the original unoriented line or circle of
// edge i. The absolute label identifies one original tangent at one
// vertex. Its sign records orientation relative to the representative.
export function maximumDeflection(before,projected,carriers) {
  const groups=new Map()
  for (const [h,label] of before.entries()) {
    const id=Math.abs(label),s=label>0?1n:-1n
    if (!groups.has(id)) groups.set(id,[])
    const {x,y}=projected[h]
    groups.get(id).push({x:s*x,y:s*y,h,support:carriers[h>>1]})
  }
  let same=null,external=null
  for (const group of groups.values()) {
    if (group.length===1) continue
    if (group.length===2) {
      const [a,b]=group
      if (a.support===b.support) same=maximum(same,a,b)
      else external=maximum(external,a,b)
      continue
    }
    const seen=new Map()
    for (const p of group) {
      const q=seen.get(p.support)
      ensure(q!==null,'more than two rays on one support')
      if (q) same=maximum(same,p,q)
      seen.set(p.support,q?null:p)
    }
    // The angle from p is pi minus the distance from its antipode.
    // Search both circular neighbors of that antipode. At most two
    // entries can be skipped on each side (p and its same-support mate).
    group.sort((a,b)=>polar(a,b)||a.h-b.h)
    for (const p of group) {
      const i=oppositeIndex(group,p),n=group.length
      for (const step of [-1,1]) {
        let j=(step<0?i+n-1:i)%n
        while (group[j].support===p.support) j=(j+n+step)%n
        external=maximum(external,p,group[j])
      }
    }
  }
  return {same:certificate(same),external:certificate(external)}
}
