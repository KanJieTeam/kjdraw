// A rotation system can survive changes to tangent lines. Audit those
// relations separately, only for already certified embeddings. A moving
// angular proxy is incident solely to its own circle. Its two possible
// outgoing rays stay opposite at the true phase as well.
import {binary,chord,circle,ensure,point} from './algebraic-audit-geometry.mjs'
import {tangentData} from './algebraic-audit-tangent-labels.mjs'
import {verifyTangentLabels} from './algebraic-audit-tangent-proof.mjs'
import {maximumDeflection} from './algebraic-audit-deflection.mjs'
import {verifyMaximumDeflection} from './algebraic-audit-deflection-proof.mjs'
import {lineBends} from './algebraic-audit-line-bends.mjs'

function supports(raw,base) {
  function lift(x) {
    const [n,e]=binary(x)
    ensure(!n || e>=base,'inexact tangent grid')
    return n<<BigInt(e-base)
  }
  const keys=new Map()
  return raw.map(row=>{
    let key
    if (Array.isArray(row)) {
      const [x,y,k,u,v]=row
      if (!k && x===u && y===v) return -1
      key=chord(point(lift(x),lift(y)),point(lift(u),lift(v)),k).key
    } else key=circle(lift(row.center[0]),lift(row.center[1]),1n,lift(row.radius)**2n).key
    if (!keys.has(key)) keys.set(key,keys.size)
    return keys.get(key)
  })
}

function append(groups,key) {
  const previous=groups.get(key)??0
  groups.set(key,previous+1)
  return previous
}

export function tangentTotals() {
  return {incidentPairs:0,parallelBefore:0,parallelAfter:0,lost:0,gained:0,flipped:0,
    sameSupport:0,sameSupportLost:0,sameSupportFlipped:0,joins:0,brokenJoins:0,changedVertices:0}
}

// For each unordered pair of distinct half-edges at one vertex, compare
// the relations transverse, parallel with equal sense, and parallel with
// opposite sense. The intersection of the old and new partitions counts
// retained parallel pairs. Opposite products of the two label signs in
// one intersection block identify exactly the pairs that flipped sense.
// Linear work in the number of half-edges even for a large tangent fan.
function counts(raw,graph,network,{before,after},supportsByEdge) {
  const totals=tangentTotals(),fans=graph.points.map(()=>[])
  for (const [i,{from,to}] of graph.edges.entries()) {
    fans[from].push(2*i)
    fans[to].push(2*i+1)
  }
  for (const fan of fans) {
    if (fan.length<2) continue
    totals.incidentPairs+=fan.length*(fan.length-1)/2
    const original=new Map(),projected=new Map(),combined=new Map(),carriers=new Map()
    let lost=0,gained=0,flipped=0
    for (const h of fan) {
      const a=before[h],b=after[h],x=Math.abs(a),y=Math.abs(b)
      const sign=a*b>0?1:-1,key=x+'/'+y
      const old=append(original,x),next=append(projected,y)
      let pair=combined.get(key)
      if (!pair) combined.set(key,pair=[0,0])
      const common=pair[0]+pair[1]
      flipped+=pair[Number(sign<0)]
      pair[Number(sign>0)]++
      totals.parallelBefore+=old
      totals.parallelAfter+=next
      lost+=old-common
      gained+=next-common
      // An undivided line or circle has at most one outgoing edge in
      // each of its two directions, even for thousands of repeated uses.
      const carrier=supportsByEdge[h>>1]
      const other=carriers.get(carrier)
      if (other!==undefined) {
        ensure(other!==-1 && a===-before[other],'inconsistent source tangents')
        totals.sameSupport++
        if (y!==Math.abs(after[other])) totals.sameSupportLost++
        else if (b===after[other]) totals.sameSupportFlipped++
        carriers.set(carrier,-1)
      } else carriers.set(carrier,h)
    }
    totals.lost+=lost
    totals.gained+=gained
    totals.flipped+=flipped
    if (lost+gained+flipped) totals.changedVertices++
  }
  // Source joins count duplicate traversals. Include the closing join
  // at the seam of each full circle, unlike an open LINE or ARC.
  for (const {source,path} of network.correspondence.routes) {
    const row=raw[source],closed=!Array.isArray(row) && !('startAngle' in row)
    for (let i=closed?0:1;i<path.length;i++) {
      const p=path.at(i-1)^1,q=path[i]
      ensure(before[p]===-before[q],'nonsmooth original source')
      totals.joins++
      if (after[p]!==-after[q]) totals.brokenJoins++
    }
  }
  return totals
}

export function auditTangents(raw,graph,network,projection) {
  const {labels,original,projected}=tangentData(raw,graph,network,projection)
  const checked=verifyTangentLabels(raw,graph,network,projection,labels)
  const groups=supports(raw,network.gridExponent)
  const carriers=graph.edges.map(edge=>groups[edge.uses[0].source])
  const totals=counts(raw,graph,network,labels,carriers)
  const deflection=maximumDeflection(labels.before,projected,carriers)
  verifyMaximumDeflection(labels.before,original,checked,deflection)
  const same=totals.sameSupportLost+totals.sameSupportFlipped
  ensure(!!deflection.same===(same>0) && !!deflection.external===(totals.lost+totals.flipped>same),
    'deflection count mismatch')
  const lines=lineBends(raw,graph,network.gridExponent,projection.points,carriers,checked)
  ensure(lines.pairs<=totals.sameSupport && lines.changed<=same,'line bend count mismatch')
  return {labels,counts:totals,deflection,lines}
}
