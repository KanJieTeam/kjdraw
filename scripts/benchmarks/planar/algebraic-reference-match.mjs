// Compare a separately constructed reference with a public network. Bind
// darts by source traversal, never by point rank or edge insertion order.
import {axis,binary,chord,circle,ensure,latitude,lex,onCircle,point} from './algebraic-audit-geometry.mjs'
import {certifyAngle,checkAngleGrid} from './algebraic-audit-angle.mjs'
import {verifyTerminalOrder} from './algebraic-reference-motion.mjs'

const valid=(id,n)=>Number.isSafeInteger(id)&&id>=0&&id<n
const table=n=>new Int32Array(n).fill(-1)
const arc=s=>Object.hasOwn(s,'startAngle')
function bijection(n,what) {
  const map=table(n),back=table(n)
  function bind(a,b) {
    ensure(valid(a,n)&&valid(b,n),'invalid '+what)
    if(map[a]===-1&&back[b]===-1){ map[a]=b;back[b]=a }
    else ensure(map[a]===b&&back[b]===a,'inconsistent '+what+' correspondence')
  }
  return {map,bind,complete:()=>ensure(!map.includes(-1),'unmatched '+what)}
}

function integer(x) {
  ensure(typeof x==='string'&&/^-?\d+$/.test(x),'invalid coordinate integer')
  return BigInt(x)
}
function read(g,base,lift) {
  const shift=BigInt(g.exponent-base)
  const coord=x=>integer(x)<<shift
  const points=Array.from(g.points,p=>{
    const q=point(coord(p.x),coord(p.y),integer(p.w),coord(p.u),coord(p.v),integer(p.r))
    ensure(q.w>0n&&q.r>=0n,'invalid algebraic point')
    return q
  })
  const bounds=new Map(),tips=new Map(),phases=new Map(),sides=new Map()
  ensure(g.angleBounds===undefined||Array.isArray(g.angleBounds),'invalid bounds')
  for(const b of g.angleBounds??[]) {
    const i=b.source,s=g.sources[i]
    ensure(valid(i,g.sources.length)&&arc(s)&&!bounds.has(i),'unexpected or repeated angle bound')
    bounds.set(i,b)
    ensure(b.start!==b.end,'collapsed ARC')
    const x=lift(s.center[0]),y=lift(s.center[1]),r=lift(s.radius),support=circle(x,y,1n,r*r)
    if('startBits' in b||'endBits' in b)
      ensure(!b.startExact&&!b.endExact&&b.startBits!==b.endBits&&
        Math.min(b.startBits,b.endBits)===b.bits,'inconsistent endpoint precisions')
    for(const name of ['start','end']) {
      const v=b[name],exact=b[name+'Exact']
      ensure(valid(v,points.length)&&onCircle(support,points[v]),'invalid ARC endpoint')
      const proof=certifyAngle(s[name+'Angle'],x,y,r,points[v],b[name+'Bits']??b.bits,
        exact,s[name+'AngleDegrees'],'sdk')
      const phase=support.key+'@'+proof.evidence.turn.join('/')
      ensure(!phases.has(phase)||phases.get(phase)===v,'split common ARC phase')
      phases.set(phase,v)
      if(!exact) {
        checkAngleGrid(points[v],x,y,r,proof.evidence)
        ensure(!tips.has(v)||tips.get(v).phase===phase,'merged different ARC phases')
        if(!tips.has(v)) {
          const [n,d]=proof.evidence.turn.map(BigInt)
          const side=2n*n<d?1:-1
          ensure(latitude(support,points[v])===side,'wrong angular side')
          const key=support.key+'/'+side
          if(!sides.has(key))sides.set(key,[])
          sides.get(key).push({n,d,side,p:points[v]})
          tips.set(v,{phase,support:support.key,fixed:false,n,d,bits:proof.evidence.bits})
        } else tips.get(v).bits=Math.max(tips.get(v).bits,proof.evidence.bits)
      }
    }
  }
  // Two disconnected trims may fit in one error disk. Their graph walks
  // alone cannot rule out exchanging both endpoints of the two trims.
  for(const row of sides.values()) {
    row.sort((a,b)=>a.n*b.d<b.n*a.d?-1:a.n*b.d>b.n*a.d?1:0)
    for(let i=1;i<row.length;i++)
      ensure(axis(row[i-1].p,row[i].p)===row[i].side,'reordered ARC phases')
  }
  const origin=table(2*g.edges.length),lists=Array.from(g.sources,()=>[])
  for(const [i,e] of g.edges.entries()) {
    ensure(valid(e.from,points.length)&&valid(e.to,points.length)&&e.from!==e.to&&
      Array.isArray(e.uses)&&e.uses.length,'invalid edge')
    origin[2*i]=e.from
    origin[2*i+1]=e.to
    for(const u of e.uses) {
      ensure(valid(u.source,lists.length)&&typeof u.reverse==='boolean','invalid directed use')
      ensure('center' in g.sources[u.source]?u.half===0||u.half===1:!Object.hasOwn(u,'half'),
        'invalid use half')
      lists[u.source].push({d:2*i+Number(u.reverse),half:u.half})
    }
  }
  return {points,bounds,tips,origin,lists}
}

