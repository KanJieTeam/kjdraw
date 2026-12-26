import assert from 'node:assert/strict'
import test from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {replay,replayRecord} from './algebraic-audit-replay.mjs'

function record(exponent=-1074,exact=false) {
  const row={center:[0,0,0],radius:3*2**exponent,clockwise:false,
    startAngle:0,endAngle:exact?Math.PI/2:2**-80}
  const p=(x,y,w=1n)=>({x:String(x),y:String(y),w:String(w),r:'0',u:'0',v:'0'})
  const d=1n<<81n
  const graph={schema:'kjdraw.algebraic-network.v1',exponent,sources:[row],
    angleBounds:[{source:0,start:0,end:1,startExact:true,endExact:exact,bits:96}],
    points:[p(3,0),exact?p(0,3):p(3n*(d*d-1n),6n*d,d*d+1n)],
    edges:[{from:0,to:1,uses:[{source:0,half:1,reverse:false}]}],
    walks:[[0,1]],faces:[{shell:null,holes:[0]}]}
  const raw=[row],evidence=auditNetwork(raw,graph)
  return JSON.parse(JSON.stringify({id:'tip',raw,graph,evidence}))
}

test('replay preserves physical displacement bounds below minimum binary64',()=>{
  for (const e of [-1074,-8,27]) {
    const {displacement}=replayRecord(record(e))
    assert.deepEqual(displacement.unionUpper,{mantissa:'3',exponent:e-93})
    assert.deepEqual(displacement.arcs,[{source:0,upper:displacement.unionUpper}])
    assert.deepEqual(replayRecord(record(e,true)).displacement.unionUpper,{mantissa:'0',exponent:0})
  }
})

test('recompute evidence instead of trusting altered summaries or section certificates',()=>{
  const row=record()
  for (const alter of [
    a=>a.displacement.unionUpper.exponent--,
    a=>a.angles[1].evidence.disk.radius--,
    a=>a.correspondence.routes[0].path[0]^=1,
    a=>a.correspondence.vertices.pop(),
    a=>a.correspondence.edges[0].tip--,
    a=>a.correspondence.upper.exponent--,
    a=>a.sections.witnesses[0].before[0]^=1,
    a=>a.sections.witnesses[0].numerator='0',
    a=>a.topology.walks++,
    a=>a.contacts++,
  ]) {
    const bad=structuredClone(row)
    alter(bad.evidence)
    assert.throws(()=>replayRecord(bad),/evidence mismatch/)
  }
  const fixture={id:row.id,raw:row.raw}
  const bad=structuredClone(row)
  bad.raw[0].endAngle*=2
  assert.throws(()=>replayRecord(bad,fixture),/fixture mismatch/)
  row.graph.points[1].x='0'
  assert.throws(()=>replayRecord(row),/angular half/)
})

test('empty, reordered and duplicate suite reports are never complete',async()=>{
  await assert.rejects(replay([]),/truncated/)
  await assert.rejects(replay(['{"suite":"other"}']),/suite order/)
  await assert.rejects(replay([],['angles','angles']),/suite list/)
})
