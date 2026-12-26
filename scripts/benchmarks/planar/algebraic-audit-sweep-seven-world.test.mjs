import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline} from './algebraic-audit-recovery.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'
import {separated as strands,separatedGrid as grid} from './algebraic-audit-sweep-specimens.mjs'

const id='angle/random/479'
const {raw:rows}=Array.from(mixedAngleCases(480)).find(c=>c.id===id)
const topology={vertices:26,edges:32,halfEdges:64,walks:10,faces:9,components:2}

// Offline fit. Rotate consecutive primitive chord directions by
// ((512 + i p_j)(512 + i p_next))^2 up to positive scale. Use a reduced
// integer basis for the 16 closure equations on 23 core lengths, then
// extend the tips. The grid step is one x ulp near x = -100,000,000.
const origin=[-100_000_000,-1_000_000],scale=2**26
function construct(graph) {
  const points=grid.map(v=>v.map((n,j)=>{
    const x=origin[j]+n/scale
    assert.equal((x-origin[j])*scale,n)
    return x
  }))
  assert.equal(new Set(points.map(p=>p.join())).size,topology.vertices)
  const half=new Map()
  for (const [i,{from,to}] of graph.edges.entries()) {
    half.set([from,to].join(),2*i)
    half.set([to,from].join(),2*i+1)
  }
  assert.equal(half.size,topology.halfEdges)

  // Derive signed labels from strand incidence. Independently verify
  // the forward rays D (512 +/- i p)^2 across each join and the seam.
  const labels=Array.from({length:topology.halfEdges},(_,h)=>h+1),bulges=[]
  const paths=strands.map(([vs,turns])=>{
    assert.equal(vs.length,turns.length+1)
    const rays=[]
    const path=turns.map((p,j)=>{
      const a=vs[j],b=vs[j+1],h=half.get([a,b].join())
      assert.ok(Number.isInteger(h) && bulges[h>>1]===undefined)
      bulges[h>>1]=(h%2?-p:p)/512 || 0
      const [x,y]=grid[b].map((n,i)=>BigInt(n)-BigInt(grid[a][i]))
      const c=512n**2n-BigInt(p)**2n,s=1024n*BigInt(p)
      rays.push([[c*x+s*y,c*y-s*x],[c*x-s*y,c*y+s*x]])
      return h
    })
    for (let i=vs[0]===vs.at(-1)?0:1;i<path.length;i++) {
      const [x,y]=rays.at(i-1)[1],[u,v]=rays[i][0]
      assert.equal(x*v,y*u)
      assert.ok(x*u+y*v>0n)
      const a=path.at(i-1)^1,b=path[i]
      labels[Math.max(a,b)]=-Math.min(a,b)-1
    }
    return path
  })
  assert.equal(bulges.filter(Number.isFinite).length,topology.edges)
  return {candidate:{points,bulges},labels,path:paths[0]}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

for (const reverse of [false,true]) {
  test(`${id} seven-arc ring at world coordinates, reversed ${reverse}`,async()=>{
    const raw=reverse?rows.toReversed().map(flip):rows
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
    const prior=verifyRecoveryBase(raw,graph,network,base)
    const {candidate,labels,path}=construct(graph)
    assert.deepEqual(base.points[16],base.points[17])
    assert.notDeepEqual(candidate.points[16],candidate.points[17])
    const json=p=>JSON.parse(JSON.stringify(p))
    function certify(image) {
      const drift=recoveryDrift(graph,base,image,prior.upper)
      const result={status:'constructed',size:7,topology,drift}
      const proof={base,labels,path,bound:null,candidate:image,result}
      assert.deepEqual(replaySweep(raw,graph,json(proof)),proof)
      return proof
    }
    const proof=certify(candidate)
    const {mantissa,exponent}=proof.result.drift.upper
    assert.ok(BigInt(mantissa)<(2n<<BigInt(-exponent)))
    const band=bracketHausdorff(raw,graph,proof)
    assert.deepEqual(replayHausdorff(raw,graph,json(proof),json(band)),band)
    const {lower,upper}=band
    assert.ok(8n*BigInt(lower.mantissa)>(7n<<BigInt(-lower.exponent)))
    assert.ok(20n*BigInt(upper.mantissa)<(23n<<BigInt(-upper.exponent)))

    // One world x ulp at either tip leaves the embedding intact but
    // breaks the tangent at the neighboring join. Recompute drift.
    for (const tip of [16,17]) {
      const bent=structuredClone(candidate)
      bent.points[tip][0]+=1/scale
      assert.deepEqual(auditRoundedEmbedding(graph,bent).topology,topology)
      assert.throws(()=>certify(bent),/tangent label mismatch after/)
    }
  })
}
