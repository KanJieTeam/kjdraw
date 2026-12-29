// Verify the order of each stationary event against a sorted family of
// moving endpoints. No branch decisions or interval padding from the SDK.
// In each open half both true and published positions are strictly ordered.
// The two neighbours in published x certify the rank of an event in true x.
import {axis,chord,circle,covers,ensure,intersections,latitude,point} from './algebraic-audit-geometry.mjs'
import {fixedAbscissa} from './algebraic-audit-sector.mjs'

function stable(s,event) {
  const side=latitude(s,event)
  if(!side)return true
  const row=side>0?s.upper:s.lower
  let low=0,high=row.length
  while(low<high) {
    const m=Math.floor((low+high)/2)
    if(axis(row[m].p,event)<0)low=m+1
    else high=m
  }
  function same(t,sign) {
    if(!t)return true
    const {p,n,d,bits}=t
    if(axis(p,event)!==sign)return false
    // The independently certified chord disk bounds x as well. Use
    // integer sector order whenever the disk touches the fixed x.
    const D=1n<<BigInt(bits-3)
    const near=point(p.x*D-BigInt(sign)*s.radius*p.w,0n,p.w*D,p.u*D,0n,p.r)
    if(axis(near,event)===sign)return true
    return fixedAbscissa({n,d},s.cx,s.cy,s.radius,event)===sign
  }
  return same(row[low-1],-1)&&same(row[low],1)
}

export function verifyTerminalOrder(graph,decoded,lift) {
  const occupied=graph.angularContacts==='occupied'
  ensure(graph.angularContacts===undefined || (occupied && decoded.bounds.size),'invalid graph contact policy')
  const {points,bounds,tips}=decoded
  if(!tips.size)return
  const groups=new Map()
  function add(c) {
    if(!groups.has(c.key))groups.set(c.key,{...c,upper:[],lower:[],fixed:[],pieces:[],angular:false})
    return groups.get(c.key)
  }
  const at=xy=>point(lift(xy[0]),lift(xy[1]))
  for(const [i,input] of graph.sources.entries()) {
    if(!('center' in input)) {
      const a=at(input.start),b=at(input.end)
      if(a.x===b.x && a.y===b.y && !input.bulge)continue
      const s=add(chord(a,b,input.bulge))
      if(input.bulge)s.fixed.push(a,b)
      const back=input.bulge?input.bulge<0:axis(a,b)>0||(!axis(a,b)&&axis(a,b,true)>0)
      s.pieces.push(back?{lo:b,hi:a}:{lo:a,hi:b})
      continue
    }
    const r=lift(input.radius)
    const s=add(circle(lift(input.center[0]),lift(input.center[1]),1n,r*r))
    s.radius=r
    const bound=bounds.get(i)
    if(!bound){s.full=true;continue}
    s.angular=true
    const a=points[bound.start],b=points[bound.end]
    if(bound.startExact)s.fixed.push(a)
    if(bound.endExact)s.fixed.push(b)
    s.pieces.push(input.clockwise?{lo:b,hi:a}:{lo:a,hi:b})
  }
  const moving=new Set()
  for(const [i,t] of tips) {
    const s=groups.get(t.support)
    const row=latitude(s,points[i])>0?s.upper:s.lower
    row.push({...t,p:points[i]})
    moving.add(s)
  }
  for(const s of moving) {
    for(const row of [s.upper,s.lower]) {
      row.sort((a,b)=>axis(a.p,b.p))
      for(let i=1;i<row.length;i++) {
        const a=row[i-1],b=row[i]
        const delta=a.n*b.d-b.n*a.d
        ensure(axis(a.p,b.p)<0 && (row===s.upper?delta>0n:delta<0n),'unordered angular motion')
      }
    }
    for(const p of s.fixed)ensure(stable(s,p),'angular terminal crossed a shared cut')
  }
  const active=(s,p)=>s.full||s.pieces.some(e=>covers(s,e,p))
  const seen=new Set()
  for(const s of moving) {
    seen.add(s)
    for(const t of groups.values()) {
      if(seen.has(t))continue
      for(const p of intersections(s,t)) {
        const a=stable(s,p),b=!moving.has(t)||stable(t,p)
        // A crossing on an empty extension is safe in occupied mode
        // only when the opposing carrier stays empty throughout.
        const protect=!!t.angular&&!occupied
        ensure((a||(b&&!protect&&!active(t,p))) &&
               (b||(a&&occupied&&!active(s,p))),'angular terminal crossed a required contact')
      }
    }
  }
}
