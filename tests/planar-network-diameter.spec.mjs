import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const circle=(x,y,radius,clockwise=false)=>({center:[x,y,0],radius,clockwise})
const line=(a,b,bulge=0)=>({start:[a,0,0],end:[b,0,0],bulge})
const policy={axis:'y',cuts:[0],angularContacts:'occupied'}
function verify(curves,g) {
  const raw=curves.map(c=>'center' in c?c:[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)])
  const network=JSON.parse(JSON.stringify(g))
  assert.deepEqual(network.sources,curves)
  checkNetwork(raw,network,policy)
  auditNetwork(raw,network,policy)
}

for (const n of [1,2,10,32]) test('diameter cut charges exactly one half per circle, n='+n,async()=>{
  const curves=Array.from({length:n},(_,i)=>circle(i,0,1024,i%2===1))
  const maxSubdivisions=(n+1)**2
  const {network:g}=await join(curves,{...policy,maxSubdivisions})
  assert.equal(g.points.length,n*(n+1))
  assert.equal(g.edges.length,2*n*n)
  assert.equal(g.faces.length,n*(n-1)+2)
  assert.equal(g.angleBounds,undefined)
  assert.equal(g.angularContacts,undefined)
  verify(curves,g)
  await assert.rejects(join(curves,{...policy,maxSubdivisions:maxSubdivisions-1}),
    e=>e.details?.reason==='subdivision budget')
})

test('diameter anchors survive coincident bulges, original ARCs and tangent circles',async()=>{
  const curves=[line(-4,4,1),circle(0,0,4),circle(0,0,4,true),
    {...circle(0,0,4),startAngle:0,endAngle:Math.PI},line(-5,6),
    circle(5,0,1,true),circle(-3,0,1),circle(0,2,2)]
  const {network:g}=await join(curves,{...policy,cuts:[-2,0,2]})
  assert.deepEqual(g.angleBounds.map(b=>b.source),[3])
  assert.equal(g.angularContacts,'occupied')
  verify(curves,g)
})

test('diameter endpoints need no representable center plus radius',async()=>{
  const curves=[circle(2**25,0,2**-30,true),circle(2**25,0,2**-31)]
  const {network:g}=await join(curves,{...policy,maxSubdivisions:7})
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[4,4,3])
  verify(curves,g)
})
