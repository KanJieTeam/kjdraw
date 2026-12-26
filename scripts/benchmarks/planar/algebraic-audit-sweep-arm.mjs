// Each row gives the first chord's integer multiplier and dyadic bulges p/q.
// The longer arms use prefixes of the last row. The fractions were chosen
// for small primitive products, with a longer first chord to limit spread.
const plans=[
  [1,[[1,1024]]],
  [512,[[1,64],[1431,16384]]],
  [40960,[[1,8],[1,512],[120927,2097152]]],
  [2**22,[[1,16],[1,4096],[21,128],[1,32],[3,128],[13111,1048576]]]
]

function primitive(x,y) {
  let a=Math.abs(x),b=Math.abs(y)
  while (b) [a,b]=[b,a%b]
  return [x/a,y/a]
}

export function openArm(signs,direction) {
  if (!Array.isArray(signs) || signs.length<1 || signs.length>6 ||
    !Array.isArray(direction) || direction.length!==2) return null
  const n=signs.length,sign=signs[0],[dx,dy]=direction
  if (!Number.isInteger(dx) || !Number.isInteger(dy) || Math.abs(dx)>4 ||
    Math.abs(dy)>4 || (!dx && !dy) || ![-1,0,1].includes(sign)) return null
  for (const k of signs) if (k!==sign) return null

  const [first,turns]=plans[Math.min(n,4)-1]
  const points=[[0,0]],bulges=[]
  let x=0,y=0,a=1,b=0
  for (let i=0;i<n;i++) {
    // In the initial tangent frame let w=a+ib represent tangent w^4.
    // For z=q+ip take w' proportional to wz. The chord (ww')^2 has
    // direction w^4 z^2, so rotating by +/-2 atan(p/q) gives exactly
    // the incoming w^4 and outgoing w'^4 directions. Remove only positive
    // common factors, keeping all integer products well below 2^53.
    const [p,q]=sign ? turns[i] : [0,1]
    const [c,d]=primitive(a*q-b*p,a*p+b*q)
    const [r,s]=primitive(a*c-b*d,a*d+b*c)
    const scale=sign && i===0 ? first : 1
    // Conjugate for clockwise turns, then multiply by dx+i*dy.
    const u=(r*r-s*s)*scale,v=sign*2*r*s*scale
    x+=dx*u-dy*v
    y+=dy*u+dx*v
    points.push([x,y])
    bulges.push(sign*p/q || 0)
    a=c
    b=d
  }
  // Total absolute turn <= 4 sum(p/q) < 1.2 radians, so the tangent
  // always advances along direction. The graph bends to just one side
  // and stays between the initial tangent and the ray to its last point.
  // In the [1,0] frame the final (X,Y) satisfies 16|Y| < 5X. For any
  // allowed direction each coordinate is bounded by 4(X+|Y|), below
  // 2^24 for up to three edges and 2^33 for the remaining lengths.
  return {points,bulges}
}
