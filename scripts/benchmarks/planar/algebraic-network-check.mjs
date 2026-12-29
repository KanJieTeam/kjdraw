// Exact offline oracle for an arrangement of open line and circular spans.
// No dependency on SDK events, fan ordering, graph tracing or face ownership.
import { algebraicMath as math } from './algebraic-graph-check.mjs'
import { orderPolynomial } from './algebraic-audit-sector.mjs'
const {requireThat:check,dyadic,integer,sign,sign1,compare,order,support,sameSupport,
  onSpan,validateVertex,index,scalar,cmp,roots,contacts,interior,circleRows,circleMatches}=math

const vertex=({x,y})=>({x,y,u:0n,v:0n,r:0n,w:1n})
const xy=(p,x,y)=>Array.isArray(p) && p.length===3 && p[0]===x && p[1]===y && p[2]===0
// Angles use the exact dyadic ratio of the supplied binary64 numbers.
// Express the phase in the requested direction, starting at the right seam.
function phase(angle,clockwise,degrees) {
  if (degrees!==undefined) {
    const product=degrees*Math.PI
    const value=Number.isFinite(product) ? product/180 : (degrees%360)*Math.PI/180
    check(Number.isFinite(degrees) && value===angle,'inconsistent DXF degrees')
  }
  const [a,i]=dyadic(degrees??angle), [b,j]=dyadic(degrees===undefined?2*Math.PI:360)
  const e=Math.min(i,j), d=b<<BigInt(j-e)
  const n=(clockwise?-a:a)<<BigInt(i-e)
  return {n:(n%d+d)%d,d}
}

const piCache=new Map()
const ceil=(a,b)=>(a+b-1n)/b
const flip=([l,h])=>[-h,-l]
const plus=([l,h],[x,y])=>[l+x,h+y]
const times=([l,h],[x,y],d)=>[l*x/d,ceil(h*y,d)]

// Machin's identity with outward division of the alternating terms.
// At the first omitted term below one fixed-point unit the entire
// remainder lies within one unit.
function arctanInverse(k,unit) {
  let p=k, sum=[0n,0n]
  for (let i=0n;;i++) {
    const d=(2n*i+1n)*p
    if (d>unit) return plus(sum,[-1n,1n])
    const term=[unit/d,ceil(unit,d)]
    sum=plus(sum,i%2n?flip(term):term)
    p*=k*k
  }
}
function trig({n,d},clockwise,unit) {
  if (!piCache.has(unit)) piCache.set(unit,plus(arctanInverse(5n,unit).map(x=>16n*x),
    flip(arctanInverse(239n,unit).map(x=>4n*x))))
  const pi=piCache.get(unit)
  const q=Number(4n*n/d), t=(4n*n)%d
  const x=[pi[0]*t/(2n*d),ceil(pi[1]*t,2n*d)]
  const xx=times(x,x,unit)
  function series(odd) {
    let term=odd?x:[unit,unit], total=term
    for (let i=1n;i<=2048n;i++) {
      const k=2n*i+BigInt(odd)
      term=times(term,xx,unit*k*(k-1n))
      if (term[1]<=1n) return plus(total,[-1n,1n])
      total=plus(total,i%2n?flip(term):term)
    }
    throw new Error('trigonometric isolation budget')
  }
  const c=series(false), s=series(true)
  const [u,v]=[[c,s],[flip(s),c],[flip(c),flip(s)],[s,flip(c)]][q]
  return [u,clockwise?flip(v):v]
}

function rationalRoot(p) {
  if ((!p.u && !p.v) || !p.r) return 0n
  let x=1n<<BigInt(Math.ceil(p.r.toString(2).length/2))
  for (;;) {
    const y=(x+p.r/x)/2n
    if (y>=x) {
      check(x*x===p.r,'expected rational angular proxy')
      return x
    }
    x=y
  }
}

