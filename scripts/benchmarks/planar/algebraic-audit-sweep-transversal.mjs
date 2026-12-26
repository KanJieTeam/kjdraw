// Two CCW rings share U,V. In the five-arc ring P,U,C,R,V move U,C
// along prescribed chord directions so P,X,R line up, with X the split
// of U-X-V on the other ring. Keeping every chord direction preserves
// the tangent at each end for a fixed bulge, even after changing length.
import {ringTemplate} from './algebraic-audit-sweep-polygon.mjs'

const dot=([x,y],[u,v])=>x*u+y*v
const det=([x,y],[u,v])=>x*v-y*u
const sub=([x,y],[u,v])=>[x-u,y-v]
const add=([x,y],[u,v])=>[x+u,y+v]
const mul=([x,y],[u,v])=>[x*u-y*v,x*v+y*u]
const scale=([x,y],z)=>[x*z,y*z]
const conj=([x,y])=>[x,-y]
const abs=x=>x<0n?-x:x
function gcd(a,b) {
  while (b) [a,b]=[b,a%b]
  return abs(a)
}
const rotate=(rows,i)=>rows.slice(i).concat(rows.slice(0,i))
function relative(rows) {
  const points=rows.map(p=>p.slice(0,2).map(BigInt))
  return points.map(v=>sub(v,points[0]))
}

function align(first,second) {
  const [p,u,c,r,v]=relative(first),b=relative(second),z=b[2]
  // P=0. The second ring gives (X-U)/(V-U) = m/D in the complex
  // plane. Set U=t*u and solve det((D-m)*t*u+m*v,r)=0 for t=n/d.
  const D=dot(z,z),m=mul(b[1],conj(z)),one=sub([D,0n],m)
  let n=-det(mul(m,v),r),d=det(mul(one,u),r)
  if (n*d<=0n) return null
  if (d<0n) { d=-d; n=-n }
  // Solve d*(R-U) = (l/s)*h + positive*j in the two original
  // directions. Discard any solution reversing an incident chord.
  const h=sub(c,u),j=sub(r,c),diag=sub(scale(r,d),scale(u,n))
  let l=det(diag,j),s=det(h,j)
  if (l*s<=0n || det(h,diag)*s<=0n) return null
  if (s<0n) { s=-s; l=-l }
  const U=scale(u,n),V=scale(v,d),C=add(scale(U,s),scale(h,l))
  const delta=mul(sub(V,U),conj(z))
  const outer=[p,scale(U,D*s),scale(C,D),scale(r,d*D*s),scale(V,D*s)]
  const inner=b.map(w=>scale(add(scale(U,D),mul(w,delta)),s))
  if (det(inner[1],outer[3]) || dot(inner[1],outer[3])<=0n ||
      dot(sub(outer[3],inner[1]),outer[3])<=0n) return null
  // Clear the single common factor before converting either ring.
  const entries=outer.concat(inner).flat(),div=entries.reduce(gcd)
  if (!div || entries.some(t=>abs(t)>div*BigInt(Number.MAX_SAFE_INTEGER))) return null
  const pack=(points,rows)=>points.map(([x,y],i)=>[Number(x/div),Number(y/div),rows[i][2]])
  return {outer:pack(outer,first),inner:pack(inner,second)}
}

export function* transversalTemplates(n) {
  const a=ringTemplate(5),b=ringTemplate(n)
  if (!b || n<3) return
  for (let i=0;i<a.length;i++) for (let j=0;j<b.length;j++) {
    const rows=align(rotate(a,i),rotate(b,j))
    if (rows) yield rows
  }
}

export function* transversalImages(graph,data,second) {
  const {path,links,at,sign,labels}=data
  const lines=links.flatMap(t=>t.chain)
  if (lines.length!==2 || lines.some(sign)) return
  const [a,b]=path.length===5?[path,second]:[second,path]
  if (a.length!==5) return
  const from=(v,w)=>lines.flatMap(h=>[h,h^1]).find(h=>at(h)===v && at(h^1)===w)
  for (let i=0;i<5;i++) {
    const first=rotate(a,i),[p,u,,r,v]=first.map(at)
    const j=b.findIndex(h=>at(h)===u)
    if (j<0) continue
    const other=rotate(b,j),x=at(other[1])
    if (at(other[2])!==v || first.some(h=>at(h)===x)) continue
    const h=from(x,p),k=from(x,r)
    if (h===undefined || k===undefined || labels[h]!==-labels[k]) continue
    for (const {outer,inner} of transversalTemplates(b.length)) {
      const points=new Array(graph.points.length),bulges=new Array(graph.edges.length)
      for (const [walk,rows] of [[first,outer],[other,inner]]) {
        for (const [idx,t] of walk.entries()) {
          const [x,y,turn]=rows[idx]
          points[at(t)]=[x,y]
          bulges[t>>1]=t%2?-turn:turn
        }
      }
      bulges[h>>1]=bulges[k>>1]=0
      yield {points,bulges}
    }
  }
}
