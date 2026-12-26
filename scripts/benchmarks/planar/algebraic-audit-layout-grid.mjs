// For outward chord vectors A,B, signed outgoing bulges a,b require
// (A.B,A x B) parallel to (1-ia)^2 (1+ib)^2. In integer coordinates
// every nonzero solution is an integral multiple of a primitive pair.
// Bound the available dot and determinant magnitudes for a whole box
// of binary64 words without enumerating their Cartesian product.
import {binary} from './algebraic-audit-geometry.mjs'
import {choices} from './algebraic-audit-recovery-contact.mjs'

const view=new DataView(new ArrayBuffer(8))
const maxWord=0x7fefffffffffffffn
const abs=x=>x<0n?-x:x
const max=(a,b)=>a>b?a:b
function cell(x,r) {
  view.setFloat64(0,Math.abs(x))
  const w=view.getBigUint64(0)*(x<0?-1n:1n)
  const left=max(-maxWord,w-r),right=-max(-maxWord,-w-r)
  const first=left<=0n && right>=0n?0n:left>0n?left:-right
  const exponent=Number(first>>52n)
  return {left,right,e:(exponent||1)-1075}
}

function lift(w,exp) {
  view.setBigUint64(0,abs(w))
  const [m,e]=binary(view.getFloat64(0))
  return (w<0n?-m:m)<<BigInt(e-exp)
}

function bounds(centers,radius) {
  const boxes=centers.map(p=>p.map(x=>cell(x,BigInt(radius))))
  const exp=Math.min(...boxes.flat().map(c=>c.e))
  const [a,b,c]=boxes.map(p=>p.map(t=>[lift(t.left,exp),lift(t.right,exp)]))
  const extent=(p,d)=>max(abs(a[d][0]-p[d][1]),abs(a[d][1]-p[d][0]))
  const x=extent(b,0),y=extent(b,1),u=extent(c,0),v=extent(c,1)
  return [x*u+y*v,x*v+y*u]
}

function material(k) {
  const [m,e]=binary(k)
  return [m<<BigInt(Math.max(0,e)),1n<<BigInt(Math.max(0,-e))]
}

function required([a,b],[c,d]) {
  const x=b*d+a*c,y=b*c-a*d
  const dot=abs(x*x-y*y),cross=abs(2n*x*y)
  let u=dot,v=cross
  while (v) [u,v]=[v,u%v]
  return [dot/u,cross/u]
}

function problem(graph,base,initial,pair) {
  const [h,j]=pair
  const at=t=>graph.edges[t>>1][t%2?'to':'from']
  const centers=[at(h),at(h^1),at(j^1)].map(v=>base.points[v])
  function options(t) {
    const i=t>>1
    const values=base.bulges[i]?choices(base.bulges[i]):[initial[i]]
    return values.map(k=>material(t%2?-k:k))
  }
  const need=options(h).flatMap(k=>options(j).map(b=>required(k,b)))
  return {centers,need}
}

// Report a proved lower bound only. Other pairs may give stronger ones.
// Restrict the numeric radius so it and its successor are safe integers.
export function blockedGrid(graph,base,initial,pair) {
  const {centers,need}=problem(graph,base,initial,pair)
  function excluded(radius) {
    const [a,b]=bounds(centers,radius)
    return need.every(([x,y])=>x>a || y>b)
  }
  if (!excluded(1)) return null
  let low=1,high=2
  while (high<=2**52 && excluded(high)) {
    low=high
    high*=2
  }
  while (low+1<high && low<2**52) {
    const mid=low+Math.floor((high-low)/2)
    if (excluded(mid)) low=mid
    else high=mid
  }
  return {pair,radius:low}
}

// If the origin's tiny neighbors spoil the common grid, separate them.
// Work in a restricted range where rounding the tiny coordinates back
// to zero cannot change an integer determinant equality (checked again
// by a direct residual estimate in the verifier). This sufficient test
// keeps the interval about the unperturbed dot and determinant, allowing
// a gap between consecutive multiples even away from zero.
export function scaleBound(graph,base,initial,pair) {
  const {centers,need}=problem(graph,base,initial,pair)
  const values=centers.flat().map(Math.abs),r=2**40
  if (!values.includes(0) || values.some(v=>v && (v<2**-40 || v>2**32)) ||
    need.some(row=>row.some(v=>v>1n<<512n))) return null
  const exp=Math.min(...values.filter(Boolean).map(v=>cell(v,BigInt(r)).e))
  if (!Number.isFinite(exp)) return null
  const vectors=centers.map(p=>p.map(x=>{
    if (!x) return [0n,0n]
    const {left,right}=cell(x,BigInt(r))
    const [m,e]=binary(x),v=m<<BigInt(e-exp)
    return [v,max(v-lift(left,exp),lift(right,exp)-v)]
  }))
  const [origin,...ends]=vectors
  const chords=ends.map(p=>p.map(([t,d],i)=>[t-origin[i][0],d+origin[i][1]]))
  // There is no risk of collapse from trimming if no coordinate of
  // this chord was trimmed. Vertex injectivity then suffices.
  for (const [i,row] of chords.entries()) if ((centers[0].includes(0) ||
    centers[i+1].includes(0)) && row.every(([x,e])=>abs(x)<=e)) return null
  function product([x,u],[y,v]) {
    return [x*y,abs(x)*v+abs(y)*u+u*v]
  }
  function misses(s,[a,u],[b,v],sign) {
    const z=abs(a+sign*b),d=u+v
    if (!s) return z>d
    if (z+d<s) return true
    return z%s>d && s-z%s>d
  }
  const [[x,y],[u,v]]=chords
  return need.every(([a,b])=>misses(a,product(x,u),product(y,v),1n) ||
    misses(b,product(x,v),product(y,u),-1n))?r:null
}
