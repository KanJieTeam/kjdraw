import type { Piece, Point } from './arc-certificate.js'

type Circle = NonNullable<Piece['circle']>

// Reconstruct support contacts in the atomic sweep without using the
// builder's event list, radical-axis reduction or cached line direction.
// An empty array denotes no roots. Undefined denotes coincident supports.
function lines(a:Piece,b:Piece):Point[]|undefined {
  // Cramer's rule for the two equations u*x + v*y = k.
  const u=a.a.y-a.b.y,v=a.b.x-a.a.x,k=u*a.a.x+v*a.a.y
  const l=b.a.y-b.b.y,m=b.b.x-b.a.x,n=l*b.a.x+m*b.a.y
  const w=u*m-v*l,x=k*m-v*n,y=u*n-k*l
  if (!w) return x || y ? [] : undefined
  const s=w<0n?-1n:1n
  return [{x:s*x,y:s*y,w:s*w,u:0n,v:0n,r:0n}]
}

function lineCircle(line:Piece,c:Circle):Point[] {
  // At P + tD the equation is a*(w*t)^2 + 2h*(w*t) + g = 0.
  const p=line.a,dx=line.b.x-p.x,dy=line.b.y-p.y
  const vx=c.w*p.x-c.x,vy=c.w*p.y-c.y
  const a=dx*dx+dy*dy,h=dx*vx+dy*vy,g=vx*vx+vy*vy-c.rr
  const r=h*h-a*g
  if (r<0n) return []
  const w=a*c.w,x=w*p.x-h*dx,y=w*p.y-h*dy
  if (!r) return [{x,y,w,r,u:0n,v:0n}]
  return [{x,y,w,r,u:-dx,v:-dy},{x,y,w,r,u:dx,v:dy}]
}

function circles(a:Circle,b:Circle):Point[]|undefined {
  // Lift to a common scale. Resolve the radius vector along the
  // center displacement D and its perpendicular. The two squared
  // distances fix the first component and the square of the second.
  const ux=a.x*b.w,uy=a.y*b.w,dx=b.x*a.w-ux,dy=b.y*a.w-uy
  const k=a.rr*b.w*b.w,l=b.rr*a.w*a.w,d=dx*dx+dy*dy
  if (!d) return k===l ? undefined : []
  const t=d+k-l,r=4n*d*k-t*t
  if (r<0n) return []
  const w=2n*d*a.w*b.w,x=2n*d*ux+t*dx,y=2n*d*uy+t*dy
  if (!r) return [{x,y,w,r,u:0n,v:0n}]
  return [{x,y,w,r,u:dy,v:-dx},{x,y,w,r,u:-dy,v:dx}]
}

export function branchContact(a:Piece,b:Piece):Point[]|undefined {
  if (a.circle) return b.circle ? circles(a.circle,b.circle) : lineCircle(b,a.circle)
  return b.circle ? lineCircle(a,b.circle) : lines(a,b)
}
