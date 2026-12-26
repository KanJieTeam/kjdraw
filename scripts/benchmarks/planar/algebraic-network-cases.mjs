// Synthetic open line/arc arrangements. No engine calls or numerical clipping.
// Every original endpoint persists, even on an overlapping support.
// At each distinct interior event a geometric edge splits once.
import assert from 'node:assert/strict'

const line=(x,y,u,v)=>[x,y,0,u,v]
const reverse=([x,y,k,u,v])=>[u,v,-k,x,y]
const circle=(x,y,r,vertical=false)=>{
  const [dx,dy]=vertical?[0,r]:[r,0]
  return [[x-dx,y-dy,1,x+dx,y+dy],[x+dx,y+dy,1,x-dx,y-dy]]
}
const range=n=>Array.from({length:n},(_,j)=>j)
function specimen(name,raw,V,E,C=1,faces=E-V+C){
  // Components include trees, bridges and detached interior islands.
  assert.equal(V-E+faces,C,name)
  assert.ok(faces>=0&&C>0&&raw.length>0)
  return {name,raw,expected:[V,E,faces]}
}

function* linear(){
  yield specimen('reversed-rail',[
    line(-8,0,3,0),line(9,0,-4,0),line(0,0,7,0),line(3,0,-8,0),
    line(0,-4,0,3),line(0,1,0,3),line(0,1,0,0),
  ],9,8)
  // Collinear union split at -8,-4,0,3,7,9. Vertical levels -4,0,1,3.
  const branches=[[2,1],[1,4],[-1,4],[-3,1],[-2,-1],[-1,-5],[1,-4],[4,-1]]
  const star=branches.map(([x,y])=>line(0,0,x,y))
  yield specimen('forest',[...star,[-8,0,.5,-6,0],line(-6,0,-5,2),line(7,2,9,2)],14,11,3,0)
  yield specimen('bow-and-tails',[
    line(-3,-3,3,3),line(3,3,-3,3),line(-3,3,3,-3),line(3,-3,-3,-3),
    line(0,0,1,0),line(-1,0,0,0),
  ],7,8,1,2)
  // A broken rail differs from a closed loop by a real positive gap.
  const u=2**-24
  const rails=[line(0,0,4,0),line(4,0,4,3),line(4,3,0,3),line(0,3,0,u)]
  yield specimen('open-gap',rails,5,4,1,0)
  yield specimen('closed-gap',[...rails,line(0,0,0,2*u)],6,6,1,1)
  for(const [n,m] of [[2,3],[5,7],[11,12],[20,19]]){
    const raw=[
      ...range(n).map(i=>line(i,-1,i,m)),
      ...range(m).map(j=>line(-1,j,n,j)),
      line(n-1,0,0,0),line(0,0,0,m-1),
    ]
    // nm crossings and two loose ends per full support. A repeated
    // half-cell introduces an extra node but no new face.
    const V=n*m+2*(n+m),E=2*n*m+n+m
    yield specimen('grid-'+n+'x'+m,raw,V,E,1,(n-1)*(m-1))
    yield specimen('grid-partial-'+n+'x'+m,[...raw,line(.5,0,0,0)],V+1,E+1)
  }
}

