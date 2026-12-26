import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'

// Each row runs left to right. Rows are listed bottom to top wherever
// their x intervals overlap, so a vertical cut needs only interval tests.
function drawing() {
  const rows=[], paths={}
  const span=(x,y,k,u,v=y)=>2*(rows.push([x,y,k,u,v])-1)
  function stick(name,x,y) {
    const h=span(x-1,y,0,x+1)
    paths[name]=[h,h^1]
  }
  function loop(name,low,high) {
    paths[name]=[low,high^1]
    paths[name+'Out']=[low^1,high]
  }

  stick('free',-2,-32)
  const floor=span(-30,0,1,30)
  stick('gap',2,-25)

  // Four arcs and a diameter between the same two vertices have midpoints
  // at y = -20, -10, 0, 10, 20. Each of the four cells owns at least one hole.
  const a=span(-20,0,1,20)
  // Two radius-3 siblings fit below -10 and inside the radius-20 disk
  // since sqrt(5^2 + 15^2) + 3 < 20. Only the west one has another rim.
  const west=span(-8,-15,1,-2)
  const inner=span(-7,-15,1,-3)
  stick('westTwig',-5,-15)
  loop('inner',inner,span(-7,-15,-1,-3))
  loop('west',west,span(-8,-15,-1,-2))
  const east=span(2,-15,1,8)
  stick('eastTwig',5,-15)
  loop('east',east,span(2,-15,-1,8))
  const b=span(-20,0,.5,20)

  // Opposite caps of x^2+y^2=25 use the same circular support. The
  // diameter separates the two components without meeting either arc.
  const south=span(-4,-3,.5,4)
  stick('southTwig',0,-4)
  loop('south',south,span(-4,-3,0,4))
  const c=span(-20,0,0,20)
  const north=span(-4,3,0,4)
  stick('northTwig',0,4)
  loop('north',north,span(-4,3,-.5,4))
  const d=span(-20,0,-.5,20)

  // Start the tree at its horizontal stem. After a quarter turn all
  // components then have vertical seed edges. The free and gap sticks
  // force cuts through opposite sides of the fork.
  const stem=span(0,15,0,3)
  const lo=span(-3,13,0,0,15), hi=span(-3,17,0,0,15)
  paths.fork=[lo,hi^1,hi,stem,stem^1,lo^1]
  const e=span(-20,0,-1,20)
  paths.fanOut=[a^1,e]
  paths.bottom=[a,b^1]
  paths.lower=[b,c^1]
  paths.upper=[c,d^1]
  paths.top=[d,e^1]
  loop('frame',floor,span(-30,0,-1,30))

  // Each bounded face is named after its shell. Values are the exterior
  // walks it owns, including trees which bound no cell of their own.
  const holes={
    sky:['frameOut','free'], frame:['fanOut','gap'],
    bottom:['westOut','eastOut'], lower:['southOut'], upper:['northOut'], top:['fork'],
    west:['innerOut'], inner:['westTwig'], east:['eastTwig'],
    south:['southTwig'], north:['northTwig'],
  }
  return {rows,paths,holes}
}

