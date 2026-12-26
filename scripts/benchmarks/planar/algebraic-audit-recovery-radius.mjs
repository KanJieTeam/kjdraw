import {isProxy} from 'node:util/types'
import {ensure,sign} from './algebraic-audit-geometry.mjs'

// As in the one-step proof, require dense arrays of own data properties.
function checkArray(a,name) {
  ensure(!isProxy(a) && Array.isArray(a) && Reflect.ownKeys(a).length===a.length+1,name)
}

function entry(a,i) {
  const d=Object.getOwnPropertyDescriptor(a,i)
  ensure(d?.enumerable && Object.hasOwn(d,'value'),'missing or invalid entry '+i)
  return d.value
}

// Consecutive finite values have consecutive ranks, including -MIN, 0, MIN.
const view=new DataView(new ArrayBuffer(8))
function rank(x) {
  ensure(Number.isFinite(x),'non-finite coordinate')
  view.setFloat64(0,Math.abs(x))
  const word=view.getBigUint64(0)
  return x<0 ? -word : word
}
const last=rank(Number.MAX_VALUE)
const distance=(a,b)=>a<b ? b-a : a-b

function readPoint(points,i) {
  const pair=entry(points,i)
  checkArray(pair,'invalid coordinate pair')
  ensure(pair.length===2,'invalid coordinate count')
  return [rank(entry(pair,0)),rank(entry(pair,1))]
}

// Clip the closed rank interval first, then count sites as unit cells.
function interval(x,r) {
  return [x-r < -last ? -last : x-r,(x+r>last ? last : x+r)+1n]
}

function hasCapacity(centers,r,needed) {
  const events=[],index=new Map()
  for (const [x,y] of centers.values()) {
    const [left,right]=interval(x,r),[bottom,top]=interval(y,r)
    events.push([left,bottom,top,1],[right,bottom,top,-1])
    index.set(bottom,0)
    index.set(top,0)
  }
  events.sort((a,b)=>sign(a[0]-b[0]))
  const ys=[...index.keys()].sort((a,b)=>sign(a-b))
  ys.forEach((y,i)=>index.set(y,i))

  // Each node spans [ys[lo],ys[hi]). A whole-span cover takes precedence
  // over its children, whose partial coverage survives a later removal.
  const cover=new Uint32Array(4*ys.length),length=Array(4*ys.length).fill(0n)
  function update(node,lo,hi,from,to,delta) {
    if (from<=lo && hi<=to) cover[node]+=delta
    else {
      const mid=Math.floor((lo+hi)/2)
      if (from<mid) update(2*node,lo,mid,from,to,delta)
      if (to>mid) update(2*node+1,mid,hi,from,to,delta)
    }
    if (cover[node]) length[node]=ys[hi]-ys[lo]
    else length[node]=hi-lo===1 ? 0n : length[2*node]+length[2*node+1]
  }

  let area=0n,previous=events[0][0]
  for (const [x,bottom,top,delta] of events) {
    area+=(x-previous)*length[1]
    if (area>=needed) return true
    update(1,0,ys.length-1,index.get(bottom),index.get(top),delta)
    previous=x
  }
  return false
}

function capacityRadius(centers,count) {
  if (centers.size===count) return 0n
  const enough=r=>hasCapacity(centers,r,BigInt(count))
  // Even a single corner provides (r+1)^2 sites before the opposite limit.
  let lo=0n,hi=1n
  while (!enough(hi)) {
    lo=hi
    hi*=2n
  }
  while (hi-lo>1n) {
    const mid=(lo+hi)/2n
    if (enough(mid)) hi=mid
    else lo=mid
  }
  return hi
}

// The lower bound tests only the supplied subset's union capacity.
// The upper bound measures the entire injective image, ignoring edges.
export function verifyRadius(basePoints,images,vertices) {
  checkArray(basePoints,'invalid base points')
  checkArray(images,'invalid images')
  checkArray(vertices,'invalid vertex subset')
  ensure(images.length===basePoints.length,'assignment length mismatch')
  ensure(vertices.length>0 && vertices.length<=basePoints.length,'invalid vertex subset size')
  const subset=new Set()
  for (let i=0;i<vertices.length;i++) {
    const v=entry(vertices,i)
    ensure(Number.isSafeInteger(v) && v>=0 && v<basePoints.length,'invalid vertex index')
    ensure(!subset.has(v),'repeated vertex index')
    subset.add(v)
  }

  const occupied=new Set(),centers=new Map()
  let upper=0n
  for (let i=0;i<basePoints.length;i++) {
    const [x,y]=readPoint(basePoints,i),[u,v]=readPoint(images,i)
    const key=u+','+v
    ensure(!occupied.has(key),'repeated image at '+i)
    occupied.add(key)
    if (subset.has(i)) centers.set(x+','+y,[x,y])
    const dx=distance(x,u),dy=distance(y,v)
    if (dx>upper) upper=dx
    if (dy>upper) upper=dy
  }
  ensure(upper<=BigInt(Number.MAX_SAFE_INTEGER),'unsafe recovery radius')
  const lower=capacityRadius(centers,subset.size)
  ensure(lower<=upper,'inconsistent recovery radius')
  return {lower:Number(lower),upper:Number(upper)}
}
