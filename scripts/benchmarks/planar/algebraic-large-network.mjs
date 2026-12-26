// Synthetic mounting plate panels. Each cell has two bored bosses,
// one slotted opening, a split inspection ring with a tangent, an X mark
// and a detached centring stroke. Only integer geometry and exact bulges.
// 4000 cells = 100000 input sources, 128000 subdivided source uses.
// 4096 cells = 102400 input sources, 131072 subdivided source uses.
import assert from 'node:assert/strict'

const stride=32768, cols=64
const code=([x,y])=>x+stride*y
const shift=j=>160*(j%cols)+64*stride*Math.floor(j/cols)
const slotOrder=[12,16,0,4,10,20,9,2,14,6,18,5,8,11,15,1,7,19,3,21,24,13,17,22,23]
const definitions=[],atoms=[]
function span(a,b,bulge=0,cuts=[]){
  const sites=[a,...cuts,b],parts=[]
  for(let i=1;i<sites.length;i++){
    parts.push(atoms.length)
    atoms.push([code(sites[i-1]),code(sites[i])])
  }
  definitions.push({a,b,bulge,parts})
}
function outline(p,k){
  for(let i=0;i<p.length;i++)span(p[i],p[(i+1)%p.length],k[i])
}
// Positive orientation. A cell fits inside [-60,60] x [-20,20].
// Lattice pitches 160 and 64 therefore separate cells by strict gaps.
outline([[-40,-20],[40,-20],[40,20],[-40,20]],[0,1,0,1])
for(const x of [-30,30])for(const r of [11,6])outline([[x+r,0],[x-r,0]],[1,1])
// x^2+y^2=100. x=0 cuts both semicircles; y=10 touches the
// upper one at that same point. The tangency is a six-valent event.
span([10,0],[-10,0],1,[[0,10]])                      // atoms 12,13
span([-10,0],[10,0],1,[[0,-10]])                     // atoms 14,15
span([0,-15],[0,15],0,[[0,-10],[0,10]])              // atoms 16,17,18
span([-14,10],[14,10],0,[[0,10]])                    // atoms 19,20
span([-33,-3],[-27,3],0,[[-30,0]])                   // atoms 21,22
span([-33,3],[-27,-3],0,[[-30,0]])                   // atoms 23,24
outline([[15,-5],[17,-5],[17,5],[15,5]],[1,0,1,0])   // atoms 25..28
definitions.push(definitions[0],definitions[6])        // line + arc copies
span([30,-3],[30,3])                                  // atom 29

function layout(n,{alternate=true,rotate=false,far=false}={}){
  assert.ok(Number.isInteger(n)&&n>=1&&n<=4096)
  assert.ok([alternate,rotate,far].every(v=>typeof v==='boolean'))
  return {n,alternate,rotate,offset:far?99000000:0}
}

function record(i,cfg){
  // Feature-major ordering keeps intersecting pairs and copies far
  // apart in the stream. Alternate lanes visit the array in reverse.
  const lane=Math.floor(i/cfg.n),kind=slotOrder[lane],k=i%cfg.n
  const cell=lane%2?cfg.n-1-k:k
  const base=kind===22?0:kind===23?6:kind
  // The duplicated line runs backwards; the repeated arc runs forward.
  const flip=(cfg.alternate&&(cell+base)%3===1)!==(kind===22)
  return {slot:definitions[kind],cell,flip,kind}
}
function curve(i,cfg){
  const {slot,cell,flip}=record(i,cfg)
  const {offset:o,rotate}=cfg
  function world([a,b]){
    const x=a+160*(cell%cols),y=b+64*Math.floor(cell/cols)
    return rotate?[o+3*x-4*y,-o+4*x+3*y,0]:[o+x,y-o,0]
  }
  return {start:world(flip?slot.b:slot.a),end:world(flip?slot.a:slot.b),
    bulge:flip?0-slot.bulge:slot.bulge}
}
export function largeNetworkInput(n,options){
  const cfg=layout(n,options)
  return Array.from({length:25*n},(_,i)=>curve(i,cfg))
}
export function largeNetworkCounts(n,options){
  layout(n,options)
  // 9 geometric components. Six simple rings, a split circle, an X
  // and a wire. The circle's four tails and both marks are bridges.
  const counts={sources:25*n,inputArcs:15*n,vertices:31*n,edges:30*n,uses:32*n,
    arcs:16*n,components:9*n,bridges:9*n,walks:17*n,boundedFaces:8*n,faces:8*n+1}
  assert.equal(counts.vertices-counts.edges+counts.faces,1+counts.components)
  return counts
}