function fixture(turn,relabel) {
  const {rows,paths,holes}=drawing()
  const raw=rows.map(([x,y,k,u,v])=>turn?[-y,x,k,-v,u]:[x,y,k,u,v])
  if (relabel) raw.reverse()
  const sources=raw.map(([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge}))
  const g={schema:'kjdraw.algebraic-network.v1',exponent:0,sources,
    points:[],edges:[],walks:[],faces:[]}
  const ids=new Map(), forward=[]
  function vertex(x,y) {
    const key=[x,y].join()
    if (!ids.has(key)) ids.set(key,g.points.push({
      x:String(x),y:String(y),w:'1',u:'0',v:'0',r:'0',
    })-1)
    return ids.get(key)
  }

  // Change component discovery order independently of source order.
  // The parity of forward[i] records the stored direction of row i.
  const order=rows.map((_,i)=>i)
  if (relabel) order.push(...order.splice(0,order.length/2))
  for (const i of order) {
    const source=relabel?rows.length-1-i:i
    const [x,y,,u,v]=raw[source], reverse=relabel && i%3!==0
    const a=vertex(x,y), b=vertex(u,v)
    forward[i]=2*g.edges.length+Number(reverse)
    g.edges.push({from:reverse?b:a,to:reverse?a:b,uses:[{source,reverse}]})
  }
  const ordered=list=>relabel?list.reverse():list
  const walk={}, names=ordered(Object.keys(paths))
  for (const name of names) {
    const cycle=paths[name].map(h=>forward[h>>1]^(h&1))
    if (relabel) cycle.push(cycle.shift())
    walk[name]=g.walks.push(cycle)-1
  }
  for (const name of ['sky',...ordered(Object.keys(holes).filter(w=>w!=='sky'))]) {
    g.faces.push({shell:name==='sky'?null:walk[name],holes:ordered(holes[name].map(w=>walk[w]))})
  }

  // Every component here exposes all its vertices on its exterior walk.
  // A divider may introduce the fan's vertices before either outer arc.
  const first=name=>Math.min(...g.walks[walk[name]].map(h=>{
    const {from,to}=g.edges[h>>1]
    return h&1?to:from
  }))
  const exterior=Object.values(holes).flat().sort((a,b)=>first(a)-first(b)).map(w=>walk[w])
  function before({axis,numerator,denominator}) {
    assert.equal(axis,turn?'y':'x')
    const n=BigInt(numerator), w=BigInt(denominator), hits=[]
    assert.ok(w>0n)
    for (const [i,[lo,,,hi]] of rows.entries()) {
      const left=BigInt(lo)*w, right=BigInt(hi)*w
      assert.ok(n!==left && n!==right,'a cut cannot pass through a vertex')
      if (left<n && n<right) hits.push(forward[i]^1)
    }
    assert.ok(hits.length,'empty section')
    // +x after a quarter turn is the old -y. Visit the same intervals
    // in reverse order and enter each edge from its opposite side.
    return turn?hits.reverse().map(h=>h^1):hits
  }
  return {raw,g,exterior,before,names}
}

function check({raw,g,exterior,before}) {
  const {topology,sections}=auditNetwork(raw,g)
  assert.deepEqual(topology,{vertices:30,edges:26,halfEdges:52,walks:24,faces:11,components:14})
  assert.deepEqual(sections.exterior,exterior)
  const crossed=new Set()
  for (const section of sections.witnesses) {
    const expected=before(section)
    assert.deepEqual(section.before,expected)
    for (const h of expected) crossed.add(h>>1)
  }
  assert.equal(crossed.size,26,'the sections together cross every edge')
}

test('nested siblings, shared-support caps and trees have exact exterior walks and cut order',()=>{
  for (const turn of [false,true]) for (const relabel of [false,true]) check(fixture(turn,relabel))
})

test('cycling four shells with identical vertices is valid only with their own holes',()=>{
  const mesh=fixture(false,true)
  const {raw,g,names}=mesh
  const cells=['bottom','lower','upper','top'].map(name=>g.faces.find(f=>names[f.shell]===name))
  const rotated=cells.slice(1).concat(cells[0])
  const shells=rotated.map(f=>f.shell), holes=rotated.map(f=>f.holes)
  cells.forEach((face,i)=>{face.shell=shells[i]})
  assert.throws(()=>auditNetwork(raw,g),/incorrect face ownership/)
  cells.forEach((face,i)=>{face.holes=holes[i]})
  check(mesh)
})

test('every exchange of exterior walks between different owners fails the geometric check',()=>{
  const mesh=fixture(true,true)
  check(mesh)
  const {raw,g,names}=mesh
  const slots=g.faces.flatMap(({holes},face)=>holes.map((id,index)=>({face,index,id})))
  let swaps=0
  for (const [i,a] of slots.entries()) for (const b of slots.slice(0,i)) {
    if (a.face===b.face) continue
    // Keep all shells, walks, per-face hole counts and even the exact
    // set of exterior walks. Only the two owner assignments change.
    const faces=structuredClone(g.faces)
    faces[a.face].holes[a.index]=b.id
    faces[b.face].holes[b.index]=a.id
    assert.throws(()=>auditNetwork(raw,{...g,faces}),/incorrect face ownership/,
      names[a.id]+' exchanged with '+names[b.id])
    swaps++
  }
  assert.equal(swaps,88) // C(14,2) minus three same-owner permutations
})