// Recover the denominator from the reduced local cosine, independently
// of the stored homogeneous scale. In traversal coordinates clockwise
// angles increase in the opposite direction, so first undo that sign.
// For reduced t=m/q, cos=(q²-m²)/(q²+m²). The gcd is 1 for opposite
// parities and 2 for two odd integers. In the latter case the reduced
// numerator is even (odd squares are 1 modulo 8). Thus the sum of the
// reduced numerator and denominator is respectively 2q² or q².
function proxyBudget(p,root,{n,d},clockwise,cx,cy,r,bits) {
  const world=clockwise?(d-n)%d:n
  const quadrant=Number(4n*world/d)
  const x=p.x+p.u*root-cx*p.w,y=p.y+p.v*root-cy*p.w
  const [X,Y]=[[x,y],[y,-x],[-x,-y],[-y,x]][quadrant]
  const R=r*p.w
  check(X>0n && Y>0n && X*X+Y*Y===R*R,'angular proxy quadrant or support')
  let a=X,b=R
  while (b) [a,b]=[b,a%b]
  const numerator=X/a,denominator=R/a
  const limit=(1n<<BigInt(2*bits))*(1n+(numerator&1n))
  check(numerator+denominator<=limit,'angular proxy denominator')
}

// Bound the squared distance to the whole certified direction rectangle.
// A far corner outside the disk is inconclusive unless the nearest point
// also fails. Scale the actual rational proxy before subtracting endpoints.
function chordBox(x,y,X,Y,R,unit,bits) {
  function range(bounds,z) {
    const a=bounds[0]*R-z*unit, b=bounds[1]*R-z*unit
    const aa=a*a,bb=b*b
    return [a>0n ? aa : b<0n ? bb : 0n,aa>bb ? aa : bb]
  }
  const [lx,hx]=range(x,X),[ly,hy]=range(y,Y)
  const limit=(R*(unit>>BigInt(bits-3)))**2n
  return hx+hy<limit ? -1 : lx+ly>=limit ? 1 : 0
}

// In the true quadrant t=tan(theta/2), multiply squared distance minus
// the promised squared radius by the positive factor D^2 (1+t^2).
// This identity does not assume the proxy passed its on-circle check.
function exactChord({n,d},clockwise,X,Y,R,bits) {
  const f=4n*(clockwise ? (d-n)%d : n)
  const [x,y]=[[X,Y],[Y,-X],[-X,-Y],[-Y,X]][Number(f/d)]
  const scale=1n<<BigInt(2*bits),limit=64n*R*R
  const A=scale*((x+R)**2n+y*y)-limit
  const B=-4n*scale*R*y
  const C=scale*((x-R)**2n+y*y)-limit
  return orderPolynomial(A,B,C,f%d,d).valueSign
}

function endpointAngle(p,angle,clockwise,s,bits,exact,published) {
  const r=(s.b.x-s.a.x)/2n, cx=s.a.x+r, cy=s.a.y
  const {n,d}=angle
  const twelfth=(12n*n)%d===0n
  check(exact===((n*8n)%d===0n || twelfth),'incorrect endpoint exactness')
  if (twelfth && (n*4n)%d!==0n) {
    // At an odd multiple of 30 or 60 degrees exactly one coordinate
    // is rational. Check it and the signs separately on the true circle.
    const k=Number(12n*n/d)
    const dx=p.x-cx*p.w, dy=p.y-cy*p.w
    const xSign=k<3 || k>9 ? 1n : -1n
    const ySign=(k<6 ? 1n : -1n)*(clockwise ? -1n : 1n)
    const [a,b,sgn]=k%2 ? [dy,p.v,ySign] : [dx,p.u,xSign]
    check(sign1(2n*a-sgn*r*p.w,2n*b,p.r)===0 &&
      sign1(dx,p.u,p.r)===Number(xSign) && sign1(dy,p.v,p.r)===Number(ySign),
      'incorrect exact twelfth endpoint')
  } else if (exact) {
    const k=Number(8n*n/d), signs=[1n,1n,0n,-1n,-1n,-1n,0n,1n]
    const a=signs[k]*r, b=signs[(k+6)%8]*r*(clockwise?-1n:1n)
    const expected=k%2 ? {x:2n*cx,y:2n*cy,u:a,v:b,r:2n,w:2n} :
      vertex({x:cx+a,y:cy+b})
    check(compare(p,expected)===0,'incorrect exact octant endpoint')
  } else {
    const root=rationalRoot(p)
    const X=p.x+p.u*root-cx*p.w,Y=p.y+p.v*root-cy*p.w,R=r*p.w
    let unit=1n<<BigInt(bits+48)
    let [x,y]=trig(angle,clockwise,unit)
    let verdict=chordBox(x,y,X,Y,R,unit,bits)
    if (!verdict) {
      unit=1n<<BigInt(bits+128)
      ;[x,y]=trig(angle,clockwise,unit)
      verdict=chordBox(x,y,X,Y,R,unit,bits)
      if (!verdict) verdict=exactChord(angle,clockwise,X,Y,R,bits)
    }
    check(verdict<0,'angular proxy error')
    if (published) proxyBudget(p,root,angle,clockwise,cx,cy,r,bits)
    return {p,angle,unit,x,bits,cx,r}
  }
}

