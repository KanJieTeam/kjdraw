// The signed rays and the left-face walks remain those of the input.
// Enumeration of the same layout from another pole, or with two free
// strands planted in reverse order, can give different conforming images.
import {forestImages,pairedImages,closureImages} from './algebraic-audit-sweep-forest.mjs'
import {fitForest} from './algebraic-audit-sweep-fit.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'

function normalizePaths(graph,paths) {
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  return paths.map(path=>{
    const vertices=path.map(at)
    const j=vertices.indexOf(Math.min(...vertices))
    return path.slice(j).concat(path.slice(0,j))
  }).sort((a,b)=>{
    if (a.length!==b.length) return a.length-b.length
    for (let i=0;i<a.length;i++) if (at(a[i])!==at(b[i])) return at(a[i])-at(b[i])
    return 0
  })
}

const zero={mantissa:'0',exponent:0}
function score(graph,base,image) {
  const {mantissa,exponent}=recoveryDrift(graph,base,image,zero).extra
  return BigInt(mantissa)<<BigInt(exponent+2149)
}

// On a single ring, start each phase once. The first phase is anchored
// at the lexicographically least exact vertex, even if several points
// were sent to the same nearest binary64 coordinates.
export function selectRing(graph,base,turns,labels,path,draw,compatible) {
  if (path.length!==graph.points.length || turns.filter(Boolean).length!==path.length) return null
  const [ring]=path.length===3?[path]:normalizePaths(graph,[path])
  let best=null,minimum
  for (let i=0;i<ring.length;i++) {
    const image=draw(graph,base,turns,ring.slice(i).concat(ring.slice(0,i)))
    if (!image) break
    const value=score(graph,base,image)
    if ((!best || value<minimum) && compatible(graph,image,labels)) {
      best=image
      minimum=value
    }
    if (ring.length===3) break
  }
  return best
}

export function selectForest(graph,base,turns,labels,paths,compatible) {
  const ordered=normalizePaths(graph,paths)
  const degree=graph.points.map(()=>0)
  for (const {from,to} of graph.edges) { degree[from]++; degree[to]++ }
  const isolated=graph.edges.flatMap(({from,to},i)=>
    !turns[i] && degree[from]===1 && degree[to]===1?[from,to]:[])
  let best=null,minimum
  const seen=new Map()
  function consider(image,closure=false) {
    const key=JSON.stringify(image)
    if (seen.has(key)) return closure?null:seen.get(key)
    if (!compatible(graph,image,labels)) {
      if (seen.size<1024) seen.set(key,false)
      return false
    }
    const fit=fitForest(graph,base,image,closure)
    const proposal=fit===image || compatible(graph,fit,labels)?fit:image
    const value=score(graph,base,proposal)
    if (!best || value<minimum) {
      best=proposal
      minimum=value
    }
    // An isolated line has no tangent obligations at other vertices.
    // Restoring its endpoints may still cross the new rim or change its
    // host face. Verify the complete result before accepting a gain.
    if (isolated.length) for (const source of new Set([image,proposal])) {
      const points=source.points.slice()
      for (const v of isolated) points[v]=base.points[v]
      const restored={points,bulges:source.bulges}
      const lower=score(graph,base,restored)
      if (lower<minimum && new Set(points.map(p=>p.join())).size===points.length &&
          compatible(graph,restored,labels)) {
        best=restored
        minimum=lower
      }
    }
    seen.set(key,true)
    return true
  }

  // Search a bounded set of phase shifts after the first success.
  // Retain the original first admissible construction as an additional
  // competitor. A change of enumeration alone can then never raise the
  // certified bound. Break ties in favor of the vertex-ranked traversal.
  for (const order of [1,-1,0]) {
    const list=order?ordered:paths
    // The ring carrying extra links must sometimes be placed before
    // a smaller isolated circuit. Try each of the first four roots.
    const singles=list.slice(0,order?4:1).map(path=>({
      images:forestImages(graph,turns,labels,path,order),window:path.length
    }))
    const pair={images:pairedImages(graph,turns,labels,list,order)}
    search: for (const {images,window} of [...singles,pair]) {
      // A pair has independent phases on both rims. Count successful
      // embeddings rather than charging rejected placements against it.
      const limit=order?(window?Math.min(12,window):48):1
      let accepted=0,tried=0
      for (const image of images) {
        if (consider(image)) accepted++
        if (accepted===limit || window && accepted && ++tried===limit) break search
      }
      if (accepted) break
    }
  }
  // Give both angular rankings their own budget. Multiple admissible
  // coarse images must not crowd out an accurate but later proposal.
  if (!best) for (const mode of ['compact','regular','wide','weighted']) {
    const fallback=mode==='wide' || mode==='weighted'
    if (fallback && best) break
    let accepted=0,tried=0
    for (const image of closureImages(graph,base,turns,labels,ordered,[mode])) {
      const result=consider(image,true)
      if (result===null) continue
      if (result) accepted++
      if (fallback && accepted) break
      if (accepted===8 || accepted && ++tried===24) break
    }
  }
  return best
}
