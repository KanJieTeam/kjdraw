import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetworkRegion} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import {auditRegion} from './algebraic-audit-region.mjs'

// Each entry is a complete turn, +1 counterclockwise or -1 clockwise.
// The cell immediately inside a rim inherits precisely its ancestors' turns.
function ring(x,radius,a,b,parent,cuts=[]) {
  const turns=[a,b]
  const winding=turns.map((list,i)=>list.reduce((w,d)=>w+d,parent?.winding[i]??0))
  return {x,radius,turns,winding,parent,cuts}
}

function endpoint(name,phase) {
  if (typeof phase==='number') return {[name]:phase}
  return {[name]:phase.degrees*Math.PI/180,[name+'Degrees']:phase.degrees}
}

// Split one turn at the north pole so every edge has a unique pair of
// endpoints. Both 0 and 2*pi name the right seam, and 90 degrees and
// pi/2 name the north pole. Keep the remaining turns whole.
function requestFor({rings,rules},operation) {
  const operands=rules.map(fillRule=>({fillRule,curves:[]}))
  for (const {x,radius,turns,cuts} of rings) {
    let split=true
    for (const [side,list] of turns.entries()) for (const dir of list) {
      const circle={center:[x,0,0],radius,clockwise:dir<0}
      const {curves}=operands[side]
      if (!split) {
        curves.push(circle)
        continue
      }
      split=false
      const phases=[0,...cuts,Math.PI/2,2*Math.PI]
      for (let i=1;i<phases.length;i++) {
        const a=i===phases.length-1?{degrees:90}:phases[i-1], b=phases[i]
        curves.push({...circle,...endpoint('startAngle',dir>0?a:b),...endpoint('endAngle',dir>0?b:a)})
      }
    }
  }
  return {operation,operands}
}

// Columns are outside both, A alone, B alone, both. A positive change
// towards the center gives a CCW boundary, a negative one a CW hole.
const fill={
  union:        [0,1,1,1],
  intersection: [0,0,0,1],
  difference:   [0,1,0,0],
  xor:          [0,1,1,0],
}
const reverse=path=>path.map(h=>h^1).reverse()
const ascending=(a,b)=>a-b
const compare=(a,b)=>Number(a>b)-Number(a<b)

// Ignore the arbitrary first edge and output order, retaining every turn.
function canonicalLoops(loops) {
  return loops.map(path=>{
    const i=path.indexOf(Math.min(...path))
    return path.slice(i).concat(path.slice(0,i))
  }).sort((a,b)=>a[0]-b[0])
}

// Decode only vertex, edge and face labels. All cuts are rational proxies
// strictly in the first quadrant. Order them by decreasing exact x, even
// when every x would round to the same binary64 value.
function labels(g) {
  const num=1n<<BigInt(Math.max(0,g.exponent)), den=1n<<BigInt(Math.max(0,-g.exponent))
  const points=g.points.map(({x,y,u,v,r,w},id)=>{
    assert.ok(!BigInt(r) || (!BigInt(u) && !BigInt(v)))
    return {id,x:BigInt(x)*num,y:BigInt(y)*num,w:BigInt(w)*den}
  })
  const fixed=(x,y)=>points.find(p=>p.x===x*p.w && p.y===y*p.w).id
  const darts=new Map(), shells=new Map()
  for (const [i,{from,to}] of g.edges.entries()) {
    darts.set(from+','+to,2*i)
    darts.set(to+','+from,2*i+1)
  }
  assert.equal(darts.size,2*g.edges.length)
  for (const [i,{shell}] of g.faces.entries()) {
    if (shell!==null) for (const h of g.walks[shell]) shells.set(h,i)
  }
  return circle=>{
    const x=BigInt(circle.x), r=BigInt(circle.radius)
    const tips=points.filter(p=>p.x>x*p.w && p.y>0n &&
      (p.x-x*p.w)**2n+p.y**2n===(r*p.w)**2n)
      .sort((a,b)=>compare(b.x*a.w,a.x*b.w)).map(p=>p.id)
    assert.equal(tips.length,circle.cuts.length)
    const ids=[fixed(x+r,0n),...tips,fixed(x,r),fixed(x-r,0n)]
    const ccw=ids.map((id,j)=>darts.get(id+','+ids[(j+1)%ids.length]))
    const face=shells.get(ccw[0])
    assert.ok(face>0 && ccw.every(h=>shells.get(h)===face))
    return {tips,ccw,face}
  }
}

