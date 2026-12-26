// Preconditions: exact input incidence, nearest-even vertices, and a
// nondegenerate projected embedding have all been checked. Count line
// supports once per vertex irrespective of duplicated source uses.
import {ensure,binary,sign} from './algebraic-audit-geometry.mjs'
import {lineGrid,crossingObstruction,verifyLineObstruction} from './algebraic-audit-line-obstruction.mjs'
import {deflectionCertificate,greaterDeflection} from './algebraic-audit-deflection.mjs'
import {verifyDeflection} from './algebraic-audit-deflection-angle-proof.mjs'

function onLine(line,[x,y],base) {
  const [n,e]=binary(x),[m,f]=binary(y),grid=Math.min(e,f,base)
  const a=(n<<BigInt(e-grid))-(line.x<<BigInt(base-grid))
  const b=(m<<BigInt(f-grid))-(line.y<<BigInt(base-grid))
  return a*line.dy===b*line.dx
}

export function lineBends(raw,graph,base,points,carriers,rays) {
  const lines=lineGrid(raw,base)
  const incident=graph.points.map(()=>[])
  for (const [i,{from,to,uses}] of graph.edges.entries()) {
    const {source,reverse}=uses[0],line=lines[source]
    if (!line) continue
    const direction=reverse?-1:1
    const ray=rays[2*i]
    ensure((!ray.x || sign(ray.x)===direction*sign(line.dx)) &&
      (!ray.y || sign(ray.y)===direction*sign(line.dy)),'nonmonotone line projection')
    incident[from].push({h:2*i,source})
    incident[to].push({h:2*i+1,source})
  }
  let pairs=0,changed=0,rightAngles=0,cuts=0,unrepresentable=0,peak=null
  const reasons={},examples={}
  for (const [vertex,fan] of incident.entries()) {
    if (fan.length<2) continue
    const used=new Map()
    for (const {h,source} of fan) {
      const support=carriers[h>>1]
      const mate=used.get(support)
      if (!mate) {
        used.set(support,{h,source})
        continue
      }
      pairs++
      // Rounding a scalar to nearest-even is monotone. On each axis
      // both successive differences therefore either agree in sign
      // or one vanishes. Their dot product cannot be negative, giving
      // the sharp pi/2 bound. Here both rays point OUT of the vertex.
      const a=rays[mate.h],b=rays[h]
      ensure(a.x*b.x<=0n && a.y*b.y<=0n,'straight line turned beyond a right angle')
      const det=a.x*b.y-a.y*b.x
      if (!det) continue
      changed++
      const dot=-a.x*b.x-a.y*b.y,cross=det<0n?-det:det
      if (!dot) rightAngles++
      if (greaterDeflection({cross,dot},peak)) peak={cross,dot,pair:[mate.h,h]}
    }
    if (used.size<2) continue
    cuts++
    // Any two distinct line supports force the same unique crossing.
    // At a nonrepresentable crossing no line can end, since all line
    // endpoints were binary64 inputs. Both segments straddle the root.
    const [i,j]=Array.from(used.values(),m=>m.source)
    const witness=crossingObstruction(lines[i],lines[j],base,[i,j])
    const p=points[vertex]
    ensure(!witness===(onLine(lines[i],p,base) && onLine(lines[j],p,base)),
      'crossing representability mismatch')
    if (witness) {
      verifyLineObstruction(raw,witness)
      const {reason}=witness
      unrepresentable++
      reasons[reason]=(reasons[reason]??0)+1
      examples[reason]??={vertex,witness}
    }
  }
  const maximum=deflectionCertificate(peak)
  if (peak) verifyDeflection(peak.cross,peak.dot,maximum.radians)
  return {pairs,changed,rightAngles,maximum,cuts,unrepresentable,reasons,examples}
}
