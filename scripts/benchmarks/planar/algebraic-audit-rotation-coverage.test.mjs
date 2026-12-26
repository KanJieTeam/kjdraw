import assert from 'node:assert/strict'
import {test} from 'node:test'
import {verifyRotation} from './algebraic-audit-rotation-proof.mjs'

const point=(x,y,w=1)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
const use=(source,reverse=false)=>({source,reverse})
const arcUse=(source,half,reverse=false)=>({source,half,reverse})
const edge=(from,to,...uses)=>({from,to,uses})
const verify=({raw,graph,evidence})=>verifyRotation(raw,graph,evidence)

function reject(sample,mutate) {
  const bad=structuredClone(sample)
  mutate(bad.graph,bad.raw)
  assert.throws(()=>verify(bad),{name:'Error'},String(mutate))
}

function reverseEdges({edges,walks},ids) {
  for (const i of ids) {
    const e=edges[i]
    ;[e.from,e.to]=[e.to,e.from]
    for (const u of e.uses) u.reverse=!u.reverse
  }
  for (const walk of walks) {
    for (const [i,h] of walk.entries()) if (ids.includes(h>>1)) walk[i]=h^1
  }
}

// Two CCW triangles joined by a bridge split at (1,0). Source 3 spans
// both pieces, 4 runs back to the split and 9 reverses all of 3.
// The isolated segment has its own two-step walk.
function bridged() {
  const raw=[
    [0,0,0,-2,1],[-2,1,0,-2,-1],[-2,-1,0,0,0],
    [0,0,0,4,0],[4,0,0,1,0],
    [4,0,0,6,-1],[6,-1,0,6,1],[6,1,0,4,0],
    [2,3,0,2,5],[4,0,0,0,0],
  ]
  const points=[point(0,0),point(-2,1),point(-2,-1),point(1,0),point(4,0),
    point(6,-1),point(6,1),point(2,3),point(2,5)]
  const edges=[
    edge(0,1,use(0)),edge(1,2,use(1)),edge(2,0,use(2)),
    edge(0,3,use(3),use(9,true)),edge(3,4,use(3),use(4,true),use(9,true)),
    edge(4,5,use(5)),edge(5,6,use(6)),edge(6,4,use(7)),edge(7,8,use(8)),
  ]
  const walks=[[0,2,4],[10,12,14],[6,8,15,13,11,9,7,5,3,1],[16,17]]
  return {raw,graph:{exponent:0,points,edges,walks},evidence:{gridExponent:0}}
}

test('empty rotation and disconnected walks count geometric half-edges once',()=>{
  assert.deepEqual(verifyRotation([],{exponent:0,points:[],edges:[],walks:[]},{gridExponent:0}),
    {vertices:0,halfEdges:0,maxDegree:0})
  const sample=bridged(),g=sample.graph
  const expected={vertices:9,halfEdges:18,maxDegree:3}
  assert.deepEqual(verify(sample),expected)
  g.walks=g.walks.map(([first,...rest])=>[...rest,first])
  assert.deepEqual(verify(sample),expected)
  g.walks.reverse()
  assert.deepEqual(verify(sample),expected)
  reverseEdges(g,[0,4,7,8])
  assert.deepEqual(verify(sample),expected)
  g.edges[4].uses.reverse()
  assert.deepEqual(verify(sample),expected)
})

test('coverage requires every half-edge exactly once and valid nonempty walks',()=>{
  const sample=bridged()
  reject(sample,g=>g.walks.pop())
  reject(sample,g=>g.walks[3].push(16,17))
  reject(sample,g=>g.walks[1]=[0,2,4]) // Same total length, different coverage.
  reject(sample,g=>g.walks.push([]))
  reject(sample,g=>g.walks[3][1]='17')
  reject(sample,g=>g.walks[3][1]=18)
})

test('a complete permutation must connect and turn clockwise even across each walk seam',()=>{
  const sample=bridged()
  // Only the last-to-first transitions change. Cutting after 8 leaves
  // two open paths. Cutting after 7 closes both at 0 with the wrong turns.
  reject(sample,g=>g.walks.push(g.walks[2].splice(2)))
  reject(sample,g=>g.walks.push(g.walks[2].splice(7)))
  // Splice the disconnected component into the middle of a complete walk.
  reject(sample,g=>g.walks[2].splice(2,0,...g.walks.pop()))
  reject(sample,g=>g.walks=g.walks.map(w=>w.reverse().map(h=>h^1)))
})