// A full turn starts at the left seam. In the partitioned turn each
// first-quadrant arc is one step, then the long arc crosses the left seam.
function addRoutes(routes,turns,ccw) {
  const whole=[ccw.at(-1),...ccw.slice(0,-1)]
  let paths=[...ccw.slice(0,-2).map(h=>[h]),ccw.slice(-2)]
  for (const [side,list] of turns.entries()) for (const dir of list) {
    for (const path of paths) routes[side].push(dir>0?path:reverse(path))
    paths=[whole]
  }
}

function expected({rings,rules,pinched},operation,g) {
  const inside=(w,i)=>rules[i]==='nonzero'?Number(w!==0):Math.abs(w)%2
  const paint=([a,b])=>fill[operation][inside(a,0)+2*inside(b,1)]
  const identify=labels(g), windings=[[0,0]], loops=[], joins=[], moving=[]
  const routes=[[],[]], rims=[]
  let orbits=0
  for (const ring of rings) {
    const {tips,ccw,face}=identify(ring)
    assert.equal(windings[face],undefined)
    windings[face]=ring.winding
    moving.push(...tips)
    rims.push({face,ccw})
    addRoutes(routes,ring.turns,ccw)
    const dir=paint(ring.winding)-paint(ring.parent?.winding??[0,0])
    if (!dir) continue
    loops.push(dir>0?ccw:reverse(ccw))
    // At a common internal tangency each filled band is one left-face
    // orbit, including its pinched hole. External kisses keep disks apart.
    if (!pinched || dir>0) orbits++
    for (const [j,id] of tips.entries()) {
      const [incoming,outgoing]=dir>0?[ccw[j],ccw[j+1]]:[ccw[j+1]^1,ccw[j]^1]
      joins.push({id,incoming,outgoing})
    }
  }
  const filledFaces=windings.flatMap((w,i)=>paint(w)?[i]:[])
  const proof={
    windings,filledFaces,boundary:loops.flat().sort(ascending),orbits,
    joins:joins.sort((a,b)=>a.id-b.id),boundaryUpper:{mantissa:'0',exponent:0},
  }
  return {routes:routes.flat().map((path,source)=>({source,path})),rims,
    moving:moving.sort(ascending),loops,proof}
}

function row(count,step) {
  // Under nonzero/evenodd the first two disks are A only, the next
  // two are in both. Every operation thus selects an adjacent pair.
  const turns=[
    [[-1],[]], [[-1,-1],[1,-1]], [[1],[-1]], [[1,1],[-1]],
    [[],[1]], [[1,-1],[]], [[-1,1,-1],[1,1]], [[],[-1,-1]],
  ]
  return Array.from({length:count},(_,i)=>ring(step*i,1,...turns[i%turns.length]))
}

function layers(n,pinched) {
  const rings=[]
  for (let i=0;i<n;i++) {
    const a=[i<n/2?1:-1], b=i%3===1?[i%2?-1:1]:[]
    rings.push(ring(pinched?i:0,n-i,a,b,rings.at(-1)))
  }
  return rings
}

function dense() {
  // The binary64 field for 69 degrees precedes the degree phase as a
  // radian turn. The two cuts are distinct despite identical SDK radians.
  const angle=69*Math.PI/180
  assert.ok(120n*BigInt(angle*2**52)<23n*BigInt(2*Math.PI*2**52))
  const cuts=[...Array.from({length:48},(_,i)=>(i+1)*2**-128),angle,{degrees:69}]
  // Three nested circles and one exterior disk all meet at (5,0).
  // The cancelled rim contributes moving vertices but never any joins.
  const outer=ring(0,5,[-1,-1],[],null,cuts)
  const hole=ring(2,3,[],[1,1,-1],outer,cuts)
  const cancelled=ring(4,1,[1,-1],[],hole,cuts)
  return [outer,hole,cancelled,ring(6,1,[],[-1],null,cuts)]
}

