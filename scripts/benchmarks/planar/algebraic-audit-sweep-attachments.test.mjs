import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

function circle(angles,x=0,radius=4) {
  return angles.slice(1).map((b,i)=>({
    center:[x,0,0],radius,clockwise:false,startAngleDegrees:angles[i],endAngleDegrees:b,
    startAngle:angles[i]*Math.PI/180,endAngle:b*Math.PI/180
  }))
}

// Rotate each outgoing chord by -2 atan(k) on a common integer grid.
// Count opposite rays separately for arcs and for the split rectangle side.
function checkJoins(graph,{points,bulges},n,clip) {
  const coords=points.map(p=>p.map(x=>BigInt(x*2**48)))
  const rays=points.map(()=>[])
  function add(a,b,k) {
    const [x,y]=coords[a],[u,v]=coords[b],dx=u-x,dy=v-y
    const p=BigInt(k*256),c=256n**2n-p*p,s=512n*p
    rays[a].push({x:c*dx+s*dy,y:c*dy-s*dx,arc:k!==0})
  }
  for (const [i,{from,to}] of graph.edges.entries()) {
    add(from,to,bulges[i])
    add(to,from,-bulges[i])
  }
  const parallel=(a,b)=>a.x*b.y===a.y*b.x
  const dot=(a,b)=>a.x*b.x+a.y*b.y
  const opposite=(a,b)=>a.arc===b.arc && parallel(a,b) && dot(a,b)<0n
  let contacts=0,corners=0
  for (const group of rays) {
    const [a,b]=group
    if (group.length===4) {
      contacts++
      assert.equal(group.filter(r=>r.arc).length,clip?2:4)
      assert.equal(group.filter(r=>parallel(a,r)).length,clip?2:4)
      for (const r of group) assert.equal(group.filter(t=>opposite(r,t)).length,clip?1:2)
    } else {
      assert.equal(group.length,2)
      if (a.arc || b.arc) assert.ok(opposite(a,b))
      else {
        corners++
        assert.equal(dot(a,b),0n)
      }
    }
  }
  assert.equal(contacts,clip?2:1)
  assert.equal(corners,clip?4:0)
  assert.equal(bulges.filter(Boolean).length,clip?n:n+3)
}

async function check(ring,attachment,outerLength,clip=false) {
  const raw=[...ring,...attachment],n=ring.length
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const proof=auditSweep(raw,graph)
  assert.equal(proof.result.status,'constructed')
  assert.equal(proof.result.size,n)
  const edges=clip?n+6:n+3,faces=clip?4:3
  assert.deepEqual(proof.result.topology,{
    vertices:clip?n+4:n+2,edges,halfEdges:2*edges,walks:faces,faces,components:1
  })
  const outside=graph.faces.find(f=>f.shell===null)
  assert.deepEqual(outside.holes.map(i=>graph.walks[i].length),[outerLength])
  checkJoins(graph,proof.candidate,n,clip)
  assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
}

for (const angles of [[0,60,90,180,270,360],[0,30,60,90,120,150,180,240,270,360]]) {
  const ring=circle(angles),n=ring.length
  test(`${n} arcs touch a three-arc circle at (4,0) in all three nesting orders`,async()=>{
    const triangle=[0,90,180,360]
    await check(ring,circle(triangle,6,2),n+3)
    await check(ring,circle(triangle,2,2),n)
    await check(ring,circle(triangle,-2,6),3)
  })

  test(`${n} arcs cross one rectangle side at (0,±4) with either half inside`,async()=>{
    const left=angles.indexOf(270)-angles.indexOf(90)
    for (const x of [-6,6]) {
      const rectangle=[[0,-6,0,0,6],[0,6,0,x,6],[x,6,0,x,-6],[x,-6,0,0,-6]]
      // Five exposed line segments plus the arcs outside the rectangle.
      await check(ring,rectangle,5+(x>0?left:n-left),true)
    }
  })
}
