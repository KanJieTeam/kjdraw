function gcd(a,b) {
  while (b) [a,b]=[b,a%b]
  return a
}

// In units of atan(1/q), a chord with bulge s/q has tangents at
// heading - 2s and heading + 2s. Center the chord headings about zero
// before realizing them as integer powers of q+i or its conjugate.
function strand(signs,q) {
  let angle=0
  const headings=signs.map(s=>{
    angle+=4*s
    return angle-2*s
  })
  const mid=(Math.min(...headings)+Math.max(...headings))/2
  const steps=[]
  let height=1,up=0,down=0
  for (const heading of headings) {
    const k=heading-mid
    let x=1,y=0
    for (let j=0;j<Math.abs(k);j++) [x,y]=[q*x-y,x+q*y]
    if (k<0) y=-y
    if (y) {
      height*=Math.abs(y)/gcd(height,Math.abs(y))
      if (y>0) up++
      else down++
    }
    steps.push([x,y])
  }
  // Equalize the total rises and falls using positive multipliers only.
  // A horizontal step between two nonzero tilts has two symmetric
  // companions. Choose its length so the width has odd part just 3,
  // keeping the caller's common scale small for three consecutive arcs.
  let flat=1
  if (up && up+down<steps.length) {
    const span=Math.max(...headings)-mid
    const [outer]=steps.find(([,y])=>y)
    flat=3*q**span-2*outer
  }
  const points=[[0,0]]
  for (const [x,y] of steps) {
    const m=y?(height/Math.abs(y))*(y>0?down:up):flat
    const [u,v]=points.at(-1)
    points.push([u+x*m,v+y*m])
  }
  return points
}

// Each row places the pivot at (a, +/-h) on a chord of length a+b.
// The last entry is the power-of-two bulge denominator. Each tilt
// leaves more than 6 atan(1/q) to either axis, enough for three turns.
// Thus x strictly increases and the two runs have opposite y slopes.
const near=[[4,4,1,32],[8,8,1,64],[2,2,1,16],[2,6,1,64],[6,2,1,64],[16,16,1,128]]
const far=[[1,1,2,16],[1,1,4,32],[1,1,1,8],[1,3,4,32],[3,1,4,32],[1,1,8,64]]

export function* cornerShapes(signs,inside,cut) {
  if (!Array.isArray(signs) || !Number.isInteger(cut) || cut<1 || cut>=signs.length) return
  if (cut>3 || signs.length-cut>3) return
  for (const s of signs) if (s!==0 && s!==1 && s!==-1) return
  for (const [a,b,h,q] of inside?near:far) {
    const left=strand(signs.slice(0,cut),q),right=strand(signs.slice(cut),q)
    // Integer similarities map both widths to the same grid. Moving
    // the pivot across the axis preserves the directed bulges.
    const u=left.at(-1)[0],v=right.at(-1)[0],g=gcd(u,v)
    const scale=u/g*v
    for (const y of [h,-h]) {
      const points=left.map(([r,s])=>[(a*r-y*s)*(v/g),(y*r+a*s)*(v/g)])
      for (const [r,s] of right.slice(1)) {
        points.push([a*scale+(b*r+y*s)*(u/g),y*scale+(b*s-y*r)*(u/g)])
      }
      yield {points,bulges:signs.map(s=>s/q || 0)}
    }
  }
}
