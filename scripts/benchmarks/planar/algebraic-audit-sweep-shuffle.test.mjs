import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

const inputs=new Map(Array.from(mixedAngleCases(434),({id,raw})=>[id,raw]))
const cases=[
  // A split open arc, a ring with two tips and a cap with four tips.
  {id:348,size:3,vertices:3+5+7,edges:2+5+7,components:3,walks:[4,5,5,5,9],
    orders:[[3,1,5,0,2,4],[2,4,0,5,3,1],[5,0,4,2,1,3]]},
  // Nine ring atoms, three straight atoms and three other arcs split
  // into 2, 2 and 4 atoms. The coincident semicircles add uses only.
  {id:433,size:9,vertices:18,edges:9+3+2+2+4,components:1,walks:[2,5,15,18],
    orders:[[7,3,6,1,5,9,4,10,8,2,0],[9,8,5,0,10,3,2,6,1,7,4],[4,2,0,8,3,7,6,10,1,5,9]]}
]

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2] || 0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return a.startAngle===undefined?b:{...b,startAngle:a.endAngle,endAngle:a.startAngle}
}

// JSON silently converts -0 to 0. Inspect the entire original certificate.
function checkNumbers(value,path='proof') {
  if (typeof value==='number') {
    assert.ok(Number.isFinite(value),path+' is not finite')
    assert.ok(!Object.is(value,-0),path+' is negative zero')
  } else if (value && typeof value==='object') {
    for (const [key,item] of Object.entries(value)) checkNumbers(item,path+'.'+key)
  }
}

function checkDirections(raw,graph,{bulges}) {
  // Check each use, including overlapping sources traversed in opposite directions.
  for (const [i,{uses}] of graph.edges.entries()) for (const {source,reverse} of uses) {
    const a=raw[source],turn=Array.isArray(a)?Math.sign(a[2]):a.clockwise?-1:1
    assert.equal(Math.sign(bulges[i]),reverse && turn?-turn:turn,`edge ${i}, source ${source}`)
  }
}

for (const {id,size,vertices,edges,components,walks,orders} of cases) {
  const rows=inputs.get('angle/random/'+id)
  const faces=edges-vertices+components+1
  const topology={vertices,edges,halfEdges:2*edges,components,faces,walks:faces-1+components}
  for (const [index,order] of orders.entries()) for (const reverse of [false,true]) {
    test(`mixed angle ${id} shuffle ${index+1} (${reverse?'reversed':'forward'})`,async()=>{
      assert.deepEqual(order.toSorted((a,b)=>a-b),[...rows.keys()])
      // Hold source order fixed within each pair to isolate direction changes.
      const raw=order.map(i=>reverse?flip(rows[i]):rows[i])
      const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
        {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
      const proof=auditSweep(raw,graph)
      assert.equal(proof.result.status,'constructed')
      assert.equal(proof.result.size,size)
      assert.equal(proof.path.length,size)
      assert.deepEqual(proof.result.topology,topology)
      assert.deepEqual(graph.walks.map(w=>w.length).sort((a,b)=>a-b),walks)
      checkNumbers(proof)
      checkDirections(raw,graph,proof.candidate)

      // The ring origin and the first valid placement may change between inputs.
      const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
      assert.deepEqual(replay(proof),proof)
      const back={...proof,path:proof.path.toReversed().map(h=>h^1)}
      assert.deepEqual(replay(back),back)
    })
  }
}
