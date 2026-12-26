// Radius-two exclusion for six nested circles split by one horizontal
// diameter or two perpendicular diameters. The caller has certified the
// original network and every nearest coordinate and bulge. We allow both
// one-step neighbors of each bulge. Enumerate only necessary conditions
// on a 5 by 5 lattice. All arithmetic on that lattice is small integral.
import {binary,ensure} from './algebraic-audit-geometry.mjs'
import {neighbor} from './algebraic-audit-recovery-contact.mjs'

const sites=Array.from({length:25},(_,i)=>[i%5,Math.floor(i/5)])
const bit=i=>1<<i

// Work with CCW arcs throughout. For a chord A->B and query P let
// C=(B-A)x(P-A), D=(P-A).(P-B), lambda=(1-k²)/(2k).
// The circular segment between chord and arc satisfies C<=0, D<=lambda C.
// At an outgoing endpoint a vector V is left of the tangent if
// lambda cross(B-A,V) + dot(B-A,V) > 0. At an incoming endpoint use
// the minus sign before dot. Here all cross products have |C|<=32.
// The checked bulge ranges give |lambda-L|<1/32 with L=0 or 1.
// Consequently signs of nonzero integral expressions at L persist.
function side(a,b,p) {
  const [x,y]=sites[a],[u,v]=sites[b],[s,t]=sites[p]
  return [(u-x)*(t-y)-(v-y)*(s-x),(s-x)*(s-u)+(t-y)*(t-v)]
}

// Both tips of the inner loop must be inside the outer one, and each
// must be joined to a distinct outer tip by a straight edge leaving
// the inner loop. A strictly inward ray would be left of both tangents.
// With L=0 this excludes negative dot(P-Q,V) for inner tips P,Q.
function reaches([a,b],[p,q]) {
  if (a===p || b===p || a===q || b===q ||
    side(a,b,p)[1]>0 || side(a,b,q)[1]>0) return false
  function exits(i,j,h) {
    const [x,y]=sites[i],[u,v]=sites[j],[s,t]=sites[h]
    return (x-u)*(s-x)+(y-v)*(t-y)>=0
  }
  return exits(p,q,a) && exits(q,p,b) || exits(p,q,b) && exits(q,p,a)
}

function diameterCounts() {
  const pairs=[]
  for (let a=0;a<25;a++) for (let b=a+1;b<25;b++) pairs.push([a,b])
  let ways=pairs.map(()=>1)
  const counts=[pairs.length]
  for (let layer=1;layer<6;layer++) {
    const next=pairs.map(()=>0)
    for (const [i,outer] of pairs.entries()) if (ways[i])
      for (const [j,inner] of pairs.entries()) if (reaches(outer,inner)) next[j]+=ways[i]
    counts.push(next.reduce((a,b)=>a+b,0))
    ways=next
  }
  return counts
}

// A CCW ring has winding one at every remaining site inside it.
// Replace each arc by a straight chord plus its positive segment.
// Evaluate chord crossings at P+(epsilon,epsilon²) for infinitesimal
// positive epsilon. A point on a chord contributes no ray crossing
// there. Count even possible segment boundary hits in the upper bound.
// This deliberately allows extra rings, including non-simple polygons.
function edgeWeights(a,b) {
  const y=sites[a][1],v=sites[b][1]
  return sites.map(([,t],p)=>{
    const [c,d]=side(a,b,p)
    const line=Number(y<=t && t<v && c>0)-Number(v<=t && t<y && c<0)
    return line+Number(c<=0 && d<=c)
  })
}

// For each tip allow any connector to the previous ring. If V is
// strictly left of both incident tangents it must enter the interior.
function canExit(ids,i,outer) {
  const [x,y]=sites[ids[i]]
  return outer.some(h=>{
    const [s,t]=sites[h]
    for (const dir of [-1,1]) {
      const [u,v]=sites[ids[(i+4+dir)%4]]
      const dx=dir*(u-x),dy=dir*(v-y)
      if (dx*(t-y)-dy*(s-x)+dir*(dx*(s-x)+dy*(t-y))<=0) return true
    }
    return false
  })
}

