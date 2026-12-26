// Two three-arc loops joined by a single edge. Each loop has a smooth
// pole M and two corners A,B. In the CCW frame A=(-3,0), B=(3,0),
// M=(0,4), equal positive bulges 1/2 give the outgoing and reversed
// incoming rays below. Match one of these to the connector at each end.
const rows=[[-3,0],[3,0],[0,4]]
const rays=[[[3,-4],[-7,24]],[[7,24],[-3,-4]]]

export function linkedIsland({at,sign,core},labels,vertices) {
  if (vertices.length!==6 || vertices.some(v=>![2,3].includes(core[v].length))) return null
  const anchors=vertices.filter(v=>core[v].length===3)
  if (anchors.length!==2) return null
  const joins=core[anchors[0]].filter(h=>at(h^1)===anchors[1])
  if (joins.length!==1) return null
  const connector=joins[0],walk=[],template=[]
  for (const [i,v] of anchors.entries()) {
    const h=connector^i
    const loop=[]
    let p=v
    for (let j=0;j<3;j++) {
      const edges=core[p].filter(t=>(t>>1)!==(h>>1) && sign(t)>0)
      if (edges.length!==1) return null
      loop.push(edges[0])
      p=at(edges[0]^1)
    }
    if (p!==v || new Set(loop.map(at)).size!==3) return null
    const smooth=loop.map((t,j)=>labels[t]===-labels[loop.at(j-1)^1])
    if (smooth[0] || smooth[1]===smooth[2]) return null
    const row=smooth[1]?1:0
    const mate=[loop[0],loop[2]^1].findIndex(t=>labels[t]===-labels[h])
    if (mate<0) return null
    // Rotate by the negative connector tangent times the conjugate of
    // the matching ray. A power-of-two scaling separates the two loops.
    const [a,b]=rays[row][mate],x=(i?1:-1)*(sign(h)?63:64),y=16*sign(connector)
    const r=x*a+y*b,s=y*a-x*b
    const scale=Math.max(Math.abs(a),Math.abs(b))>4?8192:2048
    for (const [j,t] of loop.entries()) {
      const [u,w]=rows[(j+row)%3].map((z,k)=>z-rows[row][k])
      walk.push(t)
      template.push([(i?2:-2)+(r*u-s*w)/scale,(r*w+s*u)/scale,0.5])
    }
  }
  if (new Set(walk.map(at)).size!==6) return null
  return {walk,template,connector:connector>>1}
}
