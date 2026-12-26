// Enumerate local states of each atom. A necessary condition is that
// rays in every original class have one oriented direction after the
// original sign is applied. Coordinates are shared, also at the far end.
import {binary} from './algebraic-audit-geometry.mjs'
import {neighbor,choices} from './algebraic-audit-recovery-contact.mjs'

function axis(x,r) {
  const values=[x]
  for (const d of [-1,1]) {
    let v=x
    for (let j=0;j<r;j++) {
      v=neighbor(v,d)
      if (!Number.isFinite(v)) break
      values.push(v)
    }
  }
  return values
}

function unit(x) {
  const [m,e]=binary(x)
  return m<<BigInt(e+1074)
}

function direction(x,y) {
  let a=x,b=y
  while (b) [a,b]=[b,a%b]
  const g=a>0n?a:-a
  return x/g+','+y/g
}

function multiplier(k) {
  const [n,e]=binary(k)
  const a=n<<BigInt(Math.max(0,e)),b=1n<<BigInt(Math.max(0,-e))
  return [b*b-a*a,2n*a*b]
}

export function localDomains(graph,base,initial,labels,radius=1) {
  const locations=new Map(),points=[]
  function site(x,y) {
    const key=x+','+y
    if (!locations.has(key)) {
      locations.set(key,points.length)
      points.push({p:[x,y],x:unit(x),y:unit(y)})
    }
    return locations.get(key)
  }
  const sites=base.points.map(([x,y])=>axis(x,radius).flatMap(u=>axis(y,radius).map(v=>site(u,v))))
  const cache=[]
  function states(i) {
    if (cache[i]) return cache[i]
    const {from,to}=graph.edges[i],domain=[]
    const ks=base.bulges[i]?choices(base.bulges[i]):[initial[i]]
    const a=BigInt(Math.sign(labels[2*i])),b=BigInt(Math.sign(labels[2*i+1]))
    for (const k of ks) {
      const [z,t]=multiplier(k)
      for (const u of sites[from]) for (const v of sites[to]) if (u!==v) {
        const x=points[v].x-points[u].x,y=points[v].y-points[u].y
        const left=direction(a*(x*z+y*t),a*(y*z-x*t))
        const right=direction(b*(y*t-x*z),b*(-x*t-y*z))
        domain.push({ends:[u,v],rays:[left,right],k})
      }
    }
    return cache[i]=domain
  }
  const at=h=>h%2?graph.edges[h>>1].to:graph.edges[h>>1].from
  const groups=new Map()
  for (const [h,label] of labels.entries()) {
    const id=Math.abs(label)
    if (!groups.has(id)) groups.set(id,[])
    groups.get(id).push(h)
  }
  function* constraints() {
    for (const members of groups.values()) for (const [i,h] of members.entries())
      for (let j=i+1;j<members.length;j++) yield [h,members[j]]
  }
  return {sites,points,states,at,constraints}
}

export function blockedPair(domains) {
  const {at,states,constraints}=domains
  function possible(h,j) {
    const same=at(h^1)===at(j^1),a=h%2,b=j%2
    const index=new Map()
    for (const z of states(h>>1)) {
      const key=z.ends[a]+'/'+z.rays[a]
      if (!index.has(key)) index.set(key,new Set())
      index.get(key).add(z.ends[1-a])
    }
    for (const z of states(j>>1)) {
      const options=index.get(z.ends[b]+'/'+z.rays[b])
      if (!options) continue
      const present=options.has(z.ends[1-b])
      if (same?present:!present || options.size>1) return true
    }
    return false
  }
  for (const [h,j] of constraints()) if (!possible(h,j)) return [h,j]
  return null
}
