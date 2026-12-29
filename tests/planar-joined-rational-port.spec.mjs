import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeJoinedAlgebraicNetwork as join,computeAuditedAlgebraicNetwork as build} from '../packages/kjdraw-sdk/src/planar-contours.js'
import {matchNetworks} from '../scripts/benchmarks/planar/algebraic-reference-match.mjs'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const refused=e=>e.details?.reason==='subdivision budget'
for(const axis of ['x','y']){
  const point=(x,y)=>axis==='x'?[x,y,0]:[y,x,0]
  const line=(x,y,u,v)=>({start:point(x,y),end:point(u,v),bulge:0})
  async function check(src,cuts,cap){
    const {network:g,blocks}=await join(src,{axis,cuts,maxSubdivisions:cap})
    assert.equal(blocks,cuts.length+1)
    const raw=src.map(c=>[...c.start.slice(0,2),0,...c.end.slice(0,2)])
    matchNetworks((await build(src)).network,g)
    checkNetwork(raw,g)
    auditNetwork(raw,g)
    if(cap>1)await assert.rejects(join(src,{axis,cuts,maxSubdivisions:cap-1}),refused)
    return g
  }
  test(axis+' nonbinary cut locations stay internal and preserve the virtual ledger',async()=>{
    const src=[line(0,0,3,1)]
    for(const cuts of [[1],[1,2],[Number.MIN_VALUE],[1,1+Number.EPSILON]]){
      const g=await check(src,cuts,1)
      assert.equal(g.edges.length,1)
      await assert.rejects(join(src,{axis,cuts,refineCuts:'adaptive',maxExtraCuts:0,maxSubdivisions:1}),refused)
    }
    const near=[line(0,0,3,Number.MIN_VALUE),line(3,2*Number.MIN_VALUE,0,0)]
    await check(near,[1],3)
  })
  test(axis+' two fences, empty gap, crossing and repeated local uses',async()=>{
    const parallel=[line(0,0,3,1),line(3,3,0,2)]
    await check(parallel,[1,2],4)
    await check([...parallel,line(5,0,6,1)],[1,4],3)
    await check([line(0,0,3,1),line(0,1,3,0)],[1],5)
    await check([...parallel,line(0,8,.5,8),line(.5,8,0,8)],[1],5)
  })
  test(axis+' later junctions and duplicate ports cannot borrow fence intervals',async()=>{
    const l=line(0,0,3,1)
    await assert.rejects(join([l,line(0,2,3,0)],{axis,cuts:[1,2],maxSubdivisions:4}),refused)
    await assert.rejects(join([l,line(3,1,0,0)],{axis,cuts:[1],maxSubdivisions:3}),refused)
    await check([l,line(3,1,0,0)],[1],4)
    await assert.rejects(join([l,line(2,0,2,1)],{axis,cuts:[1,2],maxSubdivisions:3}),refused)
    await assert.rejects(join([l],{axis,cuts:[1,4],maxSubdivisions:1}),refused)
  })
}
