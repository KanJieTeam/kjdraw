import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import test from 'node:test'
import {auditRounding,replayRounding,auditRoundingRefusal,verifyRoundingRefusal}
  from './algebraic-audit-round.mjs'
import {verifyBulgeRange} from './algebraic-audit-round-proof.mjs'
import {roundPoint} from './algebraic-audit-round-coordinate.mjs'
import {replay} from './algebraic-audit-replay.mjs'

const names=['degreeCuts','isolation']
const lines=execFileSync(process.execPath,['algebraic-audit-regression.mjs',...names,'--jsonl'],{
  cwd:new URL('.',import.meta.url),encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024,
}).trimEnd().split(/\r?\n/)
const records=lines.map(JSON.parse).filter(r=>r.graph)

test('69 degrees and its unannotated radian value straddle one binary64 rounding cell',()=>{
  // At radius three the vertical segment is x=N/2^51, 2<=y<=3.
  // In the degree case x_tip rounds to its predecessor. With radians
  // only, x_tip is strictly greater than x but rounds onto the segment.
  const N=2420918646050615n,X=Number(N)*2**-51
  for (const clockwise of [false,true]) {
    for (const unit of ['degrees','radians']) {
      const {raw,graph,evidence}=records.find(r=>r.id===unit+'/'+clockwise)
      const id=graph.angleBounds[0][clockwise?'start':'end'],p=graph.points[id]
      assert.equal(evidence.topology.components,unit==='degrees'?1:2)
      const [x,y]=roundPoint(p,graph.exponent)
      assert.ok(y>2 && y<3)
      assert.equal(x,unit==='degrees'?X-2**-52:X)
      // Independently compare the exact rational proxy with the
      // segment and both midpoints, retaining the point denominator.
      assert.equal(BigInt(p.u)*BigInt(p.r),0n)
      const shift=graph.exponent+53,w=BigInt(p.w)<<BigInt(Math.max(-shift,0))
      const offset=(BigInt(p.x)<<BigInt(Math.max(shift,0)))-4n*N*w
      if (unit==='degrees') {
        assert.ok(-3n*w<offset && offset< -w)
        const proof=auditRounding(raw,graph)
        replayRounding(raw,graph,JSON.parse(JSON.stringify(proof)))
      } else {
        assert.ok(0n<offset && offset<w)
        assert.throws(()=>auditRounding(raw,graph),error=>{
          assert.match(error.message,/rounded non-vertex contact/)
          const pair=error.witness.edges.map(i=>graph.edges[i])
          assert.ok(pair.some(e=>e.from===id || e.to===id))
          assert.ok(pair.some(e=>raw[e.uses[0].source][0]===X))
          return true
        })
        const witness=JSON.parse(JSON.stringify(auditRoundingRefusal(raw,graph)))
        assert.equal(witness.fixed,true)
        assert.equal(witness.kind,'crossing')
        assert.deepEqual(witness.interior,witness.atoms.map(a=>a[2]===0))
        verifyRoundingRefusal(raw,graph,witness)
        // A bare contact point is insufficient. The two rounded atoms
        // must also be bound to the original geometry and sweep.
        const forged=structuredClone(witness)
        const i=forged.atoms.findIndex(a=>a[2]!==0)
        forged.atoms[i][2]+=Number.EPSILON
        assert.throws(()=>verifyRoundingRefusal(raw,graph,forged),/bulge rounding/)
        assert.throws(()=>verifyRoundingRefusal(raw,graph,{...witness,fixed:false}),/witness mismatch/)
      }
    }
  }
})

