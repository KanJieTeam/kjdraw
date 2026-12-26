// Exact binary64 circle pencil with two shared interior crossings.
// This generator and its analytic oracle do not depend on the SDK.
import assert from 'node:assert/strict'

const primes=[3,5,7,11,13,17,19]
const P=primes.reduce((x,y)=>x*y,1)
const scale=2**15
const height=2*P
// All products fit in 45 bits. The 3^7 divisors of P^2 give 2187
// distinct radii/center pairs, all with a common radical axis x=0.
const divisors=primes.reduce((rows,p)=>rows.flatMap(d=>[d,d*p,d*p*p]),[1]).sort((a,b)=>a-b)
export function coaxialCircles(n,mode='alternating') {
  assert.ok(Number.isSafeInteger(n)&&n>=2&&n<=2048)
  assert.ok(['ccw','alternating','reversed'].includes(mode))
  const rows=Array.from({length:n},(_,i)=>{
    const d=divisors[Math.floor(i*(divisors.length-1)/(n-1))],e=P*P/d
    return {center:[(d-e)/scale,0,0],radius:(d+e)/scale,clockwise:mode!=='ccw'&&!!(i%2)}
  })
  return mode==='reversed'?rows.reverse():rows
}

export function* coaxialNetworkCases(sizes=[3,17,128,353,354,1024,2048]) {
  for(const n of sizes) yield {id:'coaxial/'+n,raw:coaxialCircles(n)}
}

// An odd exponent of 7 makes N nonsquare. For each divisor d,
// x=(d-N/d)/2 and r=(d+N/d)/2 give r²-x²=N exactly. The two
// common roots now have many different radical representations.
const factors=[[2,10],[3,6],[5,4],[7,3],[11,2]]
const N=factors.reduce((n,[p,k])=>n*p**k,1)
export function irrationalCircles(n=355) {
  const ds=factors.reduce((prev,[p,k])=>prev.flatMap(d=>
    Array.from({length:k+1},(_,j)=>d*p**j)),[1])
    .filter(d=>d>Math.sqrt(N) && d+N/d<=2e9).sort((a,b)=>a-b)
  assert.ok(Number.isSafeInteger(n)&&n>=2&&n<=Math.min(ds.length,2048))
  return ds.slice(0,n).map((d,i)=>({
    center:[(d-N/d)/2,0,0],radius:(d+N/d)/2,clockwise:!!(i%2),
  }))
}

const valid=(i,n)=>Number.isSafeInteger(i)&&i>=0&&i<n
function integer(t) {
  assert.ok(typeof t==='string'&&t.length<=8192&&/^-?\d+$/.test(t),'invalid coefficient')
  return BigInt(t)
}
function point(p,exponent,irrational) {
  const r=integer(p.r), w=integer(p.w)
  assert.ok(r>=0n && w>0n,'invalid denominator or radical')
  const u=integer(p.u), v=integer(p.v)
  if (irrational && v && r) {
    assert.ok(!u && !integer(p.x) && !integer(p.y),'nonzero rational part')
    const lhs=v*v*r << BigInt(Math.max(0,2*exponent))
    const rhs=BigInt(N)*w*w << BigInt(Math.max(0,-2*exponent))
    assert.equal(lhs,rhs,'not the common irrational crossing')
    return v>0n?'top':'bottom'
  }
  let t=0n
  if (r && (u||v)) {
    t=1n<<BigInt(Math.ceil(r.toString(2).length/2))
    for (;;) {
      const s=(t+r/t)>>1n
      if(s>=t)break
      t=s
    }
    assert.equal(t*t,r,'unexpected non-rational coordinate')
  }
  const shift=exponent+15
  const coord=(a,b)=>{
    const x=(integer(a)+b*t)<<BigInt(Math.max(0,shift))
    const d=w<<BigInt(Math.max(0,-shift))
    assert.equal(x%d,0n,'point off exact lattice')
    assert.ok(x/d>=-(2n**47n) && x/d<=2n**47n,'invalid magnitude')
    return Number(x/d)
  }
  return coord(p.x,u)+','+coord(p.y,v)
}

