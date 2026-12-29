import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeJoinedAlgebraicNetwork as join,computeAuditedAlgebraicNetwork as build} from '../packages/kjdraw-sdk/src/planar-contours.js'
import {matchNetworks} from '../scripts/benchmarks/planar/algebraic-reference-match.mjs'

import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

function chain(axis,layers,copies,phases) {
  const input=[]
  for (let i=0;i<layers;i++) {
    const center=axis==='x'?[0,3*i,0]:[3*i,0,0]
    for (let j=1;j<phases.length;j++) for (let m=0;m<copies;m++) {
      const clockwise=!!((m+i+j)%2)
      const startAngle=phases[clockwise?j:j-1],endAngle=phases[clockwise?j-1:j]
      input.push({center,radius:1,clockwise,startAngle,endAngle})
    }
  }
  return input
}

for (const axis of ['x','y']) for (const tiny of [false,true]) {
  test('adaptive '+axis+' must retain every shared '+(tiny?'adjacent binary64':'ordinary')+' angular projection',async()=>{
    const layers=2,copies=6
    const phases=tiny?Array.from({length:5},(_,i)=>2**-94+i*2**-146):[0.2,0.3,0.45,0.7,1]
    const input=chain(axis,layers,copies,phases)
    const reference=await build(input)
    const k=phases.length-1
    const options={axis,cuts:[-2,2],refineCuts:'adaptive',maxExtraCuts:k-1,maxSubdivisions:layers*copies+2*(layers+1)}
    // A slab spanning a shared projection in its interior costs at least
    // twice layers*copies. Every internal joint is therefore mandatory.
    const {network,blocks}=await join(input,options)
    assert.equal(blocks,k+2)
    assert.equal(network.points.length,layers*(k+1))
    assert.equal(network.edges.length,layers*k)
    assert.equal(network.faces.length,1)
    for (const edge of network.edges) assert.equal(edge.uses.length,copies)
    matchNetworks(reference.network,network)
    checkNetwork(input,network)
    auditNetwork(input,network)
    for (const change of [{maxExtraCuts:k-2},{maxSubdivisions:options.maxSubdivisions-1}]) {
      await assert.rejects(join(input,{...options,...change}),e=>e.details?.reason==='subdivision budget')
    }
  })
}
