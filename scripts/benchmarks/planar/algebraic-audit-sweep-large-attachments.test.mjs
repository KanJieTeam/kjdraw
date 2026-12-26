import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const cuts=[0,15,30,45,60,69,90,105,120,135,150,180,210,240,270,300,330,360]
const n=17,top=cuts.indexOf(90),bottom=cuts.indexOf(270)

function circle(angles,x=0,radius=4) {
  return angles.slice(1).map((b,i)=>({
    center:[x,0,0],radius,clockwise:false,startAngleDegrees:angles[i],endAngleDegrees:b,
    startAngle:angles[i]*Math.PI/180,endAngle:b*Math.PI/180
  }))
}

// Lift binary64 values before taking differences, without assuming the
// attachment uses the same grid or bulge denominators as the ring.
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}
const dot=([x,y],[u,v])=>x*u+y*v
const det=([x,y],[u,v])=>x*v-y*u

async function check(attachment,shells) {
  const raw=[...circle(cuts),...attachment],clip=Array.isArray(attachment[0])
  const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const {edges,faces,walks,angleBounds}=graph
  const at=h=>edges[h>>1][h%2?'to':'from']
  const sources=raw.map(()=>[])
  for (const [i,{uses}] of edges.entries()) {
    assert.equal(uses.length,1)
    const [{source,reverse}]=uses
    sources[source].push(2*i+Number(reverse))
  }
  for (const [i,path] of sources.entries()) assert.equal(path.length,clip && i===n?3:1)
  const ring=sources.slice(0,n).flat()
  // Check the exact SDK input vertices, including the 360/0 seam.
  // The reconstructed binary64 ring is free to move these vertices.
  for (const [i,x,y] of [[0,4n,0n],[top,0n,4n],[bottom,0n,-4n]]) {
    const a=angleBounds.find(b=>b.source===(i+n-1)%n),b=angleBounds.find(b=>b.source===i)
    assert.ok(a.endExact && b.startExact)
    assert.equal(a.end,b.start)
    assert.equal(b.start,at(ring[i]))
    const p=graph.points[b.start]
    const scale=1n<<BigInt(Math.max(0,graph.exponent))
    const weight=BigInt(p.w)<<BigInt(Math.max(0,-graph.exponent))
    assert.deepEqual([BigInt(p.u),BigInt(p.v)],[0n,0n])
    assert.deepEqual([BigInt(p.x)*scale,BigInt(p.y)*scale],[x*weight,y*weight])
  }
  const outside=faces.find(f=>f.shell===null)
  assert.equal(outside.holes.length,1)
  const bounded=faces.filter(f=>f.shell!==null)
  assert.ok(bounded.every(f=>!f.holes.length))
  assert.deepEqual(bounded.map(f=>walks[f.shell].length).sort((a,b)=>a-b),shells)
  function exposed(path) {
    const boundary=walks[outside.holes[0]]
    assert.equal(boundary.length,path.length)
    assert.deepEqual(new Set(boundary.map(h=>h>>1)),new Set(path.map(h=>h>>1)))
  }

  const proof=auditSweep(raw,graph),count=clip?23:20,f=clip?4:3
  assert.equal(proof.result.status,'constructed')
  assert.equal(proof.result.size,n)
  assert.deepEqual(new Set(proof.path),new Set(ring))
  assert.deepEqual(proof.result.topology,{
    vertices:clip?21:19,edges:count,halfEdges:2*count,walks:f,faces:f,components:1
  })
  const {points,bulges}=proof.candidate,xy=points.map(p=>p.map(units)),q=units(1)
  const turn=h=>units(bulges[h>>1])*(h%2?-1n:1n)
  function ray(h) {
    const [x,y]=xy[at(h)],[u,v]=xy[at(h^1)]
    const p=turn(h),c=q*q-p*p,s=2n*p*q
    return [c*(u-x)+s*(v-y),c*(v-y)-s*(u-x)]
  }
  function smooth(path) {
    assert.equal(new Set(path.map(at)).size,path.length)
    for (const [i,h] of path.entries()) {
      const back=path.at(i-1)^1
      assert.equal(at(back),at(h))
      assert.ok(turn(h)>0n)
      assert.equal(det(ray(back),ray(h)),0n)
      assert.ok(dot(ray(back),ray(h))<0n)
    }
  }
  smooth(ring)
  assert.deepEqual(replaySweep(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  return {sources,ring,at,smooth,turn,ray,exposed}
}

for (const [name,x,radius,shells] of [
  ['external',6,2,[3,17]],['internal',2,2,[3,20]],['enclosing',-2,6,[17,20]]
]) {
  test(`17 degree-tagged arcs replay with an ${name} tangent circle`,async()=>{
    const {sources,ring,at,smooth,ray,exposed}=await check(circle([0,90,180,360],x,radius),shells)
    const other=sources.slice(n).flat()
    smooth(other)
    // The only shared vertex is (4,0). The external circle reaches
    // it at 180 degrees, the other two at the zero-degree seam.
    const joint=other[x===6?2:0]
    assert.deepEqual(other.filter(h=>ring.map(at).includes(at(h))),[joint])
    assert.equal(at(joint),at(ring[0]))
    assert.equal(det(ray(joint),ray(ring[0])),0n)
    assert.ok(dot(ray(joint),ray(ring[0]))*(x===6?-1n:1n)>0n)
    exposed(x===6?ring.concat(other):x===2?ring:other)
  })
}

for (const x of [-6,6]) {
  test(`17 degree-tagged arcs replay both crossings of the ${x<0?'left':'right'} rectangle`,async()=>{
    const rectangle=[[0,-6,0,0,6],[0,6,0,x,6],[x,6,0,x,-6],[x,-6,0,0,-6]]
    // The left semicircle has eight arcs, the right nine. Each bounded
    // half-disk adds one chord, the remaining rectangle adds five lines.
    const {sources,ring,at,turn,ray,exposed}=await check(rectangle,[9,10,x<0?13:14])
    const rest=sources.slice(n+1).flat()
    const starts=[at(rest.at(-1)^1),at(ring[bottom]),at(ring[top])]
    const split=starts.map(v=>sources[n].find(h=>at(h)===v))
    assert.deepEqual(new Set(split),new Set(sources[n]))
    const lines=split.concat(rest)
    for (const [i,h] of lines.entries()) {
      const back=lines.at(i-1)^1
      assert.equal(at(back),at(h))
      assert.equal(turn(h),0n)
      if (i===1 || i===2) {
        assert.equal(det(ray(back),ray(h)),0n)
        assert.ok(dot(ray(back),ray(h))<0n)
        const arc=ring[i===1?bottom:top]
        assert.ok(det(ray(arc),ray(h))*(i===1?1n:-1n)>0n)
      } else assert.equal(dot(ray(back),ray(h)),0n)
    }
    const rim=x<0?ring.slice(bottom).concat(ring.slice(0,top)):ring.slice(top,bottom)
    exposed(rim.concat(split[0],split[2],rest))
  })
}
