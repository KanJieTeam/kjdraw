import { normalizedArcPhase } from './angular-cuts.js'
import type { KJArcEndpointBounds, KJNetworkSource, KJNetworkUse } from './algebraic-boundary.js'

type Member = {source:number; flip:boolean}
type Edge = {uses:KJNetworkUse[]}

// All fields are normalized, finite binary64 inputs. Decimal number strings
// round-trip and the separators cannot occur in them. No geometric epsilon.
// Phases are integers on the common exact degree/radian turn lattice.
function identity(c:KJNetworkSource):[string,boolean] {
  if ('center' in c) {
    const key=[c.center[0],c.center[1],c.radius].join(',')
    if (!('startAngle' in c)) return ['C'+key,c.clockwise]
    const start=normalizedArcPhase(c.startAngle,c.startAngleDegrees)
    const end=normalizedArcPhase(c.endAngle,c.endAngleDegrees)
    // A zero sweep is never equivalent to a circle. Its representative
    // still goes through the normal ARC validity checks.
    const endpoints=c.clockwise?[end,start]:[start,end]
    return ['A'+key+','+endpoints.join(','),c.clockwise]
  }
  const {start:a,end:b,bulge}=c
  const reversed=a[0]>b[0] || (a[0]===b[0] && a[1]>b[1])
  const row=reversed?[b[0],b[1],a[0],a[1],-bulge]:[a[0],a[1],b[0],b[1],bulge]
  return ['S'+row.join(','),reversed]
}

function restoreTip(b:KJArcEndpointBounds,{source,flip}:Member):KJArcEndpointBounds {
  if (!flip) return {...b,source}
  return {source,start:b.end,end:b.start,bits:b.bits,startExact:b.endExact,endExact:b.startExact,
    ...(b.endBits===undefined ? {} : {startBits:b.endBits}),
    ...(b.startBits===undefined ? {} : {endBits:b.startBits})}
}

function restoreUse(u:KJNetworkUse,{source,flip}:Member):KJNetworkUse {
  const reverse=u.reverse!==flip
  if (u.half===undefined) return {source,reverse}
  // Half zero travels left to right. Reversing a circular source swaps
  // which half label denotes the same geometric interval.
  const half=flip?(u.half===0?1:0):u.half
  return {source,reverse,half}
}

export function groupReplicas(curves:readonly KJNetworkSource[]) {
  const unique:KJNetworkSource[]=[],groups:Member[][]=[]
  const table=new Map<string,{id:number;reversed:boolean}>()
  for (const [source,c] of curves.entries()) {
    const [key,reversed]=identity(c)
    const existing=table.get(key)
    if (existing) {
      groups[existing.id]!.push({source,flip:existing.reversed!==reversed})
    } else {
      table.set(key,{id:unique.length,reversed})
      unique.push(c)
      groups.push([{source,flip:false}])
    }
  }
  const repeated=curves.length!==unique.length
  const weights=repeated?groups.map(group=>group.length):undefined
  function restore(edges:Edge[],angles:KJArcEndpointBounds[]) {
    if (!repeated) return
    for (const e of edges) {
      const uses:KJNetworkUse[]=[]
      for (const u of e.uses) for (const copy of groups[u.source]!) uses.push(restoreUse(u,copy))
      if (e.uses.length>1) uses.sort((a,b)=>a.source-b.source)
      e.uses=uses
    }
    const original=angles.slice()
    angles.length=0
    for (const b of original) for (const copy of groups[b.source]!) angles.push(restoreTip(b,copy))
    // The joined network finalizer sorts evidence by original source.
  }
  return {unique,weights,restore}
}
