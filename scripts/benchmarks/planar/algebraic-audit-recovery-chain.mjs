// Candidate only. Pack one or more disjoint paths in a shared rounding
// cell. The caller checks the whole embedding, including restored turns.
import {neighbor} from './algebraic-audit-recovery-contact.mjs'

function expand(axis) {
  const lo=neighbor(axis[0],-1),hi=neighbor(axis.at(-1),1)
  if (Number.isFinite(lo)) axis.unshift(lo)
  if (Number.isFinite(hi)) axis.push(hi)
}

export function placeChain(graph,base) {
  const edges=graph?.edges,homes=base?.points,bulges=base?.bulges
  if (!Array.isArray(edges) || !Array.isArray(homes) || !Array.isArray(bulges)) return null
  const n=homes.length
  if (n<2 || edges.length>=n || bulges.length!==edges.length ||
      (graph.points && graph.points.length!==n)) return null
  const x=homes[0]?.[0],y=homes[0]?.[1]
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  for (const p of homes) {
    if (!Array.isArray(p) || p.length!==2 || p[0]!==x || p[1]!==y) return null
  }
  for (const k of bulges) if (!Number.isFinite(k) || Math.abs(k)>Number.EPSILON) return null

  // Each atom contributes one undirected link, regardless of source uses.
  const first=new Int32Array(n).fill(-1),second=new Int32Array(n).fill(-1)
  const valid=i=>Number.isInteger(i) && i>=0 && i<n
  function link(i,j) {
    if (first[i]<0) first[i]=j
    else if (first[i]!==j && second[i]<0) second[i]=j
    else return false
    return true
  }
  for (const edge of edges) {
    const a=edge?.from,b=edge?.to
    if (!valid(a) || !valid(b) || a===b || !link(a,b) || !link(b,a)) return null
  }

  // One expansion adds one signed binary64 rank on either finite side,
  // counting zero once. Every smaller rectangle has fewer than n sites.
  // Run along the finer axis to keep neighboring rows of tiny arcs apart.
  const vertical=Math.abs(y)<Math.abs(x)
  const along=[(vertical?y:x)||0],across=[(vertical?x:y)||0]
  while (along.length*across.length<n) {
    expand(along)
    expand(across)
  }

  const points=new Array(n),width=along.length
  let used=0
  for (let start=0;start<n;start++) {
    if (first[start]<0) return null
    if (second[start]>=0 || points[start]) continue
    // Start a new run at each unvisited endpoint. The unused step
    // between consecutive paths is a gap, never a new edge.
    let previous=-1,v=start
    while (v>=0) {
      if (points[v]) return null
      const row=Math.floor(used/width),col=used%width
      const a=along[row%2?width-1-col:col],b=across[row]
      points[v]=vertical?[b,a]:[a,b]
      used++
      const next=first[v]===previous?second[v]:first[v]
      previous=v
      v=next
    }
  }
  // A cycle has no endpoint and would have been skipped entirely.
  return used===n?points:null
}