// Net directed degree of the original source is +1 at its start, -1 at
// its end and 0 at every internal contact, independent of edge numbering.
function trimArc(g,nodes,sources,ids,source,arc,bound,published) {
  check(bound?.source===source && [96,192,384,768,1536,3072,6144,12288,24576].includes(bound.bits),
    'invalid angle bound')
  const balance=new Map()
  function add(id,n) {
    index(id,nodes)
    balance.set(id,(balance.get(id)??0)+n)
  }
  for (const {uses,from,to} of g.edges) {
    check(Array.isArray(uses) && uses.length<=sources.length,'invalid edge uses')
    for (const use of uses) if (use.source===source) {
      const d=use.reverse?-1:1
      add(from,d)
      add(to,-d)
    }
  }
  const ends=[...balance].filter(([,n])=>n)
  check(ends.length===2 && ends.every(([,n])=>Math.abs(n)===1),'invalid arc endpoints')
  const start=nodes[ends.find(([,n])=>n===1)[0]]
  const end=nodes[ends.find(([,n])=>n===-1)[0]]
  const a=phase(arc.startAngle,arc.clockwise,arc.startAngleDegrees)
  const b=phase(arc.endAngle,arc.clockwise,arc.endAngleDegrees)
  const l=a.n*b.d, d=a.d*b.d, t=b.n*a.d
  check(l!==t,'zero angular sweep')
  const h=t>l?t:t+d
  const ordinary=sources[ids[0]]
  check(index(bound.start,nodes)===start && index(bound.end,nodes)===end,'incorrect endpoint ids')
  if ('startBits' in bound || 'endBits' in bound) {
    const valid=n=>[96,192,384,768,1536,3072,6144,12288,24576].includes(n)
    check(!bound.startExact && !bound.endExact && valid(bound.startBits) && valid(bound.endBits)
      && bound.startBits!==bound.endBits && Math.min(bound.startBits,bound.endBits)===bound.bits,
      'invalid endpoint precisions')
  }
  const A=endpointAngle(start,a,arc.clockwise,ordinary,bound.startBits??bound.bits,bound.startExact,published)
  const B=endpointAngle(end,b,arc.clockwise,ordinary,bound.endBits??bound.bits,bound.endExact,published)
  for (const i of ids) sources[i].ranges=[]
  // A long sweep can occupy two separated ranges of the same half.
  for (let k=2n*l/d;k*d<2n*h;k++) {
    const s=sources[ids[k%2n?0:1]]
    const lo=k*d<=2n*l ? start : vertex(s.a)
    const hi=(k+1n)*d>=2n*h ? end : vertex(s.b)
    check(onSpan(lo,s) && onSpan(hi,s) && order(lo,hi,s)<0,'invalid trimmed arc interval')
    if (lo===start && 2n*l!==k*d) check(compare(lo,vertex(s.a)),'arc start collapsed onto seam')
    if (hi===end && 2n*h!==(k+1n)*d) check(compare(hi,vertex(s.b)),'arc end collapsed onto seam')
    if (s.ranges.length) check(order(hi,s.ranges[0][0],s)<0,'overlapping angular intervals')
    s.ranges.push([lo,hi])
    if (A && lo===start) (s.proxies??=[]).push(A)
    if (B && hi===end) (s.proxies??=[]).push(B)
  }
}

const ranges=s=>s.ranges??[[vertex(s.a),vertex(s.b)]]
const inRange=(p,s,[a,b])=>order(a,p,s)<=0 && order(p,b,s)<=0
const contains=(p,s)=>onSpan(p,s) && (!s.ranges || s.ranges.some(r=>inRange(p,s,r)))

