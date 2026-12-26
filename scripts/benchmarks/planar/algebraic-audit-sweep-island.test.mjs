import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {verifyProjectedLabels} from './algebraic-audit-tangent-proof.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const inputs=Array.from(mixedAngleCases(349))
const add=([x,y],[u,v])=>[x+u,y+v]
const mul=([x,y],[u,v],s=1)=>[s*(x*u-y*v),s*(x*v+y*u)]

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

// Vertex ids are the lexicographic ranks of the original exact points.
// Each pair here has a unique edge. Bind the hand-drawn chains in either
// storage direction, independently of source order and the selected path.
function drawing({points,edges}) {
  const candidate={points:new Array(points.length),bulges:new Array(edges.length)}
  function chain(ids,k) {
    for (let j=1;j<ids.length;j++) {
      const a=ids[j-1],b=ids[j]
      const i=edges.findIndex(({from,to})=>from===a && to===b || from===b && to===a)
      assert.ok(i>=0 && candidate.bulges[i]===undefined)
      candidate.bulges[i]=(edges[i].from===a?k:-k)||0
    }
  }
  return {candidate,chain}
}

// Circle of radius 25/8 at (0,25/8). At its bottom the tangent is
// horizontal. The two clockwise chords through the pole meet it vertically.
function ring(points,chain,[pole,right,left,inside,outside],side) {
  points[pole]=[0,0]
  points[right]=[3,4]
  points[left]=[-3,4]
  points[inside]=[side,3/4]
  points[outside]=[side,-3/4]
  chain([left,pole,right],1/2)
  chain([right,left],3/4)
  chain(side<0?[inside,pole,outside]:[outside,pole,inside],-1/2)
}

function capIsland(graph,nested=false) {
  const {candidate,chain}=drawing(graph),{points}=candidate
  ring(points,chain,[8,13,7,9,3],-1)
  points.forEach(([x,y],i)=>{points[i]=[4+x/2,-3+y/2]})
  points[0]=[-3,0]
  points[2]=[-2,-3/4]
  points[4]=[-2,3/4]
  chain([2,0,4],-1/2)

  // Replace the bottom arc by its chord and prolong both ends. The
  // two remaining arcs join smoothly at the apex with a horizontal
  // tangent. A vertical cut has one tip inside and one outside.
  const scale=nested?1/8:1/2,offset=nested?-3/2:3
  for (const [id,x,y] of [[5,-4,0],[10,-3,0],[12,3,0],[14,4,0],[6,0,4],[1,0,5],[11,0,3]])
    points[id]=[4+x*scale,offset+y*scale]
  chain([5,10,12,14],0)
  chain([1,6,11],0)
  chain([10,6,12],-1/2)
  points.forEach(p=>{p[0]+=2**27;p[1]+=11})
  return candidate
}

function linkedIsland(graph) {
  const {candidate,chain}=drawing(graph),{points}=candidate
  ring(points,chain,[3,0,4,1,11],1)
  // Center the five clockwise chords on a downward chord. Adjacent
  // directions differ by -4 atan(1/8), since (8+i)^2 = 63+16i.
  const tail=[11,5,8,12,14,13]
  chain(tail,-1/8)
  for (let i=0;i<5;i++) {
    let d=[0,-1]
    for (let j=0;j<2*Math.abs(2-i);j++) d=mul(d,[63,16*Math.sign(2-i)],1/64)
    points[tail[i+1]]=add(points[tail[i]],d)
  }
  points.forEach(([x,y],i)=>{points[i]=[-3+x/2,7+y/2]})

  // A -> B -> M -> A uses three +1/2 arcs. Only M is smooth.
  // At B the incoming and outgoing tangents are (3,4) and (7,24).
  // Rotate each copy by the connector tangent times the conjugate
  // of the tangent to be continued. This cancels the angle exactly.
  function lens(a,b,m,origin,frame) {
    points[b]=origin
    points[a]=add(origin,mul(frame,[-6,0],1/8192))
    points[m]=add(origin,mul(frame,[-3,4],1/8192))
    chain([a,b,m,a],1/2)
    // Extend unused tangents by short +1/16 arcs. For an incoming
    // extension use the reversed chord, with (16+i)^2 = 255+32i.
    return (root,tip,ray,sign)=>{
      const d=mul(ray,[255*sign,32],1/32768)
      points[tip]=add(points[root],mul(frame,d,1/8192))
      chain(sign>0?[root,tip]:[tip,root],1/16)
    }
  }
  chain([17,10],1/8)
  const left=lens(9,10,6,[-1,15],mul([-63,-16],[7,-24]))
  left(9,2,[3,-4],-1)
  left(10,7,[3,4],1)
  left(9,15,[7,-24],1)
  const right=lens(18,17,16,[3,15],mul([-63,16],[3,-4]))
  right(17,20,[7,24],-1)
  right(18,19,[7,-24],1)
  return candidate
}

for (const [id,draw,vertices,edges,faces,components] of [
  [348,capIsland,15,14,3,3],
  [82,linkedIsland,21,22,4,2]
]) for (const reverse of [false,true]) {
  test(`mixed angle ${id} replays a separate nonsmooth island${reverse?' (reversed)':''}`,async()=>{
    const rows=inputs[id].raw,raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const proof=auditSweep(raw,graph)
    const {base,labels,path}=proof
    assert.equal(path.length,3)
    const topology={vertices,edges,halfEdges:2*edges,walks:5,faces,components}
    const {upper}=verifyRecoveryBase(raw,graph,auditNetwork(raw,graph),base)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    function certificate(candidate) {
      const drift=recoveryDrift(graph,base,candidate,upper)
      const result={status:'constructed',size:3,topology,drift}
      return {base,labels,path,bound:null,candidate,result}
    }
    const candidate=draw(graph),witness=certificate(candidate)
    assert.deepEqual(replay(witness),witness)
    assert.equal(proof.result.status,'constructed')
    assert.deepEqual(replay(proof),proof)

    if (id===348) {
      // Shrink only the cap component into the disk, above its inner
      // spur. The local rays still agree, but the original owner cannot.
      const nested=capIsland(graph,true)
      verifyProjectedLabels(graph,nested,labels)
      assert.throws(()=>replay(certificate(nested)),/incorrect face ownership/)
    }

    // Increase |k| by one ULP at the cap apex or on the connector.
    // Both are powers of two. The embedding still passes on its own.
    const damaged=structuredClone(candidate)
    const [a,b,k]=id===348?[10,6,1/2]:[17,10,1/8]
    const i=graph.edges.findIndex(({from,to})=>from===a && to===b || from===b && to===a)
    assert.equal(Math.abs(damaged.bulges[i]),k)
    damaged.bulges[i]*=1+Number.EPSILON
    assert.deepEqual(auditRoundedEmbedding(graph,damaged).topology,topology)
    assert.throws(()=>replay(certificate(damaged)),/tangent label mismatch after/)
  })
}
