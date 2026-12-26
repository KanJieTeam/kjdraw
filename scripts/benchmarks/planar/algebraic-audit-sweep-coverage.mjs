// Additional upper bound on Hausdorff distance for two verified images.
// Movable subdivision points need not match. Partition edges by the pair
// of supporting lines or circles they use in the two drawings. Each part
// must have a two-sided cover. Taking the largest bound covers both unions.
// Reject a proposed grouping conservatively when equality is unproved.
import assert from 'node:assert/strict'
import {binary} from './algebraic-audit-geometry.mjs'

const abs=x=>x<0n?-x:x
const norm=([x,y])=>x*x+y*y
const sub=([x,y],[u,v])=>[x-u,y-v]
const compare=(a,b)=>a<b?-1:a>b?1:0
const lex=([x,y],[u,v])=>compare(x,u)||compare(y,v)

function gcd(a,b) {
  while (b) [a,b]=[b,a%b]
  return abs(a)
}

function canonical(x,y,w) {
  const g=gcd(w,gcd(x,y))
  const first=w||x||y
  const divisor=first<0n?-g:g
  return [x/divisor,y/divisor,w/divisor]
}

function carrier(A,B,k) {
  const [dx,dy]=sub(B,A)
  if (!dx && !dy) return null
  if (!k) {
    // Homogeneous equation of the line through A and B.
    return {key:'l'+canonical(dy,-dx,dx*A[1]-dy*A[0]).join()}
  }
  const [m,e]=binary(k)
  const p=m<<BigInt(Math.max(e,0)),q=1n<<BigInt(Math.max(-e,0))
  const v=2n*p*q,d=q*q-p*p
  const [x,y,w]=canonical(v*(A[0]+B[0])-d*dy,v*(A[1]+B[1])+d*dx,2n*v)
  const ray=([a,b])=>[a*w-x,b*w-y]
  const a=ray(A),b=ray(B),r=norm(a)
  assert.equal(norm(b),r)
  return {key:'c'+[x,y,w,r].join(),x,y,w,r,start:k>0?a:b,end:k>0?b:a}
}

// Sort directions about their respective centers, beginning at +x.
// All rays have positive denominators, so equality of directions does
// not require the same denominator or a square root.
function angle(a,b) {
  const half=([x,y])=>Number(y<0n || (!y && x<0n))
  return half(a)-half(b)||compare(a[1]*b[0],a[0]*b[1])
}

function translatedArcs(rows) {
  const [a,b]=rows[0].supports
  if (a.r*b.w**2n!==b.r*a.w**2n) return null
  // Each oriented interval is nonempty and strictly shorter than a
  // turn. Its closure gives the stroke. Equality on every open sector
  // suffices: no isolated point can be contributed by a nonzero arc.
  const stack=[0,0],events=[]
  for (const {supports} of rows) for (const [i,{start,end}] of supports.entries()) {
    if (angle(start,end)>0) stack[i]++
    events.push({i,ray:start,delta:1},{i,ray:end,delta:-1})
  }
  events.sort((a,b)=>angle(a.ray,b.ray))
  const initial=stack.slice()
  for (let i=0;i<events.length;) {
    const ray=events[i].ray
    do {
      const event=events[i++]
      stack[event.i]+=event.delta
    } while (i<events.length && !angle(ray,events[i].ray))
    if (Boolean(stack[0])!==Boolean(stack[1])) return null
  }
  assert.deepEqual(stack,initial)
  // Equal radii and equal angular coverage give a pure translation.
  return [norm([a.x*b.w-b.x*a.w,a.y*b.w-b.y*a.w]),(a.w*b.w)**2n]
}

// Only connected sets of collinear segments can be replaced by the
// chord of their extreme points. A common infinite support alone would
// lose gaps. Follow shared vertices independently of edge orientation.
function connectedSegments(rows,images) {
  const adjacent=new Map()
  for (const {from,to} of rows) for (const [i,j] of [[from,to],[to,from]]) {
    if (!adjacent.has(i)) adjacent.set(i,[])
    adjacent.get(i).push(j)
  }
  let peak=0n,count=0
  for (const first of adjacent.keys()) {
    const component=new Set([first])
    for (const i of component) {
      for (const j of adjacent.get(i)) component.add(j)
      adjacent.delete(i)
    }
    const [[a,b],[c,d]]=images.map(points=>{
      let lo=points[first],hi=lo
      for (const i of component) {
        if (lex(points[i],lo)<0) lo=points[i]
        if (lex(points[i],hi)>0) hi=points[i]
      }
      return [lo,hi]
    })
    // Match the two ends in either order and interpolate on each chord.
    // The norm of an affine difference is convex on the unit interval.
    const max=(a,b)=>a>b?a:b
    const direct=max(norm(sub(a,c)),norm(sub(b,d)))
    const reverse=max(norm(sub(a,d)),norm(sub(b,c)))
    peak=max(peak,direct<reverse?direct:reverse)
    count++
  }
  return {peak,count}
}

function ceilDistance(n,d,unit) {
  if (!n) return {mantissa:'0',exponent:0}
  // Outward rounding on the grid of the smallest binary64 subnormal.
  const scaled=n<<BigInt(2*(unit+1074))
  const ceiling=(scaled+d-1n)/d
  let x=1n<<BigInt(Math.ceil(ceiling.toString(2).length/2))
  for (;;) {
    const y=(x+ceiling/x)>>1n
    if (y>=x) break
    x=y
  }
  if (x*x<ceiling) x++
  assert.ok((x-1n)**2n*d<scaled && scaled<=x*x*d)
  const low=x&-x
  return {mantissa:String(x/low),exponent:low.toString(2).length-1075}
}

export function coverUpper(graph,base,candidate) {
  const images=[base,candidate]
  let unit=0
  const powers=images.map(image=>image.points.map(p=>p.map(x=>{
    const pair=binary(x)
    unit=Math.min(unit,pair[1])
    return pair
  })))
  const points=powers.map(ps=>ps.map(pair=>pair.map(([n,e])=>n<<BigInt(e-unit))))
  const buckets=new Map()
  for (const [j,{from,to}] of graph.edges.entries()) {
    const supports=images.map(({bulges},i)=>carrier(points[i][from],points[i][to],bulges[j]))
    const [a,b]=supports
    if (!a || !b || a.key[0]!==b.key[0]) return null
    if (a.r && a.r*b.w**2n!==b.r*a.w**2n) return null
    const key=a.key+'/'+b.key
    if (!buckets.has(key)) buckets.set(key,[])
    buckets.get(key).push({from,to,supports})
  }
  let n=0n,d=1n,circles=0,segments=0
  for (const rows of buckets.values()) {
    let bound
    if (rows[0].supports[0].r) {
      bound=translatedArcs(rows)
      if (!bound) return null
      circles++
    } else {
      const {peak,count}=connectedSegments(rows,points)
      bound=[peak,1n]
      segments+=count
    }
    const [u,v]=bound
    if (u*d>n*v) [n,d]=bound
  }
  return {circles,segments,upper:ceilDistance(n,d,unit)}
}
