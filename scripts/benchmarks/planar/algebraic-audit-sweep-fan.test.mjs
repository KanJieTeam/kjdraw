import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// All centers lie to the left of the common pole (0,0). The two
// quarter arcs force reconstruction even though their tips are exact.
function fan(radii,clockwise) {
  return radii.flatMap(radius=>[[0,90],[90,180],[180,360]].map(pair=>{
    const [a,b]=clockwise?pair.toReversed():pair
    return {center:[-radius,0,0],radius,clockwise,startAngleDegrees:a,endAngleDegrees:b,
      startAngle:a*Math.PI/180,endAngle:b*Math.PI/180}
  }))
}

function checkFan(raw,radii,graph,{candidate,labels,result,bound}) {
  const {edges,walks,faces}=graph,n=radii.length
  assert.equal(result.status,'constructed')
  assert.equal(result.size,3)
  assert.equal(bound,null)
  assert.deepEqual(result.topology,{vertices:2*n+1,edges:3*n,halfEdges:6*n,
    walks:n+1,faces:n+1,components:1})

  // Orient each atom by its input arc. At the shared point all CCW
  // departures have one signed label and all arrivals the opposite.
  const departures=[],arrivals=[]
  const signed=edges.map(({uses},i)=>{
    assert.equal(uses.length,1)
    const {source,reverse}=uses[0]
    const {radius,clockwise,startAngleDegrees:a,endAngleDegrees:b}=raw[source]
    const sign=clockwise===reverse?1:-1
    const h=2*i+Number(sign<0)
    if (Math.min(a,b)===0) departures.push(labels[h])
    if (Math.max(a,b)===360) arrivals.push(labels[h^1])
    assert.equal(candidate.bulges[i],sign*(Math.min(a,b)===90 ? .75 : .5))
    return sign*radius
  })
  assert.ok(departures[0])
  assert.deepEqual(departures,Array(n).fill(departures[0]))
  assert.deepEqual(arrivals,Array(n).fill(-departures[0]))
  const poleRay=labels.indexOf(departures[0])

  // A signed radius identifies the circle and direction independently
  // of edge numbering, cyclic walk start and bounded face numbering.
  const signature=w=>walks[w].map(h=>(h%2?-1:1)*signed[h>>1]).sort((a,b)=>a-b)
  const triple=r=>[r,r,r]
  assert.equal(faces[0].shell,null)
  assert.deepEqual(faces[0].holes.map(signature),[triple(-radii.at(-1))])
  const shells=faces.slice(1).map(({shell,holes})=>{
    assert.deepEqual(holes,[])
    return signature(shell)
  }).sort((a,b)=>a.at(-1)-b.at(-1))
  // Each gap is a single six-arc walk visiting the pole twice.
  assert.deepEqual(shells,radii.map((r,i)=>i?[...triple(-radii[i-1]),...triple(r)]:triple(r)))
  return poleRay
}

for (const radii of [[2,5,9],[1,3,4,8,13]]) {
  test(`one-sided triangleFan preserves signed nesting for ${radii.length} internally tangent circles`,async()=>{
    const forward=fan(radii,false),backward=fan(radii,true)
    // Interleave the circles, starting away from the pole.
    const permuted=[1,2,0].flatMap(j=>radii.map((_,i)=>forward[3*((i+1)%radii.length)+j]))
    for (const raw of [forward,backward.toReversed(),permuted]) {
      const graph=await computeAlgebraicNetwork(structuredClone(raw))
      const proof=JSON.parse(JSON.stringify(auditSweep(raw,graph)))
      const poleRay=checkFan(raw,radii,graph,proof)
      assert.deepEqual(replaySweep(raw,graph,proof),proof)
      const flipped=structuredClone(proof)
      flipped.labels[poleRay]*=-1
      assert.throws(()=>replaySweep(raw,graph,flipped),/tangent label mismatch/)

      // Exchange the two three-arc walks without touching any ray or count.
      const bad=structuredClone(graph)
      const inner=bad.faces.find(f=>f.shell!==null && bad.walks[f.shell].length===3)
      const exterior=bad.faces[0].holes
      const shell=inner.shell
      inner.shell=exterior[0]
      exterior[0]=shell
      assert.throws(()=>replaySweep(raw,bad,proof),/incorrect face ownership/)
    }
  })
}
