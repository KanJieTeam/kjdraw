import {flexRings} from './algebraic-audit-sweep-flex.mjs'

// Follow two smooth clockwise atoms across each chord. A,C straddle
// the pole B and D,E are the next two rim vertices. The third strand
// starts at B, crosses A-X-C at X and reaches D-Y-E at Y. Identify
// contacts from incidences and signed rays, independent of source ids.
function* motifs({at,path,core,labels,sign,links}) {
  if (path.length!==7) return
  const free=new Set(links.flatMap(l=>l.chain.map(h=>h>>1)))
  if (free.size!==6) return
  function* spans(v) {
    for (const h of core[v]) if (free.has(h>>1) && sign(h)<0) {
      for (const j of core[at(h^1)]) if (free.has(j>>1) && sign(j)<0 && labels[j]===-labels[h^1])
        yield [h,j]
    }
  }
  for (let i=0;i<7;i++) {
    const ring=path.slice(i).concat(path.slice(0,i))
    const [b,c,d,e,,,a]=ring.map(at)
    for (const first of spans(a)) if (at(first[1]^1)===c) {
      for (const second of spans(d)) if (at(second[1]^1)===e) {
        const x=at(first[1]),y=at(second[1])
        if (x===y || ring.some(h=>at(h)===x || at(h)===y)) continue
        for (const last of spans(b)) if (at(last[1])===x && at(last[1]^1)===y) {
          const legs=[...first,...second,...last]
          if (new Set(legs.map(h=>h>>1)).size===free.size) yield {ring,legs}
        }
      }
    }
  }
}

// For bulges -3/16 the tangent at the split is parallel to the full
// chord. In the chord frame (247+96i)/494 gives the first half-chord.
function split([x,y],[u,v]) {
  const r=247*(u-x)-96*(v-y),s=96*(u-x)+247*(v-y)
  if (!Number.isSafeInteger(r) || !Number.isSafeInteger(s) || r%494 || s%494) return null
  return [x+r/494,y+s/494]
}

export function* spokeImages(graph,data) {
  const {at}=data
  for (const {ring,legs} of motifs(data)) for (const rows of flexRings()) {
    const points=new Array(graph.points.length),bulges=new Array(graph.edges.length)
    for (const [i,h] of ring.entries()) {
      const [x,y,k]=rows[i]
      points[at(h)]=[x,y]
      bulges[h>>1]=h%2?-k:k
    }
    const first=split(rows[6],rows[1]),second=split(rows[2],rows[3])
    if (!first || !second) continue
    points[at(legs[1])]=first
    points[at(legs[3])]=second
    for (const [i,h] of legs.entries()) {
      const k=i<4?-3/16:i===4?-1/8:-1/2
      bulges[h>>1]=h%2?-k:k
    }
    yield {points,bulges}
  }
}
