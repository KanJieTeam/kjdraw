// Complete corners whose directions have already been constrained by
// another span. These are candidate generators. Only the full embedding
// and signed ray checks can authorize the new positions.
import {binary} from './algebraic-audit-geometry.mjs'
import {openArm} from './algebraic-audit-sweep-arm.mjs'

function gcd(a,b) {
  while (b) [a,b]=[b,a%b]
  return a<0n?-a:a
}
const det=([x,y],[u,v])=>x*v-y*u
const flip=path=>path.toReversed().map(h=>h^1)
const polar=k=>k%2?-1:1

// The two legs A-X-B and A-Y-B use the same arc at A and the same
// line at B. Choose X and Y symmetrically across B. The half-chord
// for two equal sweeps of bulge k is (1-k²)/(2k) times the sagitta.
// For k a power of two, all four points remain dyadic.
function symmetric(data,image,chain,variant) {
  const {at,sign,labels,links}=data
  const [a,b]=sign(chain[0])?chain:flip(chain)
  if (!sign(a) || sign(b)) return false
  const mate=links.some(({chain:p,corner})=>corner && p.length===2 && [p,flip(p)].some(([j,k])=>
    at(j)===at(a) && at(k^1)===at(b^1) && labels[j]===-labels[a] &&
    labels[k^1]===-labels[b^1] && !sign(k) && sign(j)===-sign(a)))
  if (!mate) return false
  const [x,y]=image.points[at(a)],[u,v]=image.points[at(b^1)]
  const k=sign(a)*[0.5,0.25,0.125,0.0625][variant%4],t=(1-k*k)/(2*k)
  image.points[at(b)]=[u-t*(y-v),v+t*(x-u)]
  image.bulges[a>>1]=polar(a)*k
  image.bulges[b>>1]=0
  return true
}

// Solve A+t*d=B+s*e with both parameters strictly positive. Clear
// the odd denominator of the intersection by a common dilation of
// the complete partial image. Do not round the new vertex in isolation.
function intersection(image,u,v,w,d,e) {
  const {points}=image
  const A=points[u].map(binary),B=points[v].map(binary)
  const exp=Math.min(...A.concat(B).map(p=>p[1]))
  const grid=([m,k])=>m<<BigInt(k-exp)
  const delta=B.map((p,i)=>grid(p)-grid(A[i]))
  const den=det(d,e),num=det(delta,e)
  if (num*den<=0n || det(delta,d)*den<=0n) return false
  const g=gcd(den,num)
  const q=(den<0n?-den:den)/g
  if (q>BigInt(Number.MAX_SAFE_INTEGER)) return false
  const m=(den<0n?-num:num)/g
  const shift=1-q.toString(2).length
  const vertex=A.map((p,i)=>Number(grid(p)*q+m*d[i])*2**(exp+shift))
  if (!vertex.every(Number.isFinite)) return false
  const factor=Number(q)*2**shift
  points.forEach((p,i)=>{ points[i]=p.map(t=>t*factor) })
  points[w]=vertex
  return true
}

// For an outgoing tangent T and k=p/q the chord is a positive
// multiple of T (q+ip)^2. A straight leg is the special case p=0.
function chord(direction,p,q,length) {
  if (!direction.every(Number.isSafeInteger)) return null
  let [x,y]=direction.map(x=>-BigInt(x))
  const a=BigInt(q*q-p*p),b=BigInt(2*p*q)
  for (let i=0;i<length;i++) [x,y]=[x*a-y*b,x*b+y*a]
  const d=gcd(x,y)
  return d?[x/d,y/d]:null
}

function finish(image,at,run,p,q) {
  for (const h of run) image.bulges[h>>1]=polar(h)*p/q || 0
  if (run.length!==2) return
  const [h,j]=run,[x,y]=image.points[at(h)],[u,v]=image.points[at(j^1)]
  const r=q*q-p*p
  image.points[at(j)]=[(x+u)/2+(v-y)/r*p*q,(y+v)/2-(u-x)/r*p*q]
}

export function constrain(data,image,link,variant,ray) {
  const {labels,at,fans,sign}=data
  const {points,bulges}=image
  const {chain,corner}=link
  if (chain.length===2 && symmetric(data,image,chain,variant)) return
  const first=chain[0],last=chain.at(-1)^1
  const mate=h=>fans[at(h)].find(j=>labels[j]===-labels[h] && bulges[j>>1]!==undefined)
  const a=mate(first),b=mate(last)
  if (a===undefined && b===undefined) return
  if (a!==undefined && b!==undefined) {
    const left=chain.slice(0,corner),right=flip(chain.slice(corner))
    if (left.length>2 || right.length>2) return
    const [p,q]=[[1,4],[1,8],[1,2],[1,16],[1,1],[2,1],[1,32],[3,4]][variant%8]
    if (chain.length>2 && p>=q) return
    const d=chord(ray(data,image,a),p*sign(first),q,left.length)
    const e=chord(ray(data,image,b),p*sign(last),q,right.length)
    if (d && e && intersection(image,at(first),at(last),at(chain[corner]),d,e)) {
      // Two equal arcs have a combined chord in direction T (q+ip)^4.
      // Clear the sagitta denominator once for both sides.
      if (chain.length>2) points.forEach((pt,i)=>{ points[i]=pt.map(x=>x*(q*q-p*p)) })
      finish(image,at,left,p*sign(first),q)
      finish(image,at,right,p*sign(last),q)
    }
    return
  }
  // A transverse one-edge closing side is free to turn. Construct
  // the smooth side from the prescribed tangent instead of guessing
  // the pivot and then trying to fit the tangent through it.
  const run=a!==undefined?chain.slice(0,corner):flip(chain.slice(corner))
  if (run.length+1!==chain.length) return
  if (data.compact) {
    const closing=a!==undefined?last:first
    bulges[closing>>1]=polar(closing)*sign(closing)/4 || 0
  }
  // The pivot may be a crossing. Construct the opposite free tail in
  // the same tangent frame to avoid compounding two integer rotations.
  if (data.compact) while (run.length<6) {
    const h=run.at(-1),v=at(h^1)
    const next=fans[v].filter(j=>labels[j]===-labels[h^1] && sign(j)===sign(h) &&
      !data.omit.has(j>>1) && !data.lenses.has(j>>1) && !points[at(j^1)])
    if (next.length!==1 || run.includes(next[0])) break
    run.push(next[0])
  }
  const D=ray(data,image,a??b).map(x=>-x)
  const [x,y]=points[at(run[0])],[u,v]=points[at(a!==undefined?last:first)]
  const arm=openArm(run.map(sign),[1,0])
  if (!arm) return
  const offsets=arm.points.slice(1).map(([r,s])=>[D[0]*r-D[1]*s,D[1]*r+D[0]*s])
  const span=Math.max(...offsets.flat().map(Math.abs))
  const length=Math.max(Math.abs(x-u),Math.abs(y-v))
  const factor=2**(Math.floor(Math.log2(length/span))+[0,-1,1,-2,2,-3][variant%6])
  if (!factor || !Number.isFinite(factor)) return
  for (const [j,h] of run.entries()) {
    const [dx,dy]=offsets[j]
    points[at(h^1)]=[x+factor*dx,y+factor*dy]
    bulges[h>>1]=polar(h)*arm.bulges[j] || 0
  }
}
