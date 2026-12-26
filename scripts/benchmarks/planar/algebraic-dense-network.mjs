// Closed-form oracle for the untrimmed circular family in denseCircleCase(n).
// Every crossing, directed interval and left face is checked. This module
// neither imports the SDK nor reconstructs an arrangement by polar sorting.
import assert from 'node:assert/strict'

const index=(i,n)=>Number.isSafeInteger(i)&&i>=0&&i<n
function integer(t) {
  assert.ok(typeof t==='string' && t.length<=4096 && /^-?\d+$/.test(t),'invalid coefficient')
  return BigInt(t)
}

function root(r) {
  if(!r)return 0n
  let a=1n<<BigInt(Math.ceil(r.toString(2).length/2))
  for(;;) {
    const b=(a+r/a)>>1n
    if(b>=a)return a*a===r?a:null
    a=b
  }
}

// In this family x is integral and y is a signed square root of an
// integer. Keep the sign independently of the squared magnitude. Only
// convert to Number after checking the exact quotient and bounded range.
function decode(p,e,R) {
  const shift=BigInt(Math.max(0,e))
  const d=integer(p.w)<<BigInt(Math.max(0,-e)), r=integer(p.r)
  assert.ok(d>0n && r>=0n,'invalid point denominator or radical')
  let [x,y,u,v]=[p.x,p.y,p.u,p.v].map(t=>integer(t)<<shift)
  if(u || (v&&y) || !r) {
    const a=root(r)
    assert.notEqual(a,null,'irrational x or nonzero ordinate shift')
    x+=u*a
    y+=v*a
    v=0n
  }
  const h=y*y+v*v*r
  assert.ok(x%d===0n && h%(d*d)===0n,'inexact vertex')
  const abscissa=x/d, height=h/(d*d)
  assert.ok(abscissa>=-BigInt(R) && abscissa<=2n*BigInt(R) && height<=BigInt(R*R),'vertex outside family')
  return {x:Number(abscissa),y2:Number(y<0n||v<0n?-height:height)}
}

// Half 0 goes left to right below the axis, half 1 right to left
// above it. Measured left to right on either half, intersections with
// circles j occur at x=i+j, in increasing order, skipping j=i.
function rank({x,y2},i,half,n,R) {
  if(y2===0) {
    if(x===2*i-R)return 0
    if(x===2*i+R)return n
    assert.fail('incorrect horizontal seam')
  }
  const j=x-i
  assert.ok(index(j,n) && i!==j && y2===(half?1:-1)*(R*R-(i-j)**2),'incorrect circle crossing')
  return j<i?j+1:j
}

// A point is inside a contiguous range of disks. For a nonempty
// range [l,h], the region meets the x-axis precisely when it touches
// an end of the chain. Otherwise its upper/lower portions are distinct.
// These labels realize n(n-1)+1 bounded cells. Empty is the outside.
function label(l,h,half,n) {
  if(l>h)return 0
  return 1+2*(l*n+h)+Number(l>0 && h<n-1 && half===1)
}

export function checkDenseNetwork(n,g) {
  assert.ok(Number.isSafeInteger(n) && n>=2 && n<=257,'invalid circle count')
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.ok(Number.isInteger(g.exponent) && Math.abs(g.exponent)<=4096,'invalid exponent')
  assert.ok(g.angleBounds===undefined || (Array.isArray(g.angleBounds) && !g.angleBounds.length))
  const R=2*n+1, V=n*(n+1), E=2*n*n, F=n*(n-1)+2
  for(const [rows,count] of [[g.sources,n],[g.points,V],[g.edges,E],[g.walks,F],[g.faces,F]])
    assert.ok(Array.isArray(rows)&&rows.length===count,'wrong arrangement size')
  for(const [i,c] of g.sources.entries())
    assert.deepEqual(c,{center:[2*i,0,0],radius:R,clockwise:false},'unexpected source')
  const used=new Set(), points=Array.from(g.points,p=>{
    const q=decode(p,g.exponent,R), key=q.x*(2*R*R+1)+q.y2
    assert.ok(!used.has(key),'duplicate algebraic vertex')
    used.add(key)
    return q
  })
  const intervals=new Uint8Array(E), left=new Uint32Array(2*E)
  for(const [k,{from,to,uses}] of g.edges.entries()) {
    assert.ok(index(from,V) && index(to,V) && Array.isArray(uses) && uses.length===1,'invalid edge')
    const {source:i,half,reverse}=uses[0]
    assert.ok(index(i,n) && index(half,2) && typeof reverse==='boolean','invalid directed use')
    const a=rank(points[from],i,half,n,R), b=rank(points[to],i,half,n,R)
    assert.equal(b-a,(half===0)!==reverse?1:-1,'wrong direction or skipped intersection')
    const p=Math.min(a,b), slot=(2*i+half)*n+p
    assert.equal(intervals[slot],0,'repeated source interval')
    intervals[slot]=1
    // On gap p of disk i, the other containing disks are p..i-1
    // for p<i, or i+1..p for p>i. The CCW half has disk i on its left.
    const inside=label(Math.min(p,i),Math.max(p,i),half,n)
    const outside=p<i?label(p,i-1,half,n):label(i+1,p,half,n)
    left[2*k+Number(reverse)]=inside
    left[2*k+Number(!reverse)]=outside
  }
  assert.ok(intervals.every(Boolean),'missing source interval')
  const walked=new Uint8Array(2*E), owners=new Set(), walkLabels=[]
  for(const walk of g.walks) {
    assert.ok(Array.isArray(walk) && walk.length>=2 && walk.length<=V,'invalid walk')
    const cell=left[walk[0]], visited=new Set()
    assert.ok(!owners.has(cell),'split face walk')
    owners.add(cell)
    walkLabels.push(cell)
    let start, cursor
    for(const h of walk) {
      assert.ok(index(h,2*E) && !walked[h],'invalid or repeated half-edge')
      walked[h]=1
      assert.equal(left[h],cell,'walk changed its left face')
      const edge=g.edges[h>>1], a=h&1?edge.to:edge.from, b=h&1?edge.from:edge.to
      if(start===undefined) start=a
      else assert.equal(a,cursor,'disconnected walk')
      assert.ok(!visited.has(a),'non-simple face')
      visited.add(a)
      cursor=b
    }
    assert.equal(cursor,start,'open walk')
  }
  assert.ok(walked.every(Boolean),'missing half-edge')
  const assigned=new Uint8Array(F)
  for(const [i,{shell,holes}] of g.faces.entries()) {
    assert.ok(Array.isArray(holes) && holes.length===(i?0:1),'wrong face holes')
    const w=i?shell:holes[0]
    assert.ok(index(w,F) && !assigned[w],'invalid or repeated face walk')
    assigned[w]=1
    if(!i)assert.equal(shell,null,'wrong exterior shell')
    assert.equal(walkLabels[w]===0,i===0,'wrong unbounded face')
  }
  assert.equal(V-E+F,2)
  return {arcCrossings:n*(n-1),vertices:V,edges:E,halfEdges:2*E,walks:F,faces:F,boundedFaces:F-1,components:1}
}