test('all coincident bridge uses must agree in direction despite unequal source lengths',()=>{
  const sample=bridged()
  reject(sample,g=>g.edges[4].uses[1].reverse=false)
  reject(sample,g=>g.edges[4].uses[2].reverse=false)
  reject(sample,g=>g.edges[3].uses[1].source=2)
})

test('interior and exterior bridge excursions cannot trade walks at a circle cut',()=>{
  // The clockwise bulge retraces the upper semicircle. At (sqrt(2),sqrt(2))
  // the CCW fan is [8,2,7,1], so arrival on 0 turns inward and 3 outward.
  const raw=[{center:[0,0,0],radius:2,clockwise:false},[-2,0,-1,2,0],[0,0,0,2,2]]
  const cut={...point(0,0),u:'1',v:'1',r:'2'}
  const points=[point(2,0),point(-2,0),cut,point(0,0),point(2,2)]
  const edges=[
    edge(0,2,arcUse(0,1),use(1,true)),edge(2,1,arcUse(0,1),use(1,true)),
    edge(1,0,arcUse(0,0)),edge(3,2,use(2)),edge(2,4,use(2)),
  ]
  const walks=[[0,7,6,2,4],[1,5,3,8,9]]
  const sample={raw,graph:{exponent:0,points,edges,walks},evidence:{gridExponent:0}}
  const expected={vertices:5,halfEdges:10,maxDegree:4}
  assert.deepEqual(verify(sample),expected)
  reject(sample,g=>g.walks=[[0,8,9,2,4],[1,5,3,7,6]])
  reverseEdges(sample.graph,[0,1,2,3,4])
  assert.deepEqual(verify(sample),expected)
})

// At (2,1) half-edge 0 points west. All five other branches start east.
// The quarter circles have radius 1/2, and the length-5 chords with
// |bulge|=1/2 have radius 25/8. In clockwise order from west the signed
// curvatures are +2, +8/25, 0, -8/25, -2. Each leaf forces a U-turn.
function tangentTree() {
  const raw=[
    [2,1,0,-1,1],[2,1,0,4,1],
    {center:[2,0.5,0],radius:0.5,clockwise:true,startAngle:Math.PI/2,endAngle:0},
    {center:[2,1.5,0],radius:0.5,clockwise:false,startAngle:-Math.PI/2,endAngle:0},
    [2,1,-0.5,5,-3],[2,1,0.5,5,5],
    {center:[2,0.5,0],radius:0.5,clockwise:false,startAngle:0,endAngle:Math.PI/2},
    [5,5,-0.5,2,1],
  ]
  const points=[point(2,1),point(-1,1),point(4,1),point(5,1,2),point(5,3,2),
    point(5,-3),point(5,5)]
  const edges=[
    edge(0,1,use(0)),edge(0,2,use(1)),edge(0,3,arcUse(2,0),arcUse(6,1,true)),
    edge(0,4,arcUse(3,0)),edge(0,5,use(4)),edge(0,6,use(5),use(7,true)),
  ]
  const walks=[[0,1,6,7,10,11,2,3,8,9,4,5]]
  return {raw,graph:{exponent:0,points,edges,walks},evidence:{gridExponent:-1}}
}

test('both signs and magnitudes of curvature order tangent bridge excursions',()=>{
  const sample=tangentTree()
  const expected={vertices:7,halfEdges:12,maxDegree:6}
  assert.deepEqual(verify(sample),expected)
  // Exchange consecutive out-and-back pairs. Coverage and closure survive.
  for (const i of [2,4,6,8]) {
    reject(sample,({walks:[w]})=>w.splice(i,4,w[i+2],w[i+3],w[i],w[i+1]))
  }
  reverseEdges(sample.graph,[1,2,5])
  assert.deepEqual(verify(sample),expected)
})

test('secondary sources must agree at both ends and in signed curvature',()=>{
  const sample=tangentTree()
  reject(sample,g=>g.edges[5].uses[1].reverse=false)
  reject(sample,g=>g.edges[2].uses[1].reverse=false)
  // Opposite curvature sign with the very same eastward tangent at 0.
  reject(sample,g=>g.edges[2].uses[1]=arcUse(3,0))
  // Changing only the radius preserves the two tangent directions.
  reject(sample,(_,raw)=>raw[6].radius=1)
  // Moving the center down leaves direction and curvature at 0 unchanged.
  // The disagreement in direction is visible only on the odd half-edge.
  reject(sample,(_,raw)=>raw[6].center[1]=0)
})
