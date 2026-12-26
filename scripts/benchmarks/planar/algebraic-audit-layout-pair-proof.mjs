// Verify one necessary tangent relation independently of the search.
// Rank arithmetic includes -MIN, zero and MIN in this order. Reconstruct
// outgoing radii on a local integer lattice, then compare by determinant
// and dot product. Never accept a sampled subset of the neighboring sites.
import {binary,chord,ensure,point} from './algebraic-audit-geometry.mjs'

const view=new DataView(new ArrayBuffer(8)),last=0x7fefffffffffffffn
function rank(x) {
  view.setFloat64(0,Math.abs(x))
  const n=view.getBigUint64(0)
  return x<0?-n:n
}

function neighbors(x,r) {
  const n=rank(x),d=BigInt(r)
  const values=[]
  for (let w=n-d;w<=n+d;w++) if (-last<=w && w<=last) {
    view.setBigUint64(0,w<0?-w:w)
    values.push((w<0?-1:1)*view.getFloat64(0))
  }
  return values
}

function positions([x,y],radius) {
  const rows=[]
  for (const u of neighbors(x,radius)) for (const v of neighbors(y,radius)) rows.push([u,v])
  return rows
}

function magnitudes(base,initial,i) {
  const k=base.bulges[i]
  if (!k) return [initial[i]]
  return neighbors(k,1).filter(b=>Math.sign(k)===Math.sign(b))
}

function ray(a,b,k) {
  if (!k) return [b.x-a.x,b.y-a.y]
  const s=chord(a,b,k)
  const x=s.cx-s.d*a.x,y=s.cy-s.d*a.y
  return k>0?[y,-x]:[-y,x]
}
const same=(p,q)=>p.x===q.x && p.y===q.y
const agrees=([x,y],[u,v],sense)=>x*v===y*u && (x*u+y*v)*sense>0n

// Inputs other than the witness are reconstructed from a verified
// network, its verified baseline and the original signed labels.
function verifyLink(graph,labels,pair) {
  ensure(Array.isArray(pair) && pair.length===2 && pair[0]<pair[1] &&
    pair.every(h=>Number.isSafeInteger(h) && h>=0 && h<2*graph.edges.length),'invalid layout pair')
  const [h,j]=pair
  const vertex=h=>graph.edges[Math.floor(h/2)][h%2?'to':'from']
  ensure((h>>1)!==(j>>1) && vertex(h)===vertex(j) &&
    Math.abs(labels[h])===Math.abs(labels[j]),'unrelated layout rays')
}

export function verifyBlockedPair(graph,base,initial,labels,pair,radius=1) {
  ensure(Number.isSafeInteger(radius) && radius>=1 && radius<=6,'invalid layout radius')
  verifyLink(graph,labels,pair)
  const [h,j]=pair
  const vertex=h=>graph.edges[Math.floor(h/2)][h%2?'to':'from']
  const sense=BigInt(Math.sign(labels[h])*Math.sign(labels[j]))
  const sites=[vertex(h),vertex(h^1),vertex(j^1)].map(v=>positions(base.points[v],radius))
  const exp=Math.min(...sites.flat(2).map(x=>binary(x)[1]))
  function lift(x) {
    const [m,e]=binary(x)
    return m<<BigInt(e-exp)
  }
  const [tips,left,right]=sites.map(row=>row.map(([x,y])=>point(lift(x),lift(y))))
  const shared=vertex(h^1)===vertex(j^1)
  function orientations(a,others,edge) {
    const ks=magnitudes(base,initial,edge>>1)
    const rows=[]
    for (const b of others) if (!same(a,b)) for (const k of ks)
      rows.push({b,t:ray(a,b,edge%2?-k:k)})
    return rows
  }
  for (const a of tips) {
    const A=orientations(a,left,h),B=orientations(a,right,j)
    for (const p of A) for (const q of B) if (shared===same(p.b,q.b))
      ensure(!agrees(p.t,q.t,sense),'feasible layout pair')
  }
  return true
}

// Certify the generator's circuit using radii of arcs on a horizontal
// unit chord. The dot and determinant between its two outward tangents
// give a rotation up to a positive scale. The same rotation applies at
// every position and chord length. Enumerate ALL tuples independently.
export function verifyBlockedCircuit(graph,base,initial,labels,path) {
  ensure(Array.isArray(path) && path.length>=2 && path.length<=8 &&
    path.every(h=>Number.isSafeInteger(h) && h>=0 && h<2*graph.edges.length) &&
    new Set(path.map(h=>h>>1)).size===path.length,'invalid layout circuit')
  const origin=point(0n,0n),east=point(1n,0n)
  const vertex=h=>graph.edges[h>>1][h%2?'to':'from']
  const rotations=path.map((h,i)=>{
    const next=path[(i+1)%path.length]
    ensure(vertex(h^1)===vertex(next) && Math.abs(labels[h^1])===Math.abs(labels[next]),
      'open or non-tangent layout circuit')
    const align=BigInt(Math.sign(labels[h^1])*Math.sign(labels[next]))
    return magnitudes(base,initial,h>>1).map(k=>{
      const b=h%2?-k:k
      const [x,y]=ray(origin,east,b),[u,v]=ray(east,origin,-b)
      return [align*(x*u+y*v),align*(x*v-y*u)]
    })
  })
  let checked=0
  function visit(i,a,b) {
    if (i===rotations.length) {
      ensure(b!==0n || a<0n,'layout circuit admits a closed ray')
      checked++
      return
    }
    for (const [c,s] of rotations[i]) visit(i+1,c*a-s*b,c*b+s*a)
  }
  visit(0,1n,0n)
  return checked
}

