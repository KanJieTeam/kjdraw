import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join,computeAuditedAlgebraicNetwork as audit} from '../packages/kjdraw-sdk/src/planar-contours.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'
import {matchNetworks} from '../scripts/benchmarks/planar/algebraic-reference-match.mjs'

const line=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const circle=(x,y,radius,clockwise=false)=>({center:[x,y,0],radius,clockwise})
const families={
  annuli:[circle(-10,0,6),circle(-10,0,2,true),circle(10,0,6,true),circle(10,0,2),
    line(-12,17,-8,17),line(-10,15,-10,19),line(-4,25,4,25),line(-4,30,4,30)],
  poles:[circle(0,0,4),circle(0,0,4,true),line(-4,0,4,0,1),line(4,0,-4,0,-1),
    line(-6,0,6,0),line(0,6,0,-6),line(4,6,4,-6)],
  major:[line(2,1,-2,1,-2),line(-2,1,2,1,2),line(0,-5,0,6),line(-6,0,6,0)],
  angular:[{...circle(0,0,5),startAngle:0.3,endAngle:5.8},
    {...circle(0,0,5,true),startAngle:5.8,endAngle:0.3},line(-6,0,6,0),line(0,7,0,-7)],
  bridges:[line(-6,-2,6,-2),line(6,-2,6,2),line(6,2,-6,2),line(-6,2,-6,-2),
    line(-7,0,7,0),line(1,-4,1,4),line(-6,0,-7,0)]
}
for(const [name,sources] of Object.entries(families)) for(const axis of ['x','y']){
  test('final joined embedding '+name+' across '+axis+' cuts',async()=>{
    for(const input of [sources,[...sources].reverse()]){
      const raw=input.map(x=>'center' in x?x:[...x.start.slice(0,2),x.bulge,...x.end.slice(0,2)])
      const original=(await audit(input)).network
      for(const cuts of [[0],[-0.5,0.5]]){
        const {network,blocks}=await join(input,{axis,cuts})
        assert.equal(blocks,cuts.length+1)
        matchNetworks(original,network)
        checkNetwork(raw,network)
        auditNetwork(raw,network)
      }
    }
  })
}