function integer(x){
  assert.ok(typeof x==='string'&&x.length<=4096&&/^-?\d+$/.test(x),'invalid integer')
  return BigInt(x)
}
function exactPoint(p,exponent){
  const r=integer(p.r), w=integer(p.w), u=integer(p.u), v=integer(p.v)
  assert.ok(w>0n&&r>=0n)
  let root=0n
  if(r&&(u||v)){
    // All true events in this fixture have integral coordinates.
    root=1n<<BigInt(Math.ceil(r.toString(2).length/2))
    for(;;){
      const next=(root+r/root)>>1n
      if(next>=root)break
      root=next
    }
    assert.equal(root*root,r,'unexpected irrational point')
  }
  const d=w<<BigInt(Math.max(0,-exponent)), shift=BigInt(Math.max(exponent,0))
  return [[p.x,u],[p.y,v]].map(([x,b])=>{
    const value=(integer(x)+b*root)<<shift
    assert.equal(value%d,0n,'nonintegral point')
    const z=Number(value/d)
    assert.ok(Number.isSafeInteger(z))
    return z
  })
}

// Each entry is an analytically prescribed CCW shell and the CW
// components immediately inside it. ~i denotes reversed geometric atom i.
// Neither adjacency discovery nor geometric clipping is required.
const back=a=>a.slice().reverse().map(i=>~i)
const plate=[0,1,2,3],left=[4,5],leftHole=[6,7],right=[8,9],rightHole=[10,11]
const slot=[25,26,27,28]
const tangent=[~14,~13,~19,19,18,~18,20,~20,~12,~15,~16,16]
const cross=[22,~22,24,~24,~21,21,~23,23]
const exterior=back(plate)
const faces=[
  [plate,back(left),back(right),tangent,back(slot)],
  [left,back(leftHole)],[leftHole,cross],
  [right,back(rightHole)],[rightHole,[29,~29]],
  [[13,14,17]],[[15,12,~17]],[slot],
]