// Each finite rank interval is represented by integer endpoints in
// units of MIN_VALUE. The smallest exponent field in the interval gives
// a common divisor for all its coordinates, including across binades.
const abs=x=>x<0n?-x:x
const max=(a,b)=>a>b?a:b
const clipped=w=>w>last?last:w< -last?-last:w
function ticks(w) {
  const t=abs(w),e=t>>52n
  const m=e?(1n<<52n)+(t&((1n<<52n)-1n)):t
  return (w<0n?-m:m)<<(e?e-1n:0n)
}

function rankBoxes(graph,base,pair,r) {
  const at=h=>graph.edges[h>>1][h%2?'to':'from']
  const [h,j]=pair
  return [at(h),at(h^1),at(j^1)].map(v=>base.points[v].map(x=>{
    const center=rank(x),lo=clipped(center-r),hi=clipped(center+r)
    const e=max(0n,max(lo,-hi)>>52n)
    return {lo:ticks(lo),hi:ticks(hi),shift:e?e-1n:0n,zero:!center}
  }))
}

function commonBox(graph,base,pair,r) {
  const boxes=rankBoxes(graph,base,pair,r)
  const shift=boxes.flat().reduce((s,t)=>s<t.shift?s:t.shift,2098n)
  const [first,...others]=boxes
  return others.map(row=>row.map(({lo,hi},i)=>
    max(abs(lo-first[i].hi),abs(hi-first[i].lo))>>shift))
}

// Even discounting direction sense, the required reduced (dot,cross)
// pair must fit in the box. A nonzero chord pair cannot realize (0,0).
function* primitivePairs(base,initial,pair) {
  const [left,right]=pair.map(h=>magnitudes(base,initial,h>>1).map(k=>
    ray(point(0n,0n),point(1n,0n),h%2?-k:k)))
  for (const [a,b] of left) for (const [c,d] of right) {
    const dot=abs(a*c+b*d),cross=abs(a*d-b*c)
    let m=cross,n=dot
    while (n) [m,n]=[n,m%n]
    ensure(m>0n,'degenerate grid ray')
    yield [dot/m,cross/m]
  }
}

export function verifyBlockedGrid(graph,base,initial,labels,pair,radius) {
  ensure(Number.isSafeInteger(radius) && radius>0 && radius<=2**52,'invalid grid radius')
  verifyLink(graph,labels,pair)
  const [[x,y],[u,v]]=commonBox(graph,base,pair,BigInt(radius))
  for (const [dot,cross] of primitivePairs(base,initial,pair))
    ensure(dot>x*u+y*v || cross>x*v+y*u,'insufficient grid obstruction')
  return true
}

// Split the coordinates whose nearest value is zero from the coarser
// integer grid. Let D,C be the trimmed dot and determinant in grid units.
// For an exact tangent, nD-mC must differ from zero by less than one
// (m,n are signed primitive components). Hence nD=mC exactly. This
// remains valid only when neither trimmed chord can collapse.
export function verifyScaleBound(graph,base,initial,labels,pair,radius) {
  ensure(Number.isSafeInteger(radius) && radius>0 && radius<=2**52,'invalid scale radius')
  verifyLink(graph,labels,pair)
  const r=BigInt(radius),boxes=rankBoxes(graph,base,pair,r)
  const high=boxes.flat().filter(t=>!t.zero)
  ensure(high.length && high.length<6,'missing scale separation')
  const shift=high.reduce((d,c)=>d<c.shift?d:c.shift,2098n)
  const unit=1n<<shift
  const [origin,...ends]=boxes.map(row=>row.map(({lo,hi,zero})=>
    zero?[0n,0n]:[lo>>shift,hi>>shift]))
  const chords=ends.map(row=>row.map(([lo,hi],d)=>[lo-origin[d][1],hi-origin[d][0]]))
  for (const [i,row] of chords.entries()) {
    if ([...boxes[0],...boxes[i+1]].some(t=>t.zero))
      ensure(row.some(([l,h])=>l>0n || h<0n),'possible trimmed chord collapse')
  }
  function times([l,h],[a,b]) {
    const ts=[l*a,l*b,h*a,h*b]
    return [-ts.map(t=>-t).reduce(max),ts.reduce(max)]
  }
  function absent(step,[l,h],[a,b],subtract) {
    let lo=l+(subtract?-b:a),hi=h+(subtract?-a:b)
    if (!step) return lo>0n || hi<0n
    // At least one nonzero component of the integer pair is required,
    // so the common multiplier cannot vanish.
    if (lo<=0n && hi>=0n) return -lo<step && hi<step
    if (hi<0n) [lo,hi]=[-hi,-lo]
    return (lo+step-1n)/step>hi/step
  }
  const [[x,y],[u,v]]=chords
  const a=times(x,u),b=times(y,v),c=times(x,v),d=times(y,u)
  // In MIN_VALUE ticks each component of either chord changes by at
  // most 2r. Each bilinear expression contains four linear perturbations
  // and two products of perturbations. Strict inequality is essential.
  const sum=chords.flat().reduce((s,[l,h])=>s+max(abs(l),abs(h)),0n)
  const error=2n*r*unit*sum+8n*r*r
  for (const [m,n] of primitivePairs(base,initial,pair)) {
    ensure((m+n)*error<unit*unit,'unproved scale separation')
    ensure(absent(m,a,b,false) || absent(n,c,d,true),'insufficient scale bound')
  }
  return true
}