function* overlaps(){
  // x^2+y^2=25. The endpoints (+/-4,3) cut off a bulge-1/2 arc.
  // The complementary bulge-2 arc and both diametric seams contribute
  // only support partitions, never an extra geometric circumference.
  const h=circle(0,0,5)
  const partial=[...h,[4,3,.5,-4,3],[-4,3,2,4,3],[-4,3,-.5,4,3]]
  yield specimen('subarc-complement',partial,4,4)
  const chord=[...partial,[-4,-3,.5,4,-3],line(-4,-3,4,-3),line(-4,3,4,3)]
  yield specimen('paired-chords',chord,6,8,1,3)
  const extra=[...chord,...circle(0,0,5,true)]
  yield specimen('two-seams',extra,8,10)
  yield specimen('through-chords',[...extra,line(0,-6,0,6)],12,17,1,6)

  // Three dyadic arcs of the very same circle as two semicircles.
  // Only the north endpoint is an existing vertex of the vertical pair.
  for(const k of [.5,.25,1/16]){
    const x=1-k*k,y=-2*k,r=(1+k*k)**2/(4*k)
    const tri=[[-x,y,x/(2*k),x,y],[x,y,k,0,0],[0,0,k,-x,y]]
    yield specimen('three-seams-'+k,[...circle(0,-r,r,true),...tri],4,4)
    yield specimen('five-seams-'+k,[...circle(0,-r,r),...tri,line(-x,y,x,y)],5,6,1,2)
  }

  // A family of distinct circles through exactly two common endpoints.
  // Both sides of each chord are present. An extra axis crosses each
  // member at its own sagitta -4k.
  for(const n of [2,4,7]){
    const ks=[1/32,.125,.5,1,2,8,128].slice(0,n)
    const raw=[line(-4,0,4,0),...ks.flatMap(k=>[[-4,0,k,4,0],[-4,0,-k,4,0]])]
    const m=raw.length
    yield specimen('multi-lens-'+n,raw,2,m,1,m-1)
    yield specimen('bisected-lens-'+n,[...raw,line(0,-520,0,520)],m+4,3*m+1,1,2*m-2)
  }
}

function* tangencies(){
  for(const n of [2,4,7]){
    // Different radii, internal and external tangencies all at the
    // same point. The vertical diameter seams avoid the common vertex.
    const common=range(n).flatMap(i=>[-1,1].flatMap(s=>circle(s*(i+1),0,i+1,true)))
    yield specimen('shared-pole-'+n,common,4*n+1,6*n,1,2*n)
    const axis=[...common,line(0,-10,0,10),line(-16,0,16,0)]
    yield specimen('shared-cross-'+n,axis,6*n+5,10*n+4,1,4*n)
    // Joining k previously disconnected circular components by a single
    // radial bridge creates no faces. A return bridge adds one per gap.
    const nested=range(n).flatMap(i=>circle(0,0,4*(i+1)))
    yield specimen('nested-'+n,nested,2*n,2*n,n,n)
    const bridges=range(n-1).map(i=>[4*(i+1),0,1,4*(i+2),0])
    yield specimen('bridged-'+n,[...nested,...bridges],2*n,3*n-1,1,n)
    const closed=[...nested,...bridges,line(-4*n,0,-4,0),line(-4,0,0,0),line(4*n,0,4*n+1,0)]
    yield specimen('bridges-tails-'+n,closed,2*n+2,4*n,1,2*n-1)

    const chain=range(n).flatMap(j=>circle(2*j,0,1,true))
    yield specimen('chain-'+n,chain,3*n-1,4*n-2,1,n)
    const long=[...chain,line(-2,0,2*n,0)]
    yield specimen('axle-'+n,long,3*n+3,5*n+2,1,2*n)
    yield specimen('axle-rail-'+n,[...long,line(-2,1,2*n,1)],3*n+5,6*n+3,1,3*n-1)
  }
  for(const [n,m] of [[2,2],[3,4],[7,5]]){
    const packed=range(n).flatMap(x=>range(m).flatMap(y=>circle(2*x,2*y,1)))
    // Horizontal contacts merge seam endpoints. Vertical contacts
    // split two arcs at a new point. Each grid opening is another face.
    yield specimen('packing-'+n+'x'+m,packed,2*n*m+m-n,4*n*m-2*n,1,n*m+(n-1)*(m-1))
  }
  for(const s of [-1,0,1]){
    const dx=6+s*2**-24
    const raw=[...circle(0,0,5),...circle(dx,8,5)]
    // Oblique 3:4:5 contact lies in both semicircle interiors.
    const k=s<0?2:s===0?1:0
    yield specimen('oblique-'+s,raw,4+k,4+2*k,k?1:2,s<0?3:2)
  }
}