function quarterCounts() {
  // Six four-tip rings plus the center occupy all 25 sites. Only the
  // first three layers are needed. Enumerate each oriented cycle once
  // by fixing the least site first. Keep both possible orientations.
  const weights=sites.map((_,a)=>sites.map((_,b)=>edgeWeights(a,b)))
  const rings=[]
  for (let a=0;a<25;a++) for (let b=a+1;b<25;b++)
    for (let c=a+1;c<25;c++) if (c!==b)
      for (let d=a+1;d<25;d++) if (d!==b && d!==c) {
        const nodes=bit(a)|bit(b)|bit(c)|bit(d)
        const ab=weights[a][b],bc=weights[b][c],cd=weights[c][d],da=weights[d][a]
        let inside=0,n=0
        for (let p=0;p<25;p++) if (!(nodes&bit(p)) && ab[p]+bc[p]+cd[p]+da[p]>0) {
          inside|=bit(p)
          n++
        }
        if (n>=13) rings.push({ids:[a,b,c,d],inside,nodes})
      }
  let states=[{open:bit(25)-1,outer:null}]
  const counts=[]
  for (let layer=0;layer<3;layer++) {
    const next=[]
    for (const {open,outer} of states) for (const {ids,inside,nodes} of rings) {
      if ((open&nodes)!==nodes || (open&inside)!==(open^nodes)) continue
      if (outer && !ids.every((_,i)=>canExit(ids,i,outer))) continue
      next.push({open:open^nodes,outer:ids})
    }
    counts.push(next.length)
    states=next
  }
  return counts
}

function spacing(x) {
  const a=neighbor(x,-1),b=neighbor(x,1)
  const values=[neighbor(a,-1),a,x,b,neighbor(b,1)]
  if (!values.every(Number.isFinite)) return null
  const ticks=values.map(v=>{
    const [m,e]=binary(v)
    return m<<BigInt(e+1074)
  })
  const d=ticks[1]-ticks[0]
  return ticks.every((t,i)=>t===ticks[0]+BigInt(i)*d)?d:null
}

export function shellExclusion(raw,graph,base) {
  const circles=raw.filter(a=>!Array.isArray(a)),lines=raw.filter(Array.isArray)
  if (!circles.length || ![1,2].includes(lines.length)) return null
  const [x,y]=circles[0].center
  if (circles.some(a=>a.center[0]!==x || a.center[1]!==y || 'startAngle' in a)) return null
  const radii=[...new Set(circles.map(a=>a.radius))].sort((a,b)=>a-b)
  if (radii.length!==6) return null
  const delta=spacing(x)
  if (!delta || spacing(y)!==delta) return null
  const across=(a,c,b)=>Math.min(a,b)<c && Math.max(a,b)>c
  const horizontal=lines.filter(([a,b,k,c,d])=>!k && b===y && d===y && across(a,x,c))
  const vertical=lines.filter(([a,b,k,c,d])=>!k && a===x && c===x && across(b,y,d))
  if (horizontal.length!==1 || vertical.length!==lines.length-1) return null
  const cross=lines.length===2,n=cross?4:2
  const tips=radii.map(()=>new Set()),links=[]
  for (const [i,{from,to,uses}] of graph.edges.entries()) {
    const row=raw[uses[0].source]
    if (Array.isArray(row)) {
      if (base.bulges[i]) return null
      links.push([from,to])
    } else {
      const k=Math.abs(base.bulges[i])
      // 53/128..54/128 bounds quarter bulges, 127/128..129/128
      // bounds half bulges. lambda is decreasing on positive values.
      if (neighbor(k,-1)<(cross?53:127)/128 || neighbor(k,1)>(cross?54:129)/128)
        return null
      tips[radii.indexOf(row.radius)].add(from).add(to)
    }
  }
  const atHome=i=>base.points[i][0]===x && base.points[i][1]===y
  if (tips.some(r=>r.size!==n || ![...r].every(atHome))) return null
  // Confirm the straight spokes between each pair of nested loops.
  for (let i=0;i<5;i++) {
    const a=tips[i],b=tips[i+1],left=new Set(),right=new Set()
    for (let [u,v] of links) {
      if (a.has(v)) [u,v]=[v,u]
      if (a.has(u) && b.has(v)) { left.add(u); right.add(v) }
    }
    if (left.size!==n || right.size!==n) return null
  }
  if (cross) {
    const all=new Set(tips.flatMap(set=>[...set]))
    const center=base.points.findIndex((_,i)=>!all.has(i) && atHome(i) &&
      links.filter(pair=>pair.includes(i) && pair.some(v=>tips[0].has(v))).length===4)
    if (all.size!==24 || center<0) return null
  }
  const counts=cross?quarterCounts():diameterCounts()
  ensure(counts.at(-1)===0,'two-step shell exclusion incomplete')
  return {lower:3,counts}
}