// A small coordinate displacement is insufficient if it crosses a cut.
// On one horizontal half the abscissa is strictly monotone. Compare
// exact contact x with an enclosure for true endpoint x, refining only
// in case of ties. For two angular endpoints on the same support we
// instead compare their exact folded phases (cosine decreases on [0,pi]).
function checkOrder(s,p,other,probe=false) {
  if (!s.proxies || !onSpan(p,s)) return true
  const folded=({n,d})=>2n*n>d ? d-n : n
  for (const q of s.proxies) {
    const measured=cmp(scalar(p.x,p.u,p.r,p.w),scalar(q.p.x,q.p.u,q.p.r,q.p.w))
    if (other) {
      const a=q.angle, b=other.angle
      check(measured===sign(folded(a)*b.d-folded(b)*a.d),'angular proxy order')
      continue
    }
    for (;;) {
      const [l,h]=q.x
      const above=z=>sign1((p.x-q.cx*p.w)*q.unit-z*p.w*q.r,p.u*q.unit,p.r)
      const actual=above(h)>0 ? 1 : above(l)<0 ? -1 : 0
      if (actual) {
        if (probe && measured!==actual) return false
        check(measured===actual,'angular proxy crossed contact')
        break
      }
      check(q.bits<24576,'angular contact isolation budget')
      q.bits*=2
      q.unit=1n<<BigInt(q.bits+48)
      q.x=trig(q.angle,false,q.unit)[0]
    }
  }
  return true
}
function checkShared(s,t) {
  if (!s.proxies) return
  for (const range of ranges(t)) for (const p of range)
    checkOrder(s,p,t.proxies?.find(q=>q.p===p))
}

function validateTrimmedVertex(p,sources) {
  let first
  for (const s of sources) {
    if (!contains(p,s)) continue
    if (ranges(s).some(([a,b])=>!compare(p,a) || !compare(p,b))) return
    if (first && !sameSupport(first,s)) return
    first??=s
  }
  throw new Error('unexpected vertex')
}

function read(raw,g,closed,published) {
  check(g.schema==='kjdraw.algebraic-network.v1','invalid network schema')
  check(Array.isArray(raw) && raw.length<=512 && Array.isArray(g.sources) &&
    g.sources.length===raw.length,'invalid network sources')
  check(Number.isInteger(g.exponent) && Math.abs(g.exponent)<=4096,'invalid exponent')
  const {points,edges,walks,faces}=g
  check(Array.isArray(points) && points.length<=16384 && Array.isArray(edges) && edges.length<=16384 &&
    Array.isArray(walks) && walks.length<=2*edges.length && Array.isArray(faces) &&
    faces.length>=1 && faces.length<=edges.length+1,'invalid network or budget exceeded')
  let base=g.exponent
  // Public use IDs refer to the original curve, not an expanded span.
  const rows=[], parents=[], arcs=[]
  for (const [i,row] of raw.entries()) {
    const start=rows.length
    const listed=g.sources[i]
    if (!Array.isArray(row)) {
      let disk=row, reported=listed
      if (row && ('startAngle' in row || 'endAngle' in row)) {
        const {startAngle,endAngle,startAngleDegrees,endAngleDegrees,...d}=row
        check(Number.isFinite(startAngle) && Number.isFinite(endAngle),'invalid arc angle')
        const {startAngle:u,endAngle:v,startAngleDegrees:du,endAngleDegrees:dv,...r}=listed
        check(du===startAngleDegrees && dv===endAngleDegrees,'degree source mismatch')
        check(u===startAngle && v===endAngle,'angle source mismatch')
        disk=d
        reported=r
        arcs.push(i)
      }
      const [a,b]=circleRows(disk)
      check(circleMatches(disk,reported),'source mismatch')
      base=Math.min(base,a.x[1],a.y[1])
      rows.push({...a,u:b.x,v:b.y},{...b,u:a.x,v:a.y})
      parents.push([start,start+1])
      continue
    }
    check(row.length===5,'expected line/arc tuple')
    const [x,y,k,u,v]=Array.from(row,dyadic)
    check(listed && Object.keys(listed).length===3 &&
      ['start','end','bulge'].every(k=>Object.hasOwn(listed,k)),'invalid segment fields')
    check(xy(listed.start,row[0],row[1]) && xy(listed.end,row[3],row[4]) &&
      listed.bulge===row[2],'source mismatch')
    check(row.every((n,j)=>Math.abs(n)<=(j===2?1e6:1e9)),'input out of range')
    base=Math.min(base,x[1],y[1],u[1],v[1])
    if (closed && row[0]===row[3] && row[1]===row[4]) {
      check(row[2]===0,'zero-length circular chord')
      parents.push([])
      continue
    }
    rows.push({x,y,k,u,v})
    parents.push([start])
  }
  check(rows.length<=512 && points.length*rows.length<=3_000_000,'incidence budget exceeded')
  const lift=([m,e])=>m<<BigInt(e-base)
  const sources=rows.map(({x,y,k,u,v})=>support(
    {x:lift(x),y:lift(y),k},{x:lift(u),y:lift(v),k:[0n,0]}))
  const coord=t=>integer(t)<<BigInt(g.exponent-base)
  const nodes=Array.from(points,({x,y,u,v,r,w})=>{
    const p={x:coord(x),y:coord(y),u:coord(u),v:coord(v),r:integer(r),w:integer(w)}
    check(p.r>=0n && p.w>0n,'invalid radical or denominator')
    return p
  })
  check((!arcs.length && g.angleBounds===undefined) ||
    (Array.isArray(g.angleBounds) && g.angleBounds.length===arcs.length),'missing angle bounds')
  for (const [j,i] of arcs.entries()) trimArc(g,nodes,sources,parents[i],i,raw[i],g.angleBounds[j],published)
  for (const p of nodes) {
    if (arcs.length) validateTrimmedVertex(p,sources)
    else validateVertex(p,sources)
  }
  return {sources,nodes,parents}
}

