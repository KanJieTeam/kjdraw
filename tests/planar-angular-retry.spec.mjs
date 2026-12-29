import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork,computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

// A finite line meets the supporting circle just before the ARC start.
// Both the exact endpoint and the ranked proxy lie beyond the contact.
for (const [r,s,y,x1,y1] of [
  [1.5*2**-96,2**-80,-7.380276865219883e-46,1.614723939907055e30,1.937319809605003e-29],
  [4.518213337039584e-121,2**-140,-1.7612771963761078e-137,4.3480685060151416e45,3.916003492176576e-121],
]) test('compact motion isolates a fixed contact before start '+r,async()=>{
  const arc={center:[-s,y*s,0],radius:s,startAngle:r,endAngle:0.5,clockwise:false}
  const line={start:[-0.5*s,r*s,0],end:[x1*s,y1*s,0],bulge:0}
  for(const input of [[arc,line],[line,{...arc,startAngle:0.5,endAngle:r,clockwise:true}]]){
    const options={maxAngularBits:96,angularWitness:'compact'}
    const {network}=await computeAuditedAlgebraicNetwork(input,options)
    assert.deepEqual(await computeAlgebraicNetwork(input,options),network)
    assert.deepEqual([network.points.length,network.edges.length,network.faces.length],[4,2,1])
    assert.equal(network.angleBounds[0].bits,96)
  }
})
