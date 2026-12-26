import assert from 'node:assert/strict'
import {test} from 'node:test'
import {denseCircleCase} from './algebraic-dense-circles.mjs'
import {checkDenseNetwork} from './algebraic-dense-network.mjs'
import {checkNetwork} from './algebraic-network-check.mjs'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'

async function run(n) {
  const raw=denseCircleCase(n).request.operands[0].contours
  return [raw,JSON.parse(JSON.stringify(await computeAlgebraicNetwork(raw)))]
}

test('analytic face labels agree with the two orthogonal face sweeps',async()=>{
  for(const n of [2,3,4,7,12]) {
    const [raw,g]=await run(n)
    assert.equal(checkNetwork(raw,g).components,1)
    assert.equal(checkDenseNetwork(n,g).boundedFaces,n*(n-1)+1)
  }
})

test('negative controls cover geometry, source multiplicity, half-edges, traversal and faces',async()=>{
  const [,g]=await run(7)
  checkDenseNetwork(7,g)
  for(const mutate of [
    h=>{h.sources[0].radius++},
    h=>{const p=h.points.find(p=>BigInt(p.v));p.v=String(BigInt(p.v)+1n)},
    h=>{h.points[0]=h.points[1]},
    h=>{h.edges[0].uses[0].half=1-h.edges[0].uses[0].half},
    h=>{h.edges[0].uses[0].reverse=!h.edges[0].uses[0].reverse},
    h=>{h.edges[0].uses[0].source=(h.edges[0].uses[0].source+1)%7},
    h=>{h.edges[0].uses.push(h.edges[0].uses[0])},
    h=>{h.edges[0]=h.edges[1]},
    h=>{h.walks[0][0]=h.walks[1][0]},
    h=>{const w=h.walks[0];[w[0],w[1]]=[w[1],w[0]]},
    h=>{h.faces[1].shell=h.faces[2].shell},
    h=>{[h.faces[0].holes[0],h.faces[1].shell]=[h.faces[1].shell,h.faces[0].holes[0]]},
  ]) {
    const fake=structuredClone(g)
    mutate(fake)
    assert.throws(()=>checkDenseNetwork(7,fake))
  }
  // Renumbering directions without changing geometry must still pass.
  const edge=g.edges[0]
  ;[edge.from,edge.to]=[edge.to,edge.from]
  edge.uses[0].reverse=!edge.uses[0].reverse
  g.walks=g.walks.map(w=>w.map(i=>i<2?i^1:i))
  checkDenseNetwork(7,g)
})

test('the 90-circle graph accounts for every directed edge and face',async()=>{
  const [,g]=await run(90)
  assert.deepEqual(checkDenseNetwork(90,g),{arcCrossings:8010,vertices:8190,edges:16200,
    halfEdges:32400,walks:8012,faces:8012,boundedFaces:8011,components:1})
})

test('257 complete circles exceed the network subdivision budget',async()=>{
  await assert.rejects(run(257),e=>
    e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})