// Every nonempty open source is one directed simple path. A full circle
// starts where the incoming half 1 meets the outgoing half 0 at its left seam.
function trace(s,i,g,lift) {
  const {points,origin,tips}=g,uses=g.lists[i],b=g.bounds.get(i)
  const disk='center' in s,closed=disk&&!arc(s)
  ensure(!!b===arc(s),'missing ARC bound')
  const xy=p=>point(lift(p[0]),lift(p[1]))
  const a=disk?xy(s.center):xy(s.start),z=disk?null:xy(s.end)
  if(!disk&&!lex(a,z)) {
    ensure(!s.bulge&&!uses.length,'invalid empty source')
    return []
  }
  const r=disk?lift(s.radius):0n
  const support=disk?circle(a.x,a.y,1n,r*r):s.bulge&&tips.size?chord(a,z,s.bulge):null
  const out=new Map(),incoming=new Map()
  for(const u of uses) {
    const p=origin[u.d],q=origin[u.d^1]
    ensure(!out.has(p)&&!incoming.has(q),'branch or repeated use on one source')
    out.set(p,u)
    incoming.set(q,u)
    for(const v of [p,q]) {
      const tip=tips.get(v)
      if(tip&&tip.support!==support?.key)tip.fixed=true
    }
    if(disk) {
      const dir=s.clockwise?-1:1
      for(const v of [p,q]) {
        const side=latitude(support,points[v])
        ensure(!side||Number(side===dir)===u.half,'wrong circle half')
      }
      ensure(axis(points[p],points[q])===2*u.half-1,'wrong circular direction')
    }
  }
  let first
  for(const [v,u] of out) {
    if(closed?u.half===0&&incoming.get(v)?.half===1:!incoming.has(v)) {
      ensure(first===undefined,'multiple source starts')
      first=v
    }
  }
  ensure(first!==undefined,'missing source start or circle seam')
  const path=[]
  let v=first
  while(out.has(v)) {
    const u=out.get(v)
    path.push(u)
    out.delete(v)
    const next=origin[u.d^1]
    if(disk&&incoming.has(v)&&incoming.get(v).half!==u.half)
      ensure(!lex(points[v],point(a.x+(u.half?r:-r),a.y)),'incorrect circle seam')
    v=next
  }
  ensure(!out.size&&(v===first)===closed,'disconnected source path')
  if(b)ensure(first===b.start&&v===b.end,'wrong directed ARC endpoints')
  else if(!closed)ensure(!lex(points[first],a)&&!lex(points[v],z),'wrong chord endpoints')
  return path
}

// A dart occurs exactly once, so comparing successor permutations checks
// every directed cycle up to rotation without searching for a starting dart.
function embedding(g,origin) {
  const next=table(origin.length),walk=table(origin.length)
  for(const [i,w] of g.walks.entries()) {
    ensure(Array.isArray(w)&&w.length>=2,'empty or short walk')
    for(let j=0;j<w.length;j++) {
      const d=w[j],f=w[(j+1)%w.length]
      ensure(valid(d,next.length)&&valid(f,next.length)&&walk[d]===-1&&
        origin[d^1]===origin[f],'invalid dart or disconnected walk')
      next[d]=f
      walk[d]=i
    }
  }
  ensure(!walk.includes(-1),'unvisited dart')
  const owner=table(g.walks.length),shell=new Uint8Array(owner.length)
  let outside=-1,holes=0
  function claim(w,i) {
    ensure(valid(w,owner.length)&&owner[w]===-1,'invalid or repeated face boundary')
    owner[w]=i
  }
  for(const [i,f] of g.faces.entries()) {
    if(f.shell===null) {
      ensure(outside===-1,'multiple exterior faces')
      outside=i
    } else {
      claim(f.shell,i)
      shell[f.shell]=1
    }
    ensure(Array.isArray(f.holes),'invalid holes')
    for(const w of f.holes){claim(w,i);holes++}
  }
  ensure(outside>=0&&!owner.includes(-1),'missing exterior or face ownership')
  return {next,walk,owner,shell,outside,holes}
}