// A sorted face list and matching CCW loops of the correct cardinality
// still describe the wrong region when one selected disk is exchanged.
function exchangeDisk(bad,{rims}) {
  const ids=bad.filledFaces
  const spare=rims.findLast(r=>!ids.includes(r.face))
  ids[ids.length-1]=spare.face
  ids.sort(ascending)
  bad.loops=rims.filter(r=>ids.includes(r.face)).map(r=>r.ccw)
  return /face selection/
}

// Concatenate at the common point. At an external kiss this joins two
// orbits. At the internal pinch it violates simplicity in a single orbit.
function spliceAtTouch(bad,{loops},pinched) {
  const [a,b,...rest]=loops
  const next=pinched?b:[b.at(-1),...b.slice(0,-1)]
  const start=h=>bad.network.edges[h>>1][h&1?'to':'from']
  assert.equal(start(a[0]),start(next[0]))
  bad.loops=[a.concat(next),...rest]
  return pinched?/non-simple/:/orbit/
}

function flipLayer(bad) {
  const last=bad.loops.length-1
  bad.loops[last]=reverse(bad.loops[last])
  return /oriented boundary/
}

function damagePartition(bad,{rims}) {
  const {network:g}=bad
  const [,hole,cancelled]=rims
  if (bad.operation==='union') {
    // Add the completely cancelled circle as a closed, unused boundary.
    bad.loops.push(cancelled.ccw)
    return /oriented boundary/
  }
  if (bad.operation==='intersection') {
    // Keep the entire directed edge set but transpose two tiny steps.
    const path=hole.ccw.slice()
    path.splice(32,2,hole.ccw[33],hole.ccw[32])
    bad.loops=[path]
    return /disconnected/
  }
  if (bad.operation==='difference') {
    // Drop both opposing whole-circle uses on one step of the hole.
    // This preserves the net jump, the loops and the face list.
    const edge=g.edges[hole.ccw[32]>>1]
    assert.equal(edge.uses.length,3)
    edge.uses=edge.uses.filter(u=>'startAngle' in g.sources[u.source])
    assert.equal(edge.uses.length,1)
    return /coincident use/
  }
  const tip=g.angleBounds.findLast(({source})=>{
    const s=g.sources[source]
    return s.startAngle===s.endAngle
  })
  assert.notEqual(tip.start,tip.end)
  tip.end=tip.start
  return /angular proxy error/
}

const parity=['evenodd','nonzero'], signed=['nonzero','evenodd']
const families=[
  {name:'64 disjoint disks',rings:row(64,3),rules:parity,components:64,contacts:0,damage:exchangeDisk},
  {name:'48 externally tangent disks',rings:row(48,2),rules:signed,components:1,contacts:47,damage:spliceAtTouch},
  {name:'40 concentric layers',rings:layers(40,false),rules:parity,components:40,contacts:0,damage:flipLayer},
  {name:'40 internally tangent layers',rings:layers(40,true),rules:parity,components:1,
    contacts:40*39/2,pinched:true,damage:spliceAtTouch},
  {name:'200 moving partitions at a shared tangency',rings:dense(),rules:signed,components:1,
    contacts:6,pinched:true,damage:damagePartition},
]

for (const family of families) for (const operation of Object.keys(fill)) {
  test('region pressure / '+family.name+' / '+operation,async()=>{
    const request=requestFor(family,operation)
    const result=await computeAlgebraicNetworkRegion(request)
    const model=expected(family,operation,result.network)
    const {routes,moving,loops,proof}=model
    const {network,...actual}=auditRegion(request,result)
    assert.deepEqual(actual,proof)
    assert.deepEqual(network.correspondence.routes,routes)
    assert.equal(network.uses,routes.reduce((n,r)=>n+r.path.length,0))
    assert.equal(network.topology.faces,family.rings.length+1)
    assert.equal(network.topology.components,family.components)
    assert.equal(network.contacts,family.contacts)
    assert.equal(network.tangencies,family.contacts)
    assert.deepEqual(network.correspondence.vertices.map(v=>v.id),moving)
    assert.equal(BigInt(network.correspondence.upper.mantissa)>0n,moving.length>0)
    assert.deepEqual(canonicalLoops(result.loops),canonicalLoops(loops))
    assert.deepEqual(result.filledFaces,proof.filledFaces)
    const bad=structuredClone(result)
    const reason=family.damage(bad,model,family.pinched)
    assert.throws(()=>auditRegion(request,bad),reason,family.damage.name)
  })
}