test('the rounding study preserves all exact cases and reports geometric refusals separately',async()=>{
  const a=await replay(lines,names),b=await replay(lines,names,{rounding:true})
  const {rounding,...original}=b
  assert.deepEqual(original,a)
  assert.equal(a.replayed,26)
  assert.deepEqual([rounding.certified,rounding.refused,rounding.inconclusive],[18,8,0])
  assert.deepEqual(rounding.reasons,{'rounded non-vertex contact':6,'bulge underflow':2})
  assert.equal(rounding.localProofs,8)
  assert.match(rounding.sha256,/^[0-9a-f]{64}$/)
  const hit=rounding.examples['rounded non-vertex contact']
  assert.deepEqual([hit.suite,hit.id,hit.edges.length],['degreeCuts','radians/false',2])
  const range=rounding.examples['bulge underflow']
  const {raw,graph,evidence}=records.find(r=>r.id===range.id)
  const check=reason=>verifyBulgeRange(raw,graph,evidence.gridExponent,range.edge,reason)
  check('bulge underflow')
  assert.throws(()=>check('bulge overflow'),/unproved bulge refusal/)
  const stable=await replay(lines,names,{rounding:true})
  assert.deepEqual(stable,b)
  await assert.rejects(replay(lines.slice(0,-1),names,{rounding:true}),/truncated report/)
})

test('--repair adds only a study of the certified projections to offline replay',async()=>{
  const original=await replay(lines,names,{rounding:true})
  const withStudy=await replay(lines,names,{repair:true})
  const cli=execFileSync(process.execPath,['algebraic-audit-replay.mjs',...names,'--repair'],{
    cwd:new URL('.',import.meta.url),encoding:'utf8',windowsHide:true,
    input:lines.join('\r\n')+'\r\n',
  })
  assert.deepEqual(JSON.parse(cli),withStudy)
  const {repair,...rounding}=withStudy.rounding
  assert.deepEqual({...withStudy,rounding},original)
  assert.equal(withStudy.replayed,26)
  assert.equal(rounding.refused,8)
  const sum=x=>Object.values(x).reduce((a,b)=>a+b,0)
  assert.equal(sum(repair.networks),18)
  assert.equal(repair.embedding.certified+repair.embedding.refused+repair.embedding.inconclusive,
    repair.networks.unchanged+repair.networks.adjacent+repair.networks.wider)
  assert.equal(sum(repair.reasons),repair.components.impossible)
  assert.match(repair.sha256,/^[0-9a-f]{64}$/)
  assert.notEqual(repair.sha256,rounding.sha256)
})

test('--recovery certifies neighboring embeddings without overwriting any refusal',async()=>{
  const original=await replay(lines,names,{repair:true})
  const fromCLI=JSON.parse(execFileSync(process.execPath,
    ['algebraic-audit-replay.mjs','--recovery',...names,'--repair'],{
      cwd:new URL('.',import.meta.url),encoding:'utf8',windowsHide:true,input:lines.join('\n'),
    }))
  const {recovery,...rounding}=fromCLI.rounding
  assert.deepEqual({...fromCLI,rounding},original)
  assert.equal(rounding.refused,8)
  assert.deepEqual(recovery.counts,{certified:8,crowded:0,unresolved:0,unsupported:0})
  assert.deepEqual(recovery.byRefusal,{
    'rounded non-vertex contact':{certified:6},'bulge underflow':{certified:2},
  })
  assert.deepEqual(recovery.fixed,{certified:2,impossible:6,'no adjacent':0,unknown:0})
  assert.deepEqual(recovery.accepted,{moved:6,changedBulges:2,tangents:{preserved:8,changed:0}})
  const selected=recovery.selectedPositionRepair
  assert.deepEqual(selected.networks,{unchanged:8,adjacent:0,wider:0,unresolved:0,impossible:0})
  assert.equal(selected.embedding.certified,8)
  assert.match(selected.sha256,/^[0-9a-f]{64}$/)
  const alone=await replay(lines,names,{recovery:true})
  assert.deepEqual(alone.rounding.recovery,recovery)
  assert.equal(alone.rounding.repair,undefined)
  assert.match(recovery.sha256,/^[0-9a-f]{64}$/)
})