export function matchNetworks(reference,actual) {
  const a=reference,b=actual
  for(const g of [a,b])ensure(g?.schema==='kjdraw.algebraic-network.v1'&&
    Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096,'network schema or exponent')
  for(const field of ['sources','points','edges','walks','faces'])
    ensure(Array.isArray(a[field])&&Array.isArray(b[field])&&a[field].length===b[field].length,
      field+' count mismatch')
  let base=Math.min(0,a.exponent,b.exponent)
  for(const [i,s] of a.sources.entries()) {
    const t=b.sources[i]
    ensure(Object.keys(s).length===Object.keys(t).length&&Object.keys(s).every(k=>{
      const v=s[k],w=t[k]
      return Object.hasOwn(t,k)&&(Array.isArray(v)?Array.isArray(w)&&v.length===w.length&&
        v.every((n,j)=>n===w[j]):v===w)
    }),'source mismatch at '+i)
    const coords='center' in s?[...s.center,s.radius]:[...s.start,...s.end]
    for(const x of coords)if(!Number.isInteger(x))base=Math.min(base,binary(x)[1])
  }
  const lift=x=>{
    const [m,e]=Number.isInteger(x)?[BigInt(x),0]:binary(x)
    return m<<BigInt(e-base)
  }
  const left=read(a,base,lift),right=read(b,base,lift)
  const vertices=bijection(a.points.length,'point'),darts=bijection(2*a.edges.length,'dart')
  let uses=0,mobile=0,moved=0
  for(const [i,s] of a.sources.entries()) {
    const p=trace(s,i,left,lift),q=trace(s,i,right,lift)
    ensure(p.length===q.length,'source subdivision count mismatch at '+i)
    uses+=p.length
    for(let j=0;j<p.length;j++) {
      ensure(p[j].half===q[j].half,'source half mismatch')
      const d=p[j].d,f=q[j].d
      darts.bind(d,f)
      darts.bind(d^1,f^1)
      vertices.bind(left.origin[d],right.origin[f])
      vertices.bind(left.origin[d^1],right.origin[f^1])
    }
  }
  vertices.complete()
  darts.complete()
  for(const [i,j] of vertices.map.entries()) {
    const x=left.tips.get(i),y=right.tips.get(j)
    ensure(x?.phase===y?.phase,'angular phase mismatch')
    const canMove=x&&!x.fixed&&!y.fixed
    if(canMove)mobile++
    if(lex(left.points[i],right.points[j])) {
      ensure(canMove,'fixed vertex mismatch at '+i)
      moved++
    }
  }
  verifyTerminalOrder(a,left,lift)
  verifyTerminalOrder(b,right,lift)
  const u=embedding(a,left.origin),v=embedding(b,right.origin)
  const walks=bijection(a.walks.length,'walk'),faces=bijection(a.faces.length,'face')
  for(const [d,f] of darts.map.entries()) {
    ensure(darts.map[u.next[d]]===v.next[f],'directed walk successor mismatch')
    walks.bind(u.walk[d],v.walk[f])
  }
  walks.complete()
  faces.bind(u.outside,v.outside)
  for(const [i,j] of walks.map.entries()) {
    ensure(u.shell[i]===v.shell[j],'shell or hole mismatch')
    faces.bind(u.owner[i],v.owner[j])
  }
  faces.complete()
  return {sources:a.sources.length,points:a.points.length,edges:a.edges.length,uses,
    darts:darts.map.length,walks:a.walks.length,faces:a.faces.length,holes:u.holes,
    fixed:a.points.length-mobile,mobile,moved}
}