// Every isolated contact must exist as a graph vertex. Coincident supports
// are split at all incident endpoints by the global incidence pass below.
function checkContacts(nodes,sources,occupied) {
  const sorted=nodes.slice().sort(compare)
  for (let i=1;i<sorted.length;i++) check(compare(sorted[i-1],sorted[i]),'duplicate vertex')
  function present(p) {
    let l=0,h=sorted.length
    while(l<h) {
      const i=(l+h)>>1, d=compare(p,sorted[i])
      if (!d) return true
      if (d<0) h=i
      else l=i+1
    }
    return false
  }
  for (const [i,s] of sources.entries()) {
    for (const [a,b] of ranges(s)) check(present(a) && present(b),'missing endpoint')
    for (let j=0;j<i;j++) {
      const t=sources[j]
      if (sameSupport(s,t)) {
        checkShared(s,t)
        checkShared(t,s)
        continue
      }
      for (const p of contacts(s,t)) {
        if (!onSpan(p,s) || !onSpan(p,t)) continue
        if (occupied && s.ranges && t.ranges) {
          // An unstable cut is harmless only if the opposite trim
          // stays absent. Check this independently for every pair.
          const a=checkOrder(s,p,undefined,true),b=checkOrder(t,p,undefined,true)
          check(a && b || a && !contains(p,s) || b && !contains(p,t),'occupied angular cut crossed')
        } else {
          checkOrder(s,p)
          checkOrder(t,p)
        }
        if (contains(p,s) && contains(p,t)) check(present(p),'missing contact')
      }
    }
  }
}

// Partition each original curve by all incident points. A graph edge
// must be one whole consecutive interval on each of its listed parents.
function split(nodes,sources,edges,parents) {
  const partitions=sources.map(s=>{
    const cuts=[]
    for (const [i,p] of nodes.entries()) if (contains(p,s)) cuts.push(i)
    cuts.sort((a,b)=>order(nodes[a],nodes[b],s))
    const at=new Map(cuts.map((id,i)=>[id,i]))
    const slots=Array(Math.max(0,cuts.length-1)).fill(null)
    if (s.ranges) for (let i=0;i<slots.length;i++) {
      if (!s.ranges.some(r=>inRange(nodes[cuts[i]],s,r) && inRange(nodes[cuts[i+1]],s,r)))
        slots[i]='excluded'
    }
    return {cuts,at,slots}
  })
  const seen=new Map(), spans=[]
  let count=0
  for (const [i,{from,to,uses}] of edges.entries()) {
    index(from,nodes)
    index(to,nodes)
    check(from!==to && Array.isArray(uses) && uses.length>=1 && uses.length<=sources.length,
      'invalid network edge')
    count+=uses.length
    check(count<=100000,'use budget exceeded')
    let first
    for (const use of uses) {
      const {reverse}=use
      const ids=index(use.source,parents)
      check(ids.length>0,'zero-length edge use')
      check(Object.hasOwn(use,'half')===(ids.length===2),'invalid half field')
      const source=ids.length===2 ? index(use.half,ids) : ids[0]
      const s=sources[source]
      check(typeof reverse==='boolean','invalid use direction')
      const {at,slots}=partitions[source]
      const l=at.get(reverse?to:from), h=at.get(reverse?from:to)
      check(l!==undefined && h===l+1,'not a directed atomic interval')
      check(!slots[l],'repeated source interval')
      slots[l]={edge:i,reverse}
      const side=sign(s.Q)*(reverse?-1:1)
      if (!first) first={s,side,source,reverse}
      else check(first.side===side && sameSupport(s,first.s),'unrelated uses')
    }
    const key=Math.min(from,to)+','+Math.max(from,to)
    const list=seen.get(key)??[], side=(from<to?1:-1)*first.side
    check(!list.some(t=>t.side===side && sameSupport(t.s,first.s)),'unmerged coincident edges')
    list.push({s:first.s,side})
    seen.set(key,list)
    spans.push(first)
  }
  for (const {slots} of partitions) check(slots.every(Boolean),'incomplete source partition')
  return {partitions,spans}
}

