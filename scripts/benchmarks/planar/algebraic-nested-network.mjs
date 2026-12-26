// Analytic oracle for chains of strictly decreasing, nested closed disks.
// The order in which source circles occur and their traversal are arbitrary.
// Tangencies are allowed, including a shared contact of the entire family.
import assert from 'node:assert/strict'

const patterns=['concentric','offset','seam','north','oblique','mixed']
export function nestedCircles(n,kind='concentric') {
  assert.ok(Number.isInteger(n) && n>=1 && n<=2048 && patterns.includes(kind))
  const shifts={
    concentric:[[0,0]],offset:[[1,2]],seam:[[5,0]],north:[[0,5]],oblique:[[3,4]],
    mixed:[[5,0],[-5,0],[1,2],[3,4],[3,4],[-4,3],[0,-5],[0,0]],
  }
  const offsets=shifts[kind]
  let x=0,y=0
  return Array.from({length:n},(_,i)=>{
    if(i) {
      const [a,b]=offsets[(i-1)%offsets.length]
      x+=a
      y+=b
    }
    return {center:[x,y,0],radius:5*(n-i),clockwise:!!(i%2)}
  })
}

export function* nestedNetworkCases(n=32) {
  for(const kind of patterns) yield {id:'nested/'+kind+'/'+n,raw:nestedCircles(n,kind)}
}

const valid=(i,n)=>Number.isSafeInteger(i)&&i>=0&&i<n
function dyadic(x) {
  assert.ok(Number.isFinite(x)&&Math.abs(x)<=1e9,'invalid circle coordinate')
  if(!x)return [0n,0]
  const a=new DataView(new ArrayBuffer(8))
  a.setFloat64(0,Math.abs(x))
  const bits=a.getBigUint64(0), e=Number(bits>>52n)
  const m=(bits&((1n<<52n)-1n))+(e?1n<<52n:0n)
  return [x<0?-m:m,Math.max(1,e)-1075]
}
function read(t) {
  assert.ok(typeof t==='string'&&t.length<=8192&&/^-?\d+$/.test(t),'invalid integer')
  return BigInt(t)
}
function gcd(a,b) {
  while(b) [a,b]=[b,a%b]
  return a<0n?-a:a
}
// Tangencies of dyadic circles are rational. Use a primitive common
// denominator, including for contact points not exactly representable in f64.
function point(x,y,w=1n) {
  const d=gcd(w,gcd(x,y))
  return {x,y,w,key:[x/d,y/d,w/d].join(',')}
}
function decode(p,shift) {
  let x=read(p.x),y=read(p.y)
  const u=read(p.u),v=read(p.v),r=read(p.r),w=read(p.w)
  assert.ok(r>=0n&&w>0n)
  if(r&&(u||v)) {
    let t=1n<<BigInt(Math.ceil(r.toString(2).length/2))
    for(;;) {
      const s=(t+r/t)>>1n
      if(s>=t)break
      t=s
    }
    assert.equal(t*t,r,'irrational contact in nested chain')
    x+=u*t
    y+=v*t
  }
  return point(x<<shift,y<<shift,w).key
}

function expected(raw,e) {
  let base=e
  const rows=Array.from(raw,({center,radius,clockwise},source)=>{
    assert.ok(Array.isArray(center)&&center.length===3&&center[2]===0&&
      radius>0&&typeof clockwise==='boolean','invalid circle')
    const [x,y,r]=[center[0],center[1],radius].map(dyadic)
    base=Math.min(base,x[1],y[1],r[1])
    return {x,y,r,clockwise,source}
  })
  const lift=([m,k])=>m<<BigInt(k-base)
  const circles=rows.map(c=>({...c,x:lift(c.x),y:lift(c.y),r:lift(c.r),cuts:new Map()}))
    .sort((a,b)=>a.r>b.r?-1:a.r<b.r?1:0)
  const vertices=new Set(), tangencies=new Set(), touching=[false,false]
  function add(c,p) { c.cuts.set(p.key,p); vertices.add(p.key) }
  // By triangle inequality a non-adjacent pair can touch only if all
  // intervening displacements are collinear, identically directed, and
  // attain equality. Such a contact is already among adjacent contacts.
  for(const [i,c] of circles.entries()) {
    add(c,point(c.x-c.r,c.y))
    add(c,point(c.x+c.r,c.y))
    if(!i)continue
    const a=circles[i-1], dx=c.x-a.x,dy=c.y-a.y,d=a.r-c.r
    const gap=d*d-dx*dx-dy*dy
    assert.ok(d>0n&&gap>=0n,'not a strictly decreasing nested chain')
    touching.push(!gap)
    if(!gap){
      const p=point(c.x*d+c.r*dx,c.y*d+c.r*dy,d)
      add(a,p)
      add(c,p)
      tangencies.add(p.key)
    }
  }

  const slots=new Map()
  for(const [i,c] of circles.entries()) {
    for(const half of [0,1]) {
      const upper=half!==Number(c.clockwise)
      const cuts=[...c.cuts.values()].filter(p=>upper?p.y>=c.y*p.w:p.y<=c.y*p.w)
      cuts.sort((a,b)=>a.x*b.w<b.x*a.w?-1:a.x*b.w>b.x*a.w?1:0)
      if(half)cuts.reverse()
      for(let j=1;j<cuts.length;j++) {
        const id=[c.source,half,cuts[j-1].key,cuts[j].key].join('|')
        slots.set(id,{inner:i+1,outer:i,clockwise:c.clockwise})
      }
    }
  }
  return {vertices,slots,touching,tangencies,shift:BigInt(e-base)}
}

