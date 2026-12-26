// Candidate placements for six concentric circles in one rounding cell.
// Vectors run from the innermost to the outermost ring. For diameters
// the half-step center makes both tips integral in binary64 rank space.
import {lex,point} from './algebraic-audit-geometry.mjs'
import {neighbor} from './algebraic-audit-recovery-contact.mjs'
import {failure} from './algebraic-audit-recovery-search.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'

const layouts=[
  [[.5,0],[.5,1],[1.5,0],[1.5,1],[.5,2],[1.5,2]],
  // Along a seam the next tip must also be reachable by a straight
  // segment leaving the previous disk. Increasing radius alone can fail.
  [[.5,0],[1.5,0],[2.5,0],[2.5,1],[2.5,2],[2.5,3]],
  [[1,0],[2,0],[2,1],[3,1],[3,2],[3,3]]
]
const axial=layouts[0].map((_,i)=>[i+1,0])

function step(value,n) {
  for (let i=0;i<Math.abs(n) && Number.isFinite(value);i++) value=neighbor(value,Math.sign(n))
  return value
}

export function placeShells(raw,graph,base) {
  if (!Array.isArray(raw) || !Array.isArray(graph?.points) || !Array.isArray(graph.edges) ||
      !Array.isArray(base?.points) || base.points.length!==graph.points.length ||
      !Array.isArray(base.bulges) || base.bulges.length!==graph.edges.length) return null
  const lines=raw.filter(Array.isArray),axes=lines.length,cross=axes===2
  if (axes>2 || lines.some(line=>line[2]!==0)) return null
  const circles=raw.filter(r=>!Array.isArray(r))
  const [cx,cy]=circles[0]?.center??[]
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || circles.some(c=>
    c?.center?.[0]!==cx || c.center[1]!==cy || !Number.isFinite(c.radius) || c.radius<=0 ||
    c.startAngle!==undefined || c.endAngle!==undefined)) return null
  const straddles=(a,b,c)=>Math.min(a,b)<c && c<Math.max(a,b)
  if (axes && !lines.some(([x,y,,u,v])=>y===cy && v===cy && straddles(x,u,cx))) return null
  if (cross && !lines.some(([x,y,,u,v])=>x===cx && u===cx && straddles(y,v,cy))) return null

  // Opposite source uses of the same atom contribute just one pair of
  // vertices. Group by radius so input order and winding are immaterial.
  const rings=new Map(circles.map(c=>[c.radius,new Set()]))
  const count=cross?4:2
  if (rings.size!==layouts[axes].length ||
      graph.points.length!==count*rings.size+2*axes+Number(cross)) return null
  for (const {from,to,uses} of graph.edges) {
    const source=raw[uses?.[0]?.source]
    if (Array.isArray(source)) continue
    const ring=rings.get(source?.radius)
    if (!ring) return null
    ring.add(from).add(to)
  }
  const exact=graph.points.map(p=>point(...['x','y','w','u','v','r'].map(k=>BigInt(p[k]))))
  const tips=[]
  for (const radius of [...rings.keys()].sort((a,b)=>a-b)) {
    const ids=[...rings.get(radius)]
    if (ids.length!==count ||
        ids.some(i=>base.points[i]?.[0]!==cx || base.points[i][1]!==cy)) return null
    // Exact lexicographic order is west, [south, north,] east.
    tips.push(ids.sort((a,b)=>lex(exact[a],exact[b])))
  }

  for (const vectors of [layouts[axes],axial]) {
    const shift=cross || vectors===axial ? 0 : .5
    const points=base.points.map(p=>p.slice())
    const at=(x,y)=>[step(cx,shift+x),step(cy,y)]
    for (const [i,ids] of tips.entries()) {
      const [x,y]=vectors[i]
      points[ids[0]]=at(-x,-y)
      points[ids.at(-1)]=at(x,y)
      if (cross) {
        points[ids[1]]=at(y,-x)
        points[ids[2]]=at(-y,x)
      }
    }
    if (!points.every(p=>p.every(Number.isFinite))) continue
    try {
      auditRoundedEmbedding(graph,{points,bulges:base.bulges})
      return points
    } catch (error) {
      if (error.message!=='rounded vertex collision') failure(error)
    }
  }
  return null
}