// The outgoing tangent is the rotated implicit gradient. For equal
// tangent directions, points on a small centered circle occur in order
// of increasing signed curvature. Compare curvatures by squared radii.
function direction({s:{Q,X,Y,C},reverse},p,half) {
  const d=(reverse!==Boolean(half&1))?-1n:1n
  const x=-d*(2n*Q*p.y+Y*p.w), u=-d*2n*Q*p.v
  const y=d*(2n*Q*p.x+X*p.w), v=d*2n*Q*p.u
  const sy=sign1(y,v,p.r), sx=sign1(x,u,p.r)
  check(sx||sy,'zero tangent')
  return {half,x,y,u,v,r:p.r,lower:Number(sy<0 || (!sy && sx<0)),k:d*Q,D:X*X+Y*Y-4n*Q*C}
}
function angle(a,b) {
  if (a.lower!==b.lower) return a.lower-b.lower
  const cross=sign1(a.x*b.y-a.y*b.x+a.r*(a.u*b.v-a.v*b.u),
    a.x*b.v+a.u*b.y-a.y*b.u-a.v*b.x,a.r)
  return -cross || sign(a.k)-sign(b.k) ||
    sign(a.k)*sign(a.k*a.k*b.D-b.k*b.k*a.D)
}

function topology(g,nodes,spans) {
  const {edges,walks,faces}=g
  const sets=nodes.map((_,i)=>i)
  function find(i) {
    while(sets[i]!==i) { sets[i]=sets[sets[i]]; i=sets[i] }
    return i
  }
  const outgoing=nodes.map(()=>[])
  for (const [i,{from,to}] of edges.entries()) {
    sets[find(from)]=find(to)
    outgoing[from].push(direction(spans[i],nodes[from],2*i))
    outgoing[to].push(direction(spans[i],nodes[to],2*i+1))
  }
  const components=sets.map((_,i)=>find(i))
  const n=new Set(components).size
  check(faces.length===1+n+edges.length-nodes.length,'Euler characteristic')
  check(walks.length===faces.length-1+n,'invalid walk count')
  const next=Array(2*edges.length)
  for (const rays of outgoing) {
    check(rays.length,'isolated vertex')
    rays.sort(angle)
    for (let i=0;i<rays.length;i++) {
      if (i) check(angle(rays[i-1],rays[i]),'indistinguishable outgoing rays')
      next[rays[i].half^1]=rays[(i+rays.length-1)%rays.length].half
    }
  }
  const which=next.map(()=>-1)
  for (const [id,walk] of walks.entries()) {
    check(Array.isArray(walk) && walk.length && walk.length<=next.length,'invalid walk')
    for (const [i,h] of walk.entries()) {
      check(index(h,which)===-1,'reused half-edge')
      which[h]=id
      check(next[h]===walk[(i+1)%walk.length],'invalid left turn')
    }
  }
  check(which.every(i=>i>=0),'unwalked half-edge')
  const owner=walks.map(()=>-1), holes=new Set()
  function claim(w,id) {
    check(index(w,owner)===-1,'walk assigned twice')
    owner[w]=id
  }
  for (const [id,{shell,holes:list}] of faces.entries()) {
    if (id) claim(shell,id)
    else check(shell===null,'unbounded face shell')
    check(Array.isArray(list) && list.length<=n,'invalid face holes')
    for (const w of list) { claim(w,id); holes.add(w) }
  }
  check(owner.every(i=>i>=0),'unassigned walk')
  return {which,owner,holes,n,components,exterior:new Map(),observed:new Set()}
}