// Every adjacent annulus is a face. It has one CCW shell and one CW
// hole for strict separation. At contact the two must form one walk
// through the pinch. Non-adjacent layers cannot join at a multi-contact.
export function checkNestedNetwork(raw,g) {
  assert.ok(Array.isArray(raw)&&raw.length>=1&&raw.length<=2048)
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.deepEqual(g.sources,raw,'wrong sources')
  assert.ok(g.angleBounds===undefined || (Array.isArray(g.angleBounds)&&!g.angleBounds.length))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  const {vertices,slots,touching,tangencies,shift}=expected(raw,g.exponent)
  const n=raw.length, C=n-touching.filter(Boolean).length, E=slots.size, V=vertices.size
  const W=n+C, F=n+1
  assert.equal(V-E+F,1+C)
  for(const [rows,count] of [[g.points,V],[g.edges,E],[g.walks,W],[g.faces,F]])
    assert.ok(Array.isArray(rows)&&rows.length===count,'incorrect graph size')
  const keys=Array.from(g.points,p=>{
    const k=decode(p,shift)
    assert.ok(vertices.delete(k),'duplicate or incorrect vertex')
    return k
  })
  const side=[]
  for(const [i,{from,to,uses}] of g.edges.entries()) {
    assert.ok(valid(from,V)&&valid(to,V)&&Array.isArray(uses)&&uses.length===1,'invalid edge')
    const {source,half,reverse}=uses[0]
    assert.ok(valid(source,n)&&valid(half,2)&&typeof reverse==='boolean','invalid source')
    const id=[source,half,keys[reverse?to:from],keys[reverse?from:to]].join('|')
    const slot=slots.get(id)
    assert.ok(slot,'missing, repeated or misdirected interval')
    slots.delete(id)
    const inside=2*i+Number(reverse!==slot.clockwise)
    side[inside]={layer:slot.inner,hole:false}
    side[inside^1]={layer:slot.outer,hole:!touching[slot.inner]}
  }
  const walked=new Uint8Array(2*E), names=new Set(), labels=[]
  for(const walk of g.walks) {
    assert.ok(Array.isArray(walk)&&walk.length>=2&&walk.length<=2*E,'invalid walk')
    const {layer,hole}=side[walk[0]]
    const key=layer+':'+hole
    assert.ok(!names.has(key),'repeated boundary walk')
    names.add(key)
    labels.push({layer,hole})
    let start,cursor
    for(const h of walk) {
      assert.ok(valid(h,2*E)&&!walked[h],'duplicate half-edge')
      walked[h]=1
      assert.ok(side[h].layer===layer&&side[h].hole===hole,'walk crosses annuli or swaps boundaries')
      const edge=g.edges[h>>1], a=h&1?edge.to:edge.from, b=h&1?edge.from:edge.to
      if(start===undefined)start=a
      else assert.equal(a,cursor,'disconnected walk')
      cursor=b
    }
    assert.equal(cursor,start,'open walk')
  }
  assert.ok(walked.every(Boolean),'unvisited half-edge')
  const assigned=new Set()
  function claim(w,hole) {
    assert.ok(valid(w,W)&&!assigned.has(w)&&labels[w].hole===hole,'wrong walk ownership')
    assigned.add(w)
    return labels[w].layer
  }
  for(const [i,{shell,holes}] of g.faces.entries()) {
    if(!i)assert.equal(shell,null)
    const layer=i?claim(shell,false):0
    const needsHole=layer<n&&!touching[layer+1]
    assert.ok(Array.isArray(holes)&&holes.length===Number(needsHole),'wrong hole count')
    if(needsHole)assert.equal(claim(holes[0],true),layer,'wrong containing annulus')
  }
  assert.equal(assigned.size,W)
  return {components:C,vertices:V,edges:E,halfEdges:2*E,walks:W,faces:F,
    tangentAdjacencies:n-C,distinctTangencies:tangencies.size}
}