// In the integer lattice, x_i=d-e and r_i=d+e. Then
// r_i²-x_i²=4de=4P². Subtracting any two distinct equations yields
// x=0, y=+/-2P. Both are strictly inside the two horizontal halves.
export function checkCoaxialNetwork(raw,g,irrational=false) {
  const n=raw.length
  assert.ok(Array.isArray(raw)&&n>=2&&n<=2048)
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.deepEqual(g.sources,raw,'source mismatch')
  assert.ok(g.angleBounds===undefined || (Array.isArray(g.angleBounds)&&!g.angleBounds.length))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  const V=2*n+2, E=4*n, F=2*n
  for(const [rows,count] of [[g.points,V],[g.edges,E],[g.walks,F],[g.faces,F]])
    assert.ok(Array.isArray(rows)&&rows.length===count,'wrong graph size')
  const top=irrational?'top':'0,'+height, bottom=irrational?'bottom':'0,'+(-height)
  const expected=irrational?BigInt(N)*BigInt(scale)**2n:BigInt(height)**2n
  const vertices=new Set([top,bottom])
  const circles=raw.map(({center,radius,clockwise})=>{
    assert.ok(Array.isArray(center)&&center.length===3&&center[1]===0&&center[2]===0&&
      typeof center[0]==='number'&&Math.abs(center[0])<=1e9&&
      typeof radius==='number'&&radius>0&&radius<=1e9&&typeof clockwise==='boolean')
    const x=center[0]*scale,r=radius*scale
    assert.ok(Number.isSafeInteger(x)&&Number.isSafeInteger(r))
    assert.equal(BigInt(r)**2n-BigInt(x)**2n,expected,'not in the circle pencil')
    const lo=(x-r)+',0', hi=(x+r)+',0'
    vertices.add(lo);vertices.add(hi)
    return {x,lo,hi,clockwise}
  })
  assert.equal(vertices.size,V,'duplicate circle support')
  circles.slice().sort((a,b)=>a.x-b.x).forEach((c,i)=>{c.rank=i})
  const keys=Array.from(g.points,p=>{
    const k=point(p,g.exponent,irrational)
    assert.ok(vertices.delete(k),'unexpected or repeated node')
    return k
  })
  const slots=new Uint8Array(E), left=new Uint32Array(2*E)
  for(const [j,{from,to,uses}] of g.edges.entries()) {
    assert.ok(valid(from,V)&&valid(to,V)&&Array.isArray(uses)&&uses.length===1,'wrong edge')
    const {source,half,reverse}=uses[0]
    assert.ok(valid(source,n)&&valid(half,2)&&typeof reverse==='boolean','invalid directed use')
    const {lo,hi,clockwise,rank:i}=circles[source]
    const shared=half===Number(clockwise)?bottom:top
    const a=keys[reverse?to:from], b=keys[reverse?from:to]
    const right=a===hi||b===hi
    const seam=right?hi:lo
    assert.ok(right===Boolean(half)?a===seam&&b===shared:a===shared&&b===seam,
      'wrong half, orientation or missing interior split')
    const slot=4*source+2*half+Number(right)
    assert.equal(slots[slot],0,'repeated interval')
    slots[slot]=1
    // At x<0 a point belongs to a prefix of the ordered circles, at
    // x>0 to a suffix. The empty cell (0) and the full intersection (1)
    // straddle x=0. Every proper nonempty prefix/suffix is a separate face.
    const inner=right?(i===0?1:n+i):(i===n-1?1:i+2)
    const outer=right?(i===n-1?0:n+i+1):(i===0?0:i+1)
    const h=2*j+Number(reverse!==clockwise)
    left[h]=inner
    left[h^1]=outer
  }
  assert.ok(slots.every(Boolean),'missing interval')
  // Each face is bounded by two two-edge chains between the common
  // crossings. This checks the complete rotation at both degree-2n hubs
  // without computing a tangent angle or enumerating all circle pairs.
  const topId=keys.indexOf(top), bottomId=keys.indexOf(bottom)
  const walks=[],visited=new Uint8Array(2*E),cells=new Set()
  for(const walk of g.walks) {
    assert.ok(Array.isArray(walk)&&walk.length===4,'wrong face walk length')
    const label=left[walk[0]], seen=new Set()
    assert.ok(!cells.has(label),'repeated cell')
    cells.add(label)
    walks.push(label)
    let start,cursor
    for(const h of walk) {
      assert.ok(valid(h,2*E)&&!visited[h],'invalid or repeated half-edge')
      visited[h]=1
      assert.equal(left[h],label,'incorrect hub transition')
      const e=g.edges[h>>1], a=h&1?e.to:e.from, b=h&1?e.from:e.to
      if (start===undefined)start=a
      else assert.equal(cursor,a,'disconnected face')
      assert.ok(!seen.has(a),'pinched face')
      seen.add(a)
      cursor=b
    }
    assert.equal(cursor,start,'open face')
    assert.ok(seen.has(topId)&&seen.has(bottomId),'missed hub')
  }
  assert.ok(visited.every(Boolean),'omitted half-edge')
  const assigned=new Set()
  for(const [i,{shell,holes}] of g.faces.entries()) {
    assert.ok(Array.isArray(holes)&&holes.length===(i?0:1),'wrong number of holes')
    if(!i)assert.equal(shell,null)
    const w=i?shell:holes[0]
    assert.ok(valid(w,F)&&!assigned.has(w),'walk assigned twice')
    assigned.add(w)
    assert.equal(walks[w]===0,i===0,'incorrect exterior')
  }
  assert.equal(V-E+F,2)
  return {vertices:V,edges:E,halfEdges:2*E,walks:F,faces:F,boundedFaces:F-1,components:1,
    pairwiseCrossings:n*(n-1),distinctCrossings:2,hubDegree:2*n}
}
