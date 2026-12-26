import assert from 'node:assert/strict'
import {test} from 'node:test'
import {assignVertices} from './algebraic-audit-recovery-matching.mjs'
import {verifyAssignment} from './algebraic-audit-recovery-matching-proof.mjs'

// Explicit binary64 grids for the synthetic centers. Map and string keys
// identify the two signed zeros, including in the union of neighborhoods.
const min=Number.MIN_VALUE,normal=2**-1022,max=Number.MAX_VALUE,gap=2**971
const neighbors=new Map([
  [1,[1-2**-53,1,1+2**-52]],
  [-1,[-1-2**-52,-1,-1+2**-53]],
  [normal,[normal-min,normal,normal+min]],
  [max,[max-gap,max]],
  [-max,[-max,-max+gap]],
  [max-gap,[max-2*gap,max-gap,max]],
])
for (let i=-2;i<=2;i++) neighbors.set(i*min,[(i-1)*min,i*min,(i+1)*min])

const copies=(n,x,y)=>Array.from({length:n},()=>[x,y])
const key=(x,y)=>`${x},${y}`

function check(points,kind) {
  const proof=assignVertices(structuredClone(points))
  assert.equal(proof.kind,kind,JSON.stringify(points))
  const sites=new Set()
  if (kind==='assigned') {
    assert.ok(Array.isArray(proof.points))
    assert.equal(proof.points.length,points.length)
    for (const [i,pair] of proof.points.entries()) {
      assert.ok(Array.isArray(pair) && pair.length===2)
      const [x,y]=points[i],[a,b]=pair
      assert.ok(neighbors.get(x).includes(a) && neighbors.get(y).includes(b),`vertex ${i}`)
      sites.add(key(a,b))
    }
    assert.equal(sites.size,points.length)
  } else {
    const {vertices}=proof
    assert.ok(Array.isArray(vertices))
    assert.equal(new Set(vertices).size,vertices.length)
    for (const i of vertices) {
      assert.ok(Number.isInteger(i) && i>=0 && i<points.length)
      const [x,y]=points[i]
      for (const a of neighbors.get(x)) for (const b of neighbors.get(y)) sites.add(key(a,b))
    }
    assert.ok(sites.size<vertices.length)
  }
  assert.equal(verifyAssignment(points,structuredClone(proof)),true)
  return proof
}

test('nine vertices fit all one-step images of the exact pair (1,-1), ten cannot',()=>{
  check(copies(9,1,-1),'assigned')
  check(copies(10,1,-1),'crowded')
})

test('overlapping columns force a chain of reassignments in either direction',()=>{
  for (const d of [min,-min]) {
    // Reserving one image at each center blocks a full matching. The last
    // nine need all of d, 2d and 3d, forcing the first two triples to -d and 0.
    const points=[...copies(3,0,1),...copies(3,d,1),...copies(9,2*d,1)]
    const proof=check(points,'assigned')
    for (const [x] of proof.points.slice(0,3)) assert.equal(x,-d)
    for (const [x] of proof.points.slice(3,6)) assert.ok(x===0)
    check(points.reverse(),'assigned')
  }
})

test('a full central neighborhood forces all eight initially unique neighbors to move',()=>{
  const axis=[-min,0,min]
  const ring=axis.flatMap(x=>axis.map(y=>[x,y])).filter(([x,y])=>x!==0 || y!==0)
  const points=[...ring,...copies(9,0,0)]
  const proof=check(points,'assigned')
  for (const [x,y] of proof.points.slice(0,ring.length))
    assert.equal(Math.max(Math.abs(x),Math.abs(y)),2*min)
  check([...points,[0,0]],'crowded')
})

test('signed zeros share nine sites and subnormal steps reach zero and the normal boundary',()=>{
  const zeros=Array.from({length:10},(_,i)=>[i&1?-0:0,i&2?0:-0])
  check(zeros.slice(0,9),'assigned')
  check(zeros,'crowded')
  check(copies(9,min,-min),'assigned')
  check(copies(9,normal,min),'assigned')
})

test('one extreme component leaves six finite sites and two leave four',()=>{
  for (const [x,y,n] of [[max,0,6],[1,-max,6],[max,-max,4],[-max,max,4]]) {
    check(copies(n,x,y),'assigned')
    check(copies(n+1,x,y),'crowded')
  }
})

test('a deficient subset spans two centers even with ample space elsewhere',()=>{
  // Six and seven both fit alone, but together have only four columns.
  const points=[[1,1],...copies(6,0,0),...copies(7,min,0)]
  const {vertices}=check(points,'crowded')
  const local=Array.from({length:13},(_,i)=>i+1)
  assert.deepEqual([...vertices].sort((a,b)=>a-b),local)
  const twelve=local.slice(0,-1)
  for (const bad of [[],twelve,[...twelve,0],[...twelve,1],[...twelve,14],
    [...twelve,-1],[...twelve,1.5],[...twelve,'13']]) {
    assert.throws(()=>verifyAssignment(points,{kind:'crowded',vertices:bad}))
  }
})

test('replay rejects collisions, wrong owners, two-step moves and malformed assignments',()=>{
  const points=[[0,0],[-0,0],[1,-1],[max,-max]]
  const a=[-0,0],b=[min,-min],c=[1-2**-53,-1+2**-53],d=[max-gap,-max+gap]
  const replay=images=>verifyAssignment(points,{kind:'assigned',points:images})
  assert.equal(replay([a,b,c,d]),true)
  for (const bad of [
    [a,[0,-0],c,d],[a,b,d,c],[a,[min,-2*min],c,d],
    [a,b,[1-2**-52,-1],d],[a,b,c,[Infinity,-max]],[a,[NaN,0],c,d],
    [a,b,c],[a,b,c,d,[0,min]],[a,b,c,[...d,0]],[a,b,,d],
  ]) assert.throws(()=>replay(bad))
  assert.throws(()=>verifyAssignment(points,{kind:'unknown',points:[a,b,c,d]}))
})

test('exhaust all multisets of up to ten vertices on the four centers nearest (MAX,MAX)',()=>{
  // Bit x+3*y denotes a site x,y steps inward from the corner. Carry
  // every reachable occupancy forward, independently of the matcher.
  const centers=[[max,max],[max-gap,max],[max,max-gap],[max-gap,max-gap]]
  const masks=[0b000_011_011,0b000_111_111,0b011_011_011,0b111_111_111]
  let cases=0
  function visit(points,start,reachable) {
    check(points,reachable.size?'assigned':'crowded')
    cases++
    if (points.length===10) return
    for (let i=start;i<centers.length;i++) {
      const next=new Set()
      for (const used of reachable) for (let bit=1;bit<=256;bit<<=1)
        if (masks[i] & bit & ~used) next.add(used|bit)
      visit([...points,centers[i]],i,next)
    }
  }
  visit([],0,new Set([0]))
  assert.equal(cases,1001) // C(10+4,4), including the empty input
})