const valid=(i,len)=>Number.isInteger(i)&&i>=0&&i<len
const pointEquals=(a,b)=>Array.isArray(a)&&a.length===3&&a[0]===b[0]&&a[1]===b[1]&&a[2]===0
export function checkLargeNetwork(n,g,options){
  const cfg=layout(n,options),expected=largeNetworkCounts(n,options)
  const {sources:S,vertices:V,edges:E,walks:W,faces:F}=expected
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.ok(!Object.hasOwn(g,'angleBounds'))
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [a,len] of [[g.sources,S],[g.points,V],[g.edges,E],[g.walks,W],[g.faces,F]])
    assert.ok(Array.isArray(a)&&a.length===len,'invalid network size')
  let inputArcs=0
  for(let i=0;i<S;i++){
    const actual=g.sources[i],c=curve(i,cfg)
    assert.ok(pointEquals(actual.start,c.start)&&pointEquals(actual.end,c.end)&&
      actual.bulge===c.bulge,'changed source')
    if(c.bulge)inputArcs++
  }
  assert.equal(inputArcs,expected.inputArcs)
  const points=new Int32Array(V),locations=new Set()
  for(let i=0;i<V;i++){
    const [a,b]=exactPoint(g.points[i],g.exponent)
    assert.ok(Math.abs(a)<=1e9&&Math.abs(b)<=1e9)
    const u=a-cfg.offset,v=b+cfg.offset
    const x=cfg.rotate?(3*u+4*v)/25:u,y=cfg.rotate?(3*v-4*u)/25:v
    assert.ok(Number.isInteger(x)&&Number.isInteger(y)&&x>=-60&&x<10240&&y>=-20&&y<4096)
    const p=x+y*stride
    assert.ok(!locations.has(p),'duplicate event')
    locations.add(p)
    points[i]=p
  }
  // Match all source uses to the predetermined intervals. A copy must
  // land on the same dart even if the SDK stored the opposite direction.
  const darts=new Int32Array(E).fill(-1),used=new Uint8Array(32*n)
  let arcCount=0
  for(let i=0;i<E;i++){
    const {from,to,uses}=g.edges[i]
    assert.ok(valid(from,V)&&valid(to,V)&&from!==to)
    assert.ok(Array.isArray(uses)&&uses.length>=1&&uses.length<=2)
    let id=-1
    for(const use of uses){
      const {source,reverse}=use
      assert.ok(valid(source,S)&&typeof reverse==='boolean'&&!Object.hasOwn(use,'half'))
      const {cell,slot:s,flip,kind}=record(source,cfg),base=shift(cell)
      const backward=reverse!==flip
      const p=points[backward?to:from]-base,q=points[backward?from:to]-base
      let atom=-1
      for(const j of s.parts)if(atoms[j][0]===p&&atoms[j][1]===q)atom=j
      assert.ok(atom>=0,'missing split, wrong owner or directed edge')
      const key=32*cell+(kind===22?30:kind===23?31:atom)
      assert.ok(!used[key],'repeated source interval')
      used[key]=1
      const j=30*cell+atom,h=2*i+Number(backward)
      if(id===-1){
        id=j
        assert.equal(darts[id],-1,'duplicated geometric edge')
        darts[id]=h
        if(s.bulge)arcCount++
      }else assert.ok(id===j&&darts[id]===h,'copies disagree on orientation')
    }
  }
  assert.ok(!used.includes(0)&&!darts.includes(-1),'lost source or interval')
  assert.equal(arcCount,expected.arcs)
  const owner=new Int32Array(2*E).fill(-1)
  for(let i=0;i<W;i++){
    const walk=g.walks[i]
    assert.ok(Array.isArray(walk)&&walk.length>=2)
    for(const h of walk){
      assert.ok(valid(h,2*E)&&owner[h]===-1,'invalid or repeated dart')
      owner[h]=i
    }
  }
  assert.ok(!owner.includes(-1),'missing dart')
  let bridges=0
  for(let i=0;i<E;i++)if(owner[2*i]===owner[2*i+1])bridges++
  assert.equal(bridges,expected.bridges)
  const checked=new Uint8Array(W)
  function match(cell,path){
    const base=30*cell
    const dart=j=>j<0?darts[base+(~j)]^1:darts[base+j]
    const first=dart(path[0]),id=owner[first],walk=g.walks[id]
    assert.ok(!checked[id]&&walk.length===path.length,'incorrect cycle size or reuse')
    checked[id]=1
    const start=walk.indexOf(first)
    for(let i=0;i<path.length;i++)
      assert.equal(walk[(start+i)%walk.length],dart(path[i]),'incorrect turn or winding')
    return id
  }
  const byShell=new Map()
  for(let i=0;i<F;i++){
    const {shell,holes}=g.faces[i]
    assert.ok(i===0?shell===null:valid(shell,W))
    assert.ok(!byShell.has(shell)&&Array.isArray(holes))
    byShell.set(shell,holes)
  }
  const outside=new Set(byShell.get(null))
  assert.ok(outside.size===n&&byShell.get(null).length===n)
  byShell.delete(null)
  for(let cell=0;cell<n;cell++){
    assert.ok(outside.delete(match(cell,exterior)),'wrong exterior component')
    for(const paths of faces){
      const shell=match(cell,paths[0]),holes=byShell.get(shell)
      assert.ok(holes&&holes.length===paths.length-1,'incorrect shell or hole count')
      for(let i=1;i<paths.length;i++)
        assert.ok(holes.includes(match(cell,paths[i])),'wrong immediate host')
      byShell.delete(shell)
    }
  }
  assert.ok(!checked.includes(0)&&!byShell.size)
  return expected
}
