import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join,computeAuditedAlgebraicNetwork as build} from '../packages/kjdraw-sdk/src/planar-contours.js'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {matchNetworks} from '../scripts/benchmarks/planar/algebraic-reference-match.mjs'

for(const axis of ['x','y']){
  const p=(x,y)=>axis==='x'?[x,y,0]:[y,x,0]
  const line=(x,y,u,v,bulge=0)=>({start:p(x,y),end:p(u,v),bulge})
  const circle=(x,y,radius,clockwise=false)=>({center:p(x,y),radius,clockwise})
  async function verify(src,cuts,options={}){
    const {network:g,blocks}=await join(src,{axis,cuts,...options})
    assert.equal(blocks,cuts.length+1)
    const raw=src.map(c=>'center' in c?c:[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)])
    checkNetwork(raw,g)
    auditNetwork(raw,g)
    matchNetworks((await build(src)).network,g)
    return g
  }
  test(axis+' empty internal fences can separate disconnected wires at the per-block limit',async()=>{
    const src=[line(2,1,1,0),line(-2,0,-1,1)]
    const g=await verify(src,[-Number.MIN_VALUE,0,Number.MIN_VALUE],{maxSubdivisions:1})
    assert.equal(g.faces.length,1)
    assert.equal(g.faces[0].holes.length,2)
    for(const cuts of [[-3],[3],[-3,0],[0,3]])
      await assert.rejects(join(src,{axis,cuts}),e=>e.details?.reason==='empty network seam')
  })
  test(axis+' reset continuations across gaps without merging bounded faces',async()=>{
    const frame=x=>[line(x-3,-3,x+3,-3),line(x+3,-3,x+3,3),line(x+3,3,x-3,3),line(x-3,3,x-3,-3)]
    const src=[...frame(24),...frame(-24),...frame(0),circle(1.5,0,1),
      circle(1.5,0,.5,true),circle(-22.5,0,1),circle(-22.5,0,1,true),
      line(22,-1,22,1,1),line(22,1,22,-1,-1),
      {...circle(-1.5,0,0.5),startAngle:-0.2,endAngle:2.1}]
    const g=await verify(src,[-24.25,-24,-16,-12,-8,0,8,12,16,24,24.5])
    assert.equal(g.faces[0].holes.length,3)
    assert.equal(g.faces.length,7)
    assert.equal(g.angleBounds[0].source,src.length-1)
  })
  test(axis+' gap leaves two tangent pairs and their source labels intact',async()=>{
    const src=[circle(-7,0,2),circle(-3,0,2),circle(3,0,2),circle(7,0,2),
      line(-5,-3,-5,3),line(5,3,5,-3),line(5,-1,5,1)]
    const g=await verify(src,[0])
    assert.equal(g.faces.length,5)
    assert.equal(g.faces[0].holes.length,2)
  })
}
