import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const {raw:rows}=Array.from(mixedAngleCases(97)).find(c=>c.id==='angle/random/96')
const topology={vertices:24,edges:25,halfEdges:50,walks:9,faces:6,components:4}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

// Work in units of 2^-1074 before taking differences. Neither the grid
// nor the phase, scale or translation of the construction is prescribed.
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}
const det=([x,y],[u,v])=>x*v-y*u
const dot=([x,y],[u,v])=>x*u+y*v

// The vertex ids are ranks in the exact input. Each ordered pair here
// identifies a unique half-edge, including after reversing all sources.
function inspect({edges,faces,walks},{candidate,labels,path}) {
  const xy=candidate.points.map(p=>p.map(units)),q=units(1)
  const at=h=>edges[h>>1][h%2?'to':'from']
  const turn=h=>units(candidate.bulges[h>>1])*(h%2?-1n:1n)
  function half(a,b) {
    const ids=edges.flatMap(({from,to},i)=>from===a && to===b?[2*i]:
      from===b && to===a?[2*i+1]:[])
    assert.equal(ids.length,1)
    return ids[0]
  }
  // Outgoing tangent = chord rotated by -2 atan(k), up to positive scale.
  function ray(h) {
    const [x,y]=xy[at(h)],[u,v]=xy[at(h^1)]
    const p=turn(h),c=q*q-p*p,s=2n*p*q
    return [c*(u-x)+s*(v-y),c*(v-y)-s*(u-x)]
  }
  function through(h,j) {
    assert.equal(at(h),at(j))
    assert.equal(det(ray(h),ray(j)),0n)
    assert.ok(dot(ray(h),ray(j))<0n)
    assert.equal(labels[h],-labels[j])
  }
  const cycle=vertices=>vertices.map((v,i)=>half(v,vertices[(i+1)%vertices.length]))
  function ring(vertices) {
    const circuit=cycle(vertices)
    for (const [i,h] of circuit.entries()) {
      assert.ok(turn(h)>0n)
      through(circuit.at(i-1)^1,h)
    }
    return circuit
  }
  const five=ring([14,19,21,18,15]),seven=ring([19,17,15,12,11,0,20])
  assert.ok(path.length===5 || path.length===7)
  assert.deepEqual(new Set(path),new Set(path.length===5?five:seven))
  const wire=[half(14,17),half(17,18),half(18,23)]
  for (const h of wire) assert.equal(turn(h),0n)
  through(wire[0]^1,wire[1])
  through(wire[1]^1,wire[2])
  // Along the wire we enter the five-arc ring, leave the seven-arc
  // ring, then leave the five-arc ring. The two rims cross twice.
  for (const [a,b,c,sign] of [[14,19,17,1],[17,15,18,-1],[18,15,23,-1],
    [19,21,17,1],[15,14,12,-1]]) {
    assert.ok(det(ray(half(a,b)),ray(half(a,c)))*BigInt(sign)>0n)
  }

  const owner=h=>faces.find(f=>f.holes.some(i=>walks[i].includes(h)))
  const inside=owner(half(7,13))
  assert.equal(owner(half(4,5)).shell,null)
  assert.equal(owner(half(6,2)),inside)
  const shell=walks[inside.shell],start=shell.indexOf(half(19,14))
  assert.deepEqual(shell.slice(start).concat(shell.slice(0,start)),cycle([19,14,15,12,1,12,11,0,20]))
  return {five,seven,wire,half}
}

function next(x) {
  const a=Float64Array.of(x)
  new BigUint64Array(a.buffer)[0]++
  return a[0]
}

for (const reverse of [false,true]) {
  test(`mixed angle 96 replays both rings and the full transversal${reverse?' (reversed)':''}`,async()=>{
    const raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const proof=auditSweep(raw,graph)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    assert.equal(proof.result.status,'constructed')
    assert.deepEqual(proof.result.topology,topology)
    const {five,seven,wire,half}=inspect(graph,proof)
    assert.deepEqual(replay(proof),proof)
    for (const path of [five,seven]) {
      const other={...proof,path,result:{...proof.result,size:path.length}}
      assert.deepEqual(replay(other),other)
      // Damage each rim separately, even when it isn't the selected path.
      const bent=structuredClone(proof),i=path[0]>>1
      bent.candidate.bulges[i]=next(bent.candidate.bulges[i])
      assert.throws(()=>replay(bent),/tangent label mismatch after/)
    }

    // Break the last continuation by one ULP transverse to the wire.
    const kink=structuredClone(proof),{points}=kink.candidate
    const axis=points[17][0]===points[18][0]?0:1
    points[23][axis]=next(points[23][axis])
    assert.throws(()=>replay(kink),/tangent label mismatch after/)
    const curved=structuredClone(proof)
    curved.candidate.bulges[wire[1]>>1]=1/8
    assert.throws(()=>replay(curved),/changed sweep direction or type/)

    // Exchange the two isolated arcs in CCW orientation. The unlabelled
    // image is identical, but the two exterior walks have the wrong owners.
    const swapped=structuredClone(proof),image=swapped.candidate
    for (const [a,b] of [[5,13],[4,7]]) {
      image.points[a]=proof.candidate.points[b]
      image.points[b]=proof.candidate.points[a]
    }
    const a=half(5,4)>>1,b=half(13,7)>>1
    const [u,v]=[image.bulges[a],image.bulges[b]]
    image.bulges[a]=Math.sign(u)*Math.abs(v)
    image.bulges[b]=Math.sign(v)*Math.abs(u)
    assert.throws(()=>replay(swapped),/incorrect face ownership/)
  })
}
