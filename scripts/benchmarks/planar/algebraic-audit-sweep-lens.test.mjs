import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Case, smooth ring size, V, E, components, then [source ids, CCW shell turn]
// for each side. The last two arcs bow to the same side of their common chord.
const cases=[
  [24,9,23,22,3,[[[2],1],[[8],1]]],
  [131,3,12,13,1,[[[0,1,4],1],[[3],0]]],
  [245,5,17,18,3,[[[6],1],[[6],1]]],
  [396,3,13,14,1,[[[1,3,6],-1],[[2],1]]]
]
const fixtures=new Map(Array.from(mixedAngleCases(397),({id,raw})=>[id,raw]))

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2],a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

// Find parallel edges by incidence alone. In particular, the two halves
// of a smooth circle can have identical source lists.
function lens({edges,walks,faces}) {
  const groups=new Map()
  for (const [i,{from,to}] of edges.entries()) {
    const key=[Math.min(from,to),Math.max(from,to)].join()
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push(i)
  }
  const pairs=[...groups.values()].filter(g=>g.length>1)
  assert.equal(pairs.length,1)
  const shells=faces.filter(f=>f.shell!==null && walks[f.shell].length===2)
  assert.equal(shells.length,1)
  assert.deepEqual(shells[0].holes,[])
  const sides=walks[shells[0].shell]
  assert.deepEqual(sides.map(h=>h>>1).sort((a,b)=>a-b),pairs[0])
  const exterior=faces.find(f=>f.shell===null).holes.flatMap(i=>walks[i])
  for (const h of sides) assert.ok(exterior.includes(h^1))
  return sides
}

// Exact outgoing rays, in units derived from 2^-1074. Relative to the
// chord the tangent is rotated by -2 atan(k), even for a semicircle.
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}

const signed=(h,k)=>(h%2?-k:k)||0
function fanAt(v,at,{labels,candidate:{points,bulges}}) {
  const [x,y]=points[v].map(units),q=units(1),rays=[]
  for (const h of labels.keys()) if (at(h)===v) {
    const [u,w]=points[at(h^1)].map(units),p=units(signed(h,bulges[h>>1]))
    const c=q*q-p*p,s=2n*p*q
    rays.push([h,c*(u-x)+s*(w-y),c*(w-y)-s*(u-x)])
  }
  let opposite=0,coincident=0
  for (const [h,a,b] of rays) for (const [j,c,d] of rays) if (h<j) {
    const parallel=a*d===b*c
    assert.equal(parallel,Math.abs(labels[h])===Math.abs(labels[j]))
    if (!parallel) continue
    const opposed=a*c+b*d<0n
    assert.equal(opposed,labels[h]===-labels[j])
    if (opposed) opposite++
    else coincident++
  }
  return [rays.length,opposite,coincident]
}

for (const [id,size,vertices,edges,components,expected] of cases) for (const reverse of [false,true]) {
  test(`mixed angle ${id} preserves both sides of a shared chord${reverse?' (reversed)':''}`,async()=>{
    const rows=fixtures.get('angle/random/'+id)
    const raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const sides=lens(graph),[h,j]=sides
    const at=t=>graph.edges[t>>1][t%2?'to':'from']
    assert.deepEqual([at(h),at(j)],[at(j^1),at(h^1)])
    const proof=auditSweep(raw,graph)
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    const faces=edges-vertices+components+1
    const topology={vertices,edges,halfEdges:2*edges,walks:faces+components-1,faces,components}
    assert.equal(proof?.result.status,'constructed')
    assert.equal(proof.result.size,size)
    assert.deepEqual(proof.result.topology,topology)
    assert.deepEqual(auditRoundedEmbedding(graph,proof.candidate).topology,topology)
    assert.deepEqual(replay(proof),proof)

    const {bulges}=proof.candidate
    const k=t=>signed(t,bulges[t>>1])
    const sources=t=>graph.edges[t>>1].uses.map(({source})=>reverse?raw.length-1-source:source)
      .sort((a,b)=>a-b)
    assert.deepEqual(sides.map(t=>[sources(t),Math.sign(k(t))]).sort((a,b)=>a[0][0]-b[0][0]),expected)
    // Measured along h, the signed sagittas in half-chord units are
    // k(h) and -k(j). A positive shell traverses the rightmost side first.
    assert.ok(k(h)>-k(j))
    const ring=new Set(proof.path.map(at))
    assert.equal(sides.filter(t=>ring.has(at(t))).length,id===245?1:0)
    const fans=sides.map(t=>fanAt(at(t),at,proof)).sort((a,b)=>a[0]-b[0])
    assert.deepEqual(fans,id===245?[[2,1,0],[4,4,2]]:
      id===396?[[3,1,0],[4,2,0]]:[[4,2,0],[4,2,0]])

    // Change only bulges. One ULP towards zero leaves the embedding
    // intact but destroys a continuation at a lens endpoint.
    const damage=values=>({...proof,candidate:{...proof.candidate,bulges:values}})
    for (const t of sides) if (k(t)) {
      const i=t>>1
      const step=delta=>{
        const value=Float64Array.of(bulges[i])
        new BigUint64Array(value.buffer)[0]+=delta
        return damage(bulges.with(i,value[0]))
      }
      const bent=step(-1n)
      assert.deepEqual(auditRoundedEmbedding(graph,bent.candidate).topology,topology)
      assert.throws(()=>replay(bent),/tangent label mismatch after/)

      // At the external tangency, increasing the sweep instead creates
      // a second intersection with the smooth ring beyond the shared tip.
      if (id===245) {
        const grown=step(1n)
        assert.throws(()=>auditRoundedEmbedding(graph,grown.candidate),error=>{
          assert.match(error.message,/rounded non-vertex contact/)
          const pair=error.witness.edges
          assert.ok(pair.includes(i) && proof.path.some(r=>pair.includes(r>>1)))
          return true
        })
        assert.throws(()=>replay(grown),/tangent label mismatch after/)
      }
    }

    // Exchange the two geometric traces in a common chord direction.
    // Only the same-side pair keeps both original turn signs.
    const swapped=damage(bulges.with(h>>1,signed(h,-k(j))).with(j>>1,signed(j,-k(h))))
    assert.throws(()=>auditRoundedEmbedding(graph,swapped.candidate),/invalid left turn/)
    assert.throws(()=>replay(swapped),id===396?/tangent label mismatch after/:/changed sweep direction or type/)

    if (id===396) {
      // Equal signed sagittas collapse the two traces without a sign change.
      const merged=damage(bulges.with(h>>1,signed(h,-k(j))))
      assert.throws(()=>auditRoundedEmbedding(graph,merged.candidate),error=>{
        assert.match(error.message,/rounded edge overlap/)
        assert.deepEqual(new Set(error.witness.edges),new Set([h>>1,j>>1]))
        return true
      })
      assert.throws(()=>replay(merged),/tangent label mismatch after/)
    }
  })
}
