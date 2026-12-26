import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// The two bounded faces share a circular chain. Count rim atoms on
// the left and right of that chain when traversed CCW, ignoring spurs.
// Columns: case, link source, spans, left rim, right rim, vertices, components.
const cases=[
  [15,0,1,1,4,11,1],
  [26,3,1,1,8,16,2],
  [206,6,3,2,3,17,2],
  [315,3,2,3,4,10,1],
  [438,2,1,2,5,11,1]
]
const fixtures=new Map(Array.from(mixedAngleCases(439),({id,raw})=>[id,raw]))

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

// Lift every finite binary64 value to units of 2^-1074. This permits
// exact cross and dot products without assuming a construction grid.
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}

function checkRotation({edges,walks},{points,bulges},labels) {
  const coords=points.map(p=>p.map(units)),q=units(1)
  const rays=[],fans=points.map(()=>[])
  const at=h=>edges[h>>1][h%2?'to':'from']
  // The outgoing direction is the chord rotated by -2 atan(k).
  for (let h=0;h<2*edges.length;h++) {
    const [x,y]=coords[at(h)],[u,v]=coords[at(h^1)]
    const p=units(h%2?-bulges[h>>1]:bulges[h>>1])
    const c=q*q-p*p,s=2n*p*q
    rays.push([c*(u-x)+s*(v-y),c*(v-y)-s*(u-x)])
    fans[at(h)].push(h)
  }
  const det=(h,j)=>rays[h][0]*rays[j][1]-rays[h][1]*rays[j][0]
  const dot=(h,j)=>rays[h][0]*rays[j][0]+rays[h][1]*rays[j][1]
  // Here each non-leaf is a smooth join or a transverse crossing of
  // two smooth strands. In the latter case every CCW gap is below pi.
  for (const walk of walks) for (const [i,h] of walk.entries()) {
    const next=walk.at(i-1)^1,fan=fans[at(h)]
    assert.ok(fan.includes(next))
    if (fan.length===1) continue
    const opposite=fan.filter(j=>det(h,j)===0n && dot(h,j)<0n)
    assert.equal(opposite.length,1)
    assert.equal(labels[opposite[0]],-labels[h])
    if (fan.length===2) assert.equal(next,opposite[0])
    else {
      assert.equal(fan.length,4)
      assert.ok(det(h,next)>0n)
    }
  }
  return det
}

function checkLink(graph,proof,source,clockwise,spans,left,right) {
  const {edges,faces,walks}=graph,{candidate,path,labels}=proof
  const det=checkRotation(graph,candidate,labels)
  const shells=faces.filter(f=>f.shell!==null)
  assert.equal(shells.length,2)
  assert.ok(shells.every(f=>!f.holes.length))
  const [a,b]=shells.map(f=>walks[f.shell])
  const link=a.filter(h=>b.includes(h^1))
  assert.equal(link.length,spans)
  const ccw=h=>(h%2?-1:1)*candidate.bulges[h>>1]>0
  for (const h of link) {
    const use=edges[h>>1].uses.find(u=>u.source===source)
    assert.ok(use)
    assert.ok(ccw(2*(h>>1)+Number(use.reverse!==clockwise)))
    assert.equal(ccw(h),ccw(link[0]))
  }
  const outside=new Set(faces.find(f=>f.shell===null).holes.flatMap(i=>walks[i]))
  const rim=walk=>walk.filter(h=>outside.has(h^1))
  const [l,r]=(ccw(link[0])?[a,b]:[b,a]).map(rim)
  assert.deepEqual([l.length,r.length],[left,right])
  assert.ok([...l,...r].every(ccw))
  assert.deepEqual(new Set([...l,...r].map(h=>h>>1)),new Set(path.map(h=>h>>1)))

  // Both ends leave the CCW rim to its left. At interior vertices
  // the two outgoing link rays must be opposite, even across a seam.
  const at=h=>edges[h>>1][h%2?'to':'from']
  const ring=new Map([...l,...r].map(h=>[at(h),h]))
  const chain=link.flatMap(h=>[h,h^1])
  const ends=chain.filter(h=>ring.has(at(h)))
  assert.equal(new Set(ends.map(at)).size,2)
  assert.equal(ends.length,2)
  for (const h of ends) assert.ok(det(ring.get(at(h)),h)>0n)
  for (const h of chain) if (!ring.has(at(h))) {
    assert.ok(chain.some(j=>at(j)===at(h) && labels[j]===-labels[h]))
  }
  return link.map(h=>h>>1)
}

for (const [index,source,spans,left,right,vertices,components] of cases) {
  for (const reverse of index===206?[false,true]:[false]) {
    test(`mixed angle ${index} retains a ${spans}-arc link${reverse?' (reversed)':''}`,async()=>{
      const rows=fixtures.get('angle/random/'+index)
      const raw=reverse?rows.toReversed().map(flip):rows
      const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
        {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
      const proof=auditSweep(raw,graph)
      const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
      const edges=vertices+2-components
      assert.equal(proof.result.status,'constructed')
      assert.equal(proof.result.size,left+right)
      assert.deepEqual(proof.result.topology,{
        vertices,edges,halfEdges:2*edges,walks:2+components,faces:3,components
      })
      const src=reverse?rows.length-1-source:source
      const link=checkLink(graph,proof,src,raw[src].clockwise,spans,left,right)
      assert.deepEqual(replay(proof),proof)

      // One ULP away from zero keeps the turn sign but breaks a join.
      const damaged=structuredClone(proof),i=link[spans>>1]
      const bits=new DataView(new ArrayBuffer(8))
      bits.setFloat64(0,damaged.candidate.bulges[i])
      bits.setBigUint64(0,bits.getBigUint64(0)+1n)
      damaged.candidate.bulges[i]=bits.getFloat64(0)
      assert.throws(()=>replay(damaged),/tangent label mismatch after/)

      if (index!==26) return
      // Move the isolated segment across the arc midpoint, one signed
      // sagitta from the chord midpoint. All tangent classes survive.
      const crossed=structuredClone(proof)
      const {points,bulges}=crossed.candidate
      const j=graph.edges.findIndex(e=>e.uses.some(u=>u.source===2))
      assert.ok(j>=0)
      const [x,y]=points[graph.edges[i].from],[u,v]=points[graph.edges[i].to]
      const normal=t=>[(x+u+t*bulges[i]*(v-y))/2,(y+v-t*bulges[i]*(u-x))/2]
      points[graph.edges[j].from]=normal(0.75)
      points[graph.edges[j].to]=normal(1.25)
      checkRotation(graph,crossed.candidate,crossed.labels)
      assert.throws(()=>replay(crossed),error=>{
        assert.match(error.message,/rounded non-vertex contact/)
        assert.deepEqual(new Set(error.witness.edges),new Set([i,j]))
        return true
      })
    })
  }
}