// A generic section starts and ends in the unbounded face. All
// intersections are vertices, hence endpoints plus circular extrema
// suffice for a complete decomposition into open slabs. Within a slab
// the order cannot change. The first hit of each connected component
// also identifies that component's single exterior walk.
function sweep(g,nodes,sources,{partitions,spans},top) {
  const {which,owner,components,exterior,observed}=top
  const xs=nodes.map(p=>scalar(p.x,p.u,p.r,p.w))
  for (const {Q,X,Y,C} of sources)
    if (Q) xs.push(...roots(4n*Q*Q,4n*Q*X,4n*Q*C-Y*Y))
  xs.sort(cmp)
  let slabs=0,budget=4_000_000
  for (let i=1;i<xs.length;i++) {
    if (!cmp(xs[i-1],xs[i])) continue
    check((budget-=sources.length)>=0,'section work budget exceeded')
    const {a:x,w}=interior(xs[i-1],xs[i])
    const events=[]
    for (const [j,s] of sources.entries()) {
      const {Q,X,Y,C}=s
      if (!Q && sign(x-s.a.x*w)===sign(x-s.b.x*w)) continue
      for (const y of roots(Q*w*w,Y*w*w,Q*x*x+X*x*w+C*w*w)) {
        const p={x:x*y.w,y:y.a*w,u:0n,v:y.b*w,r:y.r,w:w*y.w}
        if (!contains(p,s)) continue
        const {cuts,slots}=partitions[j]
        let low=0,high=cuts.length-1
        while(high-low>1) {
          const k=(low+high)>>1,d=order(nodes[cuts[k]],p,s)
          check(d,'section met a vertex')
          if (d<0) low=k
          else high=k
        }
        const {edge,reverse}=slots[low]
        if (spans[edge].source!==j) continue
        const dx=Q ? -sign1(2n*Q*p.y+Y*p.w,2n*Q*p.v,p.r) : sign(s.dx)
        check(dx,'section met a tangent')
        const below=2*edge+Number((dx>0)!==reverse)
        events.push({y,below,component:components[g.edges[edge].from]})
        observed.add(edge)
      }
    }
    events.sort((a,b)=>cmp(a.y,b.y))
    let face=0
    const seen=new Set()
    for (const [k,{y,below,component}] of events.entries()) {
      if (k) check(cmp(events[k-1].y,y)!==0,'unresolved coincident crossing')
      const lower=which[below]
      if (!seen.has(component)) {
        check(!exterior.has(component) || exterior.get(component)===lower,'inconsistent exterior')
        exterior.set(component,lower)
        seen.add(component)
      }
      check(owner[lower]===face,'incorrect face ownership')
      face=owner[which[below^1]]
    }
    check(face===0,'unclosed section')
    slabs++
  }
  return slabs
}

// The geometric checker intentionally admits rational proxy points of any
// denominator for tolerance and contact experiments. For public SDK outputs
// also require the original angle's quadrant and reduced half-angle budget.
export function checkNetwork(raw,graph,options={}) {
  return verifyNetwork(raw,graph,options,false)
}

export function checkPublishedNetwork(raw,graph,options={}) {
  return verifyNetwork(raw,graph,options,true)
}

function verifyNetwork(raw,graph,{closed=false,angularContacts='support'},published) {
  const {sources,nodes,parents}=read(raw,graph,closed,published)
  check(angularContacts==='support' || angularContacts==='occupied','invalid angularContacts')
  check(graph.angularContacts===(angularContacts==='occupied' && graph.angleBounds ? 'occupied' : undefined),
    'angular contact policy mismatch')
  checkContacts(nodes,sources,angularContacts==='occupied')
  const atoms=split(nodes,sources,graph.edges,parents)
  const top=topology(graph,nodes,atoms.spans)
  const x=sweep(graph,nodes,sources,atoms,top)
  const rotate=p=>({...p,x:p.y,y:-p.x,u:p.v,v:-p.u})
  const rotated=sources.map(s=>({...support(rotate(s.a),rotate(s.b)),
    ranges:s.ranges?.map(pair=>pair.map(rotate))}))
  const y=sweep(graph,nodes.map(rotate),rotated,atoms,top)
  check(top.observed.size===graph.edges.length,'unobserved edge')
  check(top.exterior.size===top.n && top.holes.size===top.n &&
    [...top.exterior.values()].every(w=>top.holes.has(w)),'incorrect shell or hole')
  return {x,y,components:top.n}
}
