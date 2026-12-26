// A bridge from a ring can support a split circular segment with a
// transverse arc down to its chord. Recognize it after tree peeling,
// when spare extensions at the four crossings have disappeared.
import {pendantShapes} from './algebraic-audit-sweep-pendant.mjs'

export function* pendants({at,sign,core},labels,path) {
  const ring=new Set(path.map(at))
  const follows=h=>core[at(h^1)].find(t=>labels[t]===-labels[h^1] && sign(t)===sign(h))
  for (const start of ring) for (const h of core[start]) {
    const a=at(h^1)
    if (!sign(h) || ring.has(a) || core[a].length!==3) continue
    const i=follows(h),j=core[a].find(t=>!sign(t))
    if (i===undefined || j===undefined) continue
    const k=follows(i),l=follows(j)
    if (k===undefined || l===undefined) continue
    const b=at(i^1),c=at(k^1),d=at(j^1)
    if (at(l^1)!==c || new Set([a,b,c,d]).size!==4 || [b,c,d].some(v=>ring.has(v)) ||
        core[b].length!==3 || core[c].length!==2 || core[d].length!==3) continue
    const m=core[d].find(t=>at(t^1)===b)
    if (m===undefined || !sign(m)) continue
    // Omitting only l and m converts this block into an attached tree.
    // All six edges are restored in one common similarity frame.
    for (const shape of pendantShapes([sign(h),sign(m)])) {
      yield {h,prune:[l>>1,m>>1],vertices:[a,b,c,d],arcs:[h,i,k,m],lines:[j,l],shape}
    }
  }
}

export function plantPendant(data,image,reach,pending,direction) {
  const {h,vertices,arcs,lines,shape}=data.pendant
  const {points,bulges}=image,[x,y]=points[data.at(h)],[a,b]=direction
  const magnitude=Math.max(...shape.points.flat().map(Math.abs))*Math.max(Math.abs(a),Math.abs(b))
  const scale=2**Math.floor(Math.log2(reach/magnitude))
  if (!scale || !Number.isFinite(scale) || vertices.some(v=>points[v])) return false
  for (const [j,v] of vertices.entries()) {
    const [u,w]=shape.points[j+1]
    points[v]=[x+scale*(a*u-b*w),y+scale*(b*u+a*w)]
    if (!points[v].every(Number.isFinite)) return false
    pending.push([v,reach/16])
  }
  for (const [j,t] of arcs.entries()) bulges[t>>1]=(t%2?-1:1)*shape.bulges[j]
  for (const t of lines) bulges[t>>1]=0
  return true
}
