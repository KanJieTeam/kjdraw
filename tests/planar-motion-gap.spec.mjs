import test from 'node:test'
import assert from 'node:assert/strict'
import {AngularCuts} from '../packages/kjdraw-sdk/src/geometry/angular-cuts.js'
import {compare} from '../packages/kjdraw-sdk/src/geometry/network-order.js'
import {computeAuditedAlgebraicNetwork as run} from '../packages/kjdraw-sdk/src/index.js'

test('angular motion independently brackets a fixed cut when shared order loses its intervals',async()=>{
  const t=2**-116
  const input=[{center:[0,0,0],radius:1,clockwise:false,startAngle:t,endAngle:1},
    {start:[0.5,2*t,0],end:[1.5,2*t,0],bulge:0}]
  const execute=maxAngularBits=>run(input,{angularWitness:'compact',maxAngularBits})
  const shared=async()=>{
    const {network:{edges}}=await execute(192)
    const ids=[new Set(),new Set()]
    for (const e of edges) for (const {source} of e.uses) ids[source].add(e.from).add(e.to)
    assert.equal([...ids[0]].filter(id=>ids[1].has(id)).length,1)
  }
  await shared()
  await assert.rejects(execute(96),e=>e.details?.code==='precision_exhausted')
  const {order,proxyBits}=AngularCuts.prototype
  const x=p=>({a:p.x,b:p.u,w:p.w,r:p.r})
  try {
    AngularCuts.prototype.order=function(a,b,cmp=compare){return cmp(x(a),x(b))}
    await assert.rejects(execute(96),e=>e.details?.code==='validation_failed' &&
      e.details.reason==='angular predecessor crossed contact')
    AngularCuts.prototype.proxyBits=()=>undefined
    await assert.rejects(execute(96),e=>e.details?.code==='validation_failed' &&
      e.details.reason==='angular motion precision mismatch')
  } finally {
    Object.assign(AngularCuts.prototype,{order,proxyBits})
  }
  await shared()
})
