import {ringCenter16,ringTemplate} from './algebraic-audit-sweep-polygon.mjs'

// Translate the first common vertex to zero. The other landmark is
// either the second common vertex or the center (in units of 1/16).
function frames(path,at,[start,end]) {
  const rows=ringTemplate(path.length)
  if (!rows) return []
  const [cx,cy]=ringCenter16(path.length)
  const a=path.findIndex(h=>at(h)===start),b=path.findIndex(h=>at(h)===end)
  return rows.map((_,shift)=>{
    const row=i=>rows[(i+shift)%rows.length]
    const [x,y]=row(a)
    const delta=([u,v])=>[BigInt(u-x),BigInt(v-y)]
    const center=[BigInt(cx-16*x),BigInt(cy-16*y)]
    const arcs=path.map((h,i)=>{
      const p=row(i),k=p[2]
      return {v:at(h),edge:h>>1,point:delta(p),bulge:h%2?-k:k}
    })
    return {arcs,center,axis:b<0?center:delta(row(b))}
  })
}

function multiply([x,y],[u,v],s) {
  return [s*(x*u-y*v),s*(x*v+y*u)]
}

function gcd(a,b) {
  while (b) [a,b]=[b,a%b]
  return a
}

function image(graph,a,b,s,t) {
  const [x,y]=multiply(a.center,b.axis,s),[u,v]=multiply(b.center,a.axis,t)
  if (x===u && y===v) return null // Coincident circles.
  const points=new Array(graph.points.length),bulges=new Array(graph.edges.length)
  let divisor=0n,peak=0n
  function draw({arcs},axis,factor) {
    for (const arc of arcs) {
      const p=multiply(arc.point,axis,factor)
      points[arc.v]=p
      bulges[arc.edge]=arc.bulge
      for (const value of p) {
        const d=value<0n?-value:value
        divisor=gcd(divisor,d)
        if (d>peak) peak=d
      }
    }
  }
  draw(a,b.axis,s)
  draw(b,a.axis,t)
  // Cancel a common integer factor before conversion. Leave room for
  // attachments by scaling the largest magnitude into [1,2).
  const max=peak/divisor
  if (max>BigInt(Number.MAX_SAFE_INTEGER)) return null
  const scale=2**(1-max.toString(2).length)
  return {points:points.map(p=>p.map(z=>Number(z/divisor)*scale)),bulges}
}

// Paths are verified CCW circuits. Multiplication by the other chord
// maps both chords to the same complex product, preserving orientation.
// With one contact, use the center vectors instead. Their product gives
// a common normal, with both nesting orders and external tangency.
export function* pairedRings(graph,first,second) {
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  const edges=new Set([...first,...second].map(h=>h>>1))
  if (edges.size!==first.length+second.length) return
  const vertices=new Set(first.map(at)),shared=second.map(at).filter(v=>vertices.has(v))
  if (shared.length!==1 && shared.length!==2) return
  const left=frames(first,at,shared),right=frames(second,at,shared)
  const factors=shared.length===1?[[1n,2n],[2n,1n],[1n,-1n]]:[[1n,1n]]
  let count=0
  for (const a of left) for (const b of right) for (const [s,t] of factors) {
    const candidate=image(graph,a,b,s,t)
    if (!candidate) continue
    yield candidate
    if (++count===128) return
  }
}