function* machinery(){
  // One flange: hub, pitch and outer circles; n radial spokes with
  // protruding tips. At each pitch intersection a bolt hole cuts the
  // spoke and pitch circle twice. Its seam is aligned with the spoke.
  for(const n of [4,8]){
    const dirs=[[5,0],[0,5],[-5,0],[0,-5],[3,4],[-4,3],[-3,-4],[4,-3]].slice(0,n)
    const core=[...circle(0,0,10),...circle(0,0,30),...circle(0,0,50),
      ...dirs.map(([u,v])=>line(0,0,u*12,v*12))]
    yield specimen('flange-'+n,core,4*n+1,7*n,1,3*n)
    const bolts=dirs.flatMap(([u,v])=>[
      [5*u,5*v,1,7*u,7*v],[7*u,7*v,1,5*u,5*v],line(7*u,7*v,5*u,5*v),
    ])
    yield specimen('bolt-pattern-'+n,[...core,...bolts],8*n+1,15*n,1,7*n)
  }
  // Each equal-radius pair intersects twice. Three distinct, collinear
  // centers cannot be equidistant to the same point.
  for(const n of [3,9,17]){
    const raw=range(n).flatMap(i=>circle(i,0,20))
    yield specimen('dense-circles-'+n,raw,n*n+n,2*n*n,1,n*n-n+1)
  }
  // Every element passes through (+/-12,0), without a seam there.
  const ys=[0,-5,5,-9,9,-16,16,-35,35]
  const raw=ys.flatMap(y=>circle(0,y,Math.sqrt(144+y*y),true))
  const n=ys.length
  yield specimen('coaxial',raw,2*n+2,4*n,1,2*n-1)
  yield specimen('coaxial-axis',[...raw,line(-15,0,15,0),line(12,0,-12,0)],2*n+4,4*n+3,1,2*n)
}

function* collapsed(){
  // In this translated frame q is one world ULP. For local line
  // y=1+(x-q)q/32 the discriminant term is q^2(65-q^2)/1024.
  // Both distinct roots round to the north pole (O,O+1).
  const O=99_000_000,q=2**-26
  const cut=s=>line(O+s*q-32,O+1-s*q,O+s*q+32,O+1+s*q)
  const first=[...circle(O,O,1),cut(1)]
  yield specimen('collapsed-cap',first,6,7,1,2)
  const split=[...first,line(O,O-2,O,O+2)]
  yield specimen('collapsed-cut',split,11,14,1,4)
  // Both slopes and the diameter now share a single point inside the cap.
  const twin=[...split,cut(-1)]
  yield specimen('collapsed-mirror',twin,15,20,1,6)
  yield specimen('collapsed-tangent',[...twin,line(O-2,O+1,O+2,O+1)],19,26,1,8)
  const r=1/8,d=2**-54
  const pair=[...circle(O,0,r,true),...circle(O,2*r-d,r,true)]
  yield specimen('collapsed-lens',pair,6,8,1,3)
  yield specimen('collapsed-lens-axes',[...pair,line(O,-1,O,1),line(O-1,r-d/2,O+1,r-d/2)],11,18,1,8)
}

export function* algebraicNetworkCases(){
  for(const [family,cases] of Object.entries({linear,overlaps,tangencies,machinery,collapsed})){
    for(const {name,raw,expected} of cases()){
      // Variants preserve every exact endpoint. A reverse duplicate of
      // a full source span adds neither a node nor a geometric edge.
      const frames=family==='collapsed'?[[1,0,0,1],[0,1,0,-1],[-1,0,0,1]]:
        [[1,0,0,1],[0,1,0,-1],[3,4,99000000,1]]
      for(const [i,[a,b,o,sign]] of frames.entries()){
        const move=(x,y)=>{
          const r=a*x-b*y,s=sign*(b*x+a*y)
          assert.ok(o+r-o===r&&-o+s+o===s)
          return [o+r,-o+s]
        }
        const parts=raw.map(([x,y,k,u,v],j)=>{
          assert.ok(x!==u||y!==v)
          const e=[...move(x,y),sign*k,...move(u,v)]
          return i&&(i+j)%2?reverse(e):e
        })
        if(i===1)parts.reverse()
        if(i===2){
          const j=Math.floor(parts.length/2)
          parts.unshift(...parts.splice(j))
          parts.push(reverse(parts[0]),reverse(parts.at(-1)))
        }
        yield {id:[family,name,i].join('/'),raw:parts,expected:expected.slice()}
      }
    }
  }
}
