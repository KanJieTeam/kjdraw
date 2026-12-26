// Multipliers for chords 6 (several reaches), 8 and 10, followed by
// complex fourth roots of the forward tangents at v11, v17 and v22.
// All coordinates use at most 24 magnitude bits. The first shape needs
// only 12. Rows one and three share the small exit ray (-527,336).
// Increasing the first multiplier narrows the sector at the origin.
// At 3840 even v22 has 8|y| < x. The last row instead keeps all three
// arcs on one circle with center (0,1221025/16) before reflection.
const plans=[
  [[128,512],1,1,[4,1],[7,4],[4,3]],
  [[512,2048],3,1,[8,1],[3,2],[14,11]],
  [[7168],3,5,[8,1],[19,8],[4,3]],
  [[1024,3840],1,1,[64,1],[15,4],[56,31]],
  [[72],1,1,[32,9],[7,4],[24,23]]
]

export function* pendantShapes(signs) {
  if (!Array.isArray(signs) || signs.length!==2) return
  const [turn,link]=signs
  for (const s of signs) if (s!==1 && s!==-1) return
  for (const [lengths,m,n,a,b,c] of plans) for (const first of lengths) {
    const points=[[0,0]],bulges=[]
    let x=0,y=0,u=1,v=0
    for (const [[r,s],scale] of [[a,first],[b,m],[c,n]]) {
      // With z=u+iv and w=r+is, chord (zw)^2 and bulge tan(arg(w/z))
      // give tangents z^4 and w^4. Each determinant/dot ratio here
      // reduces to a dyadic. Conjugate the whole run for negative turns.
      const p=u*r-v*s,q=u*s+v*r
      x+=scale*(p*p-q*q)
      y+=turn*scale*2*p*q
      points.push([x,y])
      bulges.push(turn*(u*s-v*r)/(u*r+v*s))
      u=r
      v=s
    }
    // Bisect v11--v22 exactly. For either sign the two endpoint
    // tangents of the minor arc v19 -> v17 point strictly into the
    // triangle at their respective ends, keeping its interior clear
    // of the straight sides and the two outward bowing arcs.
    const [h,k]=points[1]
    points.push([(h+x)/2,(k+y)/2])
    bulges.push(link/8)
    yield {points,bulges}
  }
}
