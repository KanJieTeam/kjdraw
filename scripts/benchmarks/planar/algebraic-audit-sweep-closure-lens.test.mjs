import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'

const {raw:rows}=Array.from(mixedAngleCases(286)).find(c=>c.id==='angle/random/285')
const rims=[[26,25,23,18,15,13,12,9,6,4,2,7,19,22,24],[11,3,5,6,9]]
const copy=x=>JSON.parse(JSON.stringify(x))
const reverse=p=>p.toReversed().map(h=>h^1)
const flip=a=>Array.isArray(a)?[a[3],a[4],-a[2]||0,a[0],a[1]]:
  'startAngle' in a?{...a,startAngle:a.endAngle,endAngle:a.startAngle,clockwise:!a.clockwise}:
  {...a,clockwise:!a.clockwise}

// Find the positive traversal independently of the path selected by the
// solver. The two rings cross at ranks 6 and 9. They bound a two-sided
// face, using opposite directions on the same chord but distinct arcs.
function trace(graph,proof,ids) {
  const path=[]
  let x=1n,y=0n
  for (const [j,a] of ids.entries()) {
    const b=ids[(j+1)%ids.length]
    const matches=graph.edges.flatMap(({from,to},i)=>{
      const k=proof.candidate.bulges[i]
      if (from===a && to===b && k>0) return [2*i]
      if (from===b && to===a && k<0) return [2*i+1]
      return []
    })
    assert.equal(matches.length,1)
    const [h]=matches
    path.push(h)
    const p=BigInt(Math.abs(proof.candidate.bulges[h>>1])*2048)
    ;[x,y]=[2048n*x-p*y,p*x+2048n*y]
  }
  assert.equal(x,0n)
  assert.ok(y>0n)
  for (const [i,h] of path.entries()) assert.equal(proof.labels[h],-proof.labels[path.at(i-1)^1])
  return path
}

for (const backwards of [false,true]) test('two crossing rims and their shared chord, reversed '+backwards,async()=>{
  const raw=backwards?rows.toReversed().map(flip):rows
  const g=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const proof=auditSweep(raw,g),replay=p=>replaySweep(raw,g,copy(p))
  assert.equal(proof.result.status,'constructed')
  assert.deepEqual(proof.result.topology,
    {vertices:28,edges:33,halfEdges:66,walks:7,faces:7,components:1})
  const [large,small]=rims.map(ids=>trace(g,proof,ids))
  for (const ring of [large,small,reverse(large),reverse(small)]) {
    const p={...proof,path:ring,result:{...proof.result,size:ring.length}}
    assert.deepEqual(replay(p),p)
  }
  const h=large[7],k=small[3]
  assert.notEqual(h>>1,k>>1)
  const lens=g.walks.filter(w=>w.length===2)
  assert.equal(lens.length,1)
  assert.deepEqual(new Set(lens[0]),new Set([h,k]))
  for (const [ring,at,other] of [[large,7,k],[small,3,h]]) {
    // A switch of arc preserves endpoint incidence. The tangent and
    // turn conditions must still distinguish the two sides.
    assert.throws(()=>replay({...proof,path:ring.with(at,other^1)}),
      /broken smooth cycle|inconsistent sweep turn/)
    const p=copy(proof),v=Float64Array.of(p.candidate.bulges[ring[at]>>1])
    new BigUint64Array(v.buffer)[0]++
    p.candidate.bulges[ring[at]>>1]=v[0]
    assert.deepEqual(auditRoundedEmbedding(g,p.candidate).topology,proof.result.topology)
    assert.throws(()=>replay(p),/tangent label mismatch after/)
  }
})
