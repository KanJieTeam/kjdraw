import {ensure} from './algebraic-audit-geometry.mjs'
import {neighbor} from './algebraic-audit-recovery-contact.mjs'
import {failure} from './algebraic-audit-recovery-search.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {projectedLabels} from './algebraic-audit-tangent-labels.mjs'

function usable(graph,labels,candidate) {
  if (!projectedLabels(graph,candidate).every((v,i)=>v===labels[i])) return false
  try {
    auditRoundedEmbedding(graph,candidate)
    return true
  } catch (error) {
    failure(error)
    return false
  }
}

// A small positive search. Matching endpoints share a site and distinct
// vertices cannot reuse one. A signed ray is fixed by the first member
// of each class. All other constraints are tested on the completed image.
// No negative conclusion follows from a construction budget.
export function joinLayout(graph,domains,labels) {
  if (graph.edges.length>24 || !graph.edges.length) return null
  const {states,points}=domains
  const used=new Set(),placed=new Map(),rays=new Map(),bulges=[]
  const order=graph.edges.map((_,i)=>i)
  const demand=new Map()
  for (const l of labels) demand.set(Math.abs(l),(demand.get(Math.abs(l))??0)+1)
  const score=i=>demand.get(Math.abs(labels[2*i]))+demand.get(Math.abs(labels[2*i+1]))
  order.sort((i,j)=>score(j)-score(i))
  let attempts=0,trials=0
  function search(index) {
    if (index===order.length) {
      if (placed.size!==graph.points.length) return null
      trials++
      const candidate={points:graph.points.map((_,i)=>points[placed.get(i)].p),bulges:bulges.slice()}
      return usable(graph,labels,candidate)?candidate:null
    }
    const e=order[index],{from,to}=graph.edges[e],ids=[from,to]
    const tags=ids.map((_,j)=>Math.abs(labels[2*e+j]))
    for (const {ends,rays:ds,k} of states(e)) {
      if (++attempts>100000 || trials>=48) break
      if (ids.some((i,t)=>placed.has(i)?placed.get(i)!==ends[t]:used.has(ends[t]))) continue
      if (tags.some((id,j)=>rays.has(id) && rays.get(id)!==ds[j])) continue
      const fresh=ids.map(i=>!placed.has(i)),newRay=tags.map(t=>!rays.has(t))
      for (let t=0;t<2;t++) {
        placed.set(ids[t],ends[t])
        used.add(ends[t])
        rays.set(tags[t],ds[t])
      }
      bulges[e]=k
      const found=search(index+1)
      if (found) return found
      for (let t=0;t<2;t++) {
        if (fresh[t]) {
          placed.delete(ids[t])
          used.delete(ends[t])
        }
        if (newRay[t]) rays.delete(tags[t])
      }
    }
    return null
  }
  return search(0)
}

const vertex=(graph,h)=>graph.edges[h>>1][h%2?'to':'from']

// Follow an original straight continuation through consecutive vertices
// whose two nearest coordinates agree. Try the two possible axes, without
// assuming that the original diameter or even the grid is axis aligned.
export function straighten(graph,base,initial,labels,radius) {
  const next=new Map()
  for (const [h,l] of labels.entries()) if (!initial[h>>1] && l<0 && !initial[(-l-1)>>1]) {
    next.set(-l-1,h)
    next.set(h,-l-1)
  }
  const common=(a,b)=>base.points[a].every((x,j)=>x===base.points[b][j])
  for (let h=0;h<labels.length;h++) {
    if (initial[h>>1]) continue
    const ids=[vertex(graph,h)],path=[],seen=new Set(ids)
    let edge=h
    while (edge!==undefined) {
      const v=vertex(graph,edge^1)
      if (seen.has(v) || !common(v,ids[0])) break
      path.push(edge)
      ids.push(v)
      seen.add(v)
      edge=next.get(edge^1)
    }
    const r=Math.floor(ids.length/2)
    if (r<=radius) continue
    for (const axis of [0,1]) for (const direction of [-1,1]) {
      const points=base.points.map(p=>p.slice())
      for (const [i,v] of ids.entries()) {
        let shift=i-r
        if (!(ids.length%2) && shift>=0) shift++
        for (let n=0;n<Math.abs(shift);n++)
          points[v][axis]=neighbor(points[v][axis],direction*Math.sign(shift))
      }
      if (points.some(p=>!p.every(Number.isFinite)) ||
        new Set(points.map(p=>p.join())).size!==points.length) continue
      const candidate={points,bulges:initial}
      if (usable(graph,labels,candidate)) return {path,candidate}
    }
  }
  return null
}

// A line has an injective projection on at least one coordinate. At
// most 2r+1 distinct values are available on either axis. This bound
// also holds at a binade transition and at the limits of binary64.
export function straightLower(graph,base,initial,labels,path) {
  ensure(Array.isArray(path) && path.length>0 && path.length<=graph.edges.length,
    'invalid straight layout path')
  const ids=new Set()
  let previous,home
  for (const h of path) {
    ensure(Number.isSafeInteger(h) && h>=0 && h<2*graph.edges.length && initial[h>>1]===0,
      'expected a straight atom')
    const a=vertex(graph,h),b=vertex(graph,h^1)
    if (previous===undefined) {
      home=base.points[a]
      ids.add(a)
    } else {
      ensure(a===vertex(graph,previous^1) && labels[h]===-labels[previous^1],
        'broken straight continuation')
    }
    ensure(!ids.has(b) && home[0]===base.points[b][0] && home[1]===base.points[b][1],
      'invalid straight layout vertices')
    ids.add(b)
    previous=h
  }
  return Math.floor(ids.size/2)
}
