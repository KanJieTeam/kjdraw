import test from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join} from '../packages/kjdraw-sdk/src/planar-contours.js'
import {slabGridEvents} from '../packages/kjdraw-sdk/src/geometry/network-slab-budget.js'

const t=2**-94,v=t*(1+2**-52)
const input=[{center:[0,0,0],radius:1,startAngle:t,endAngle:v,clockwise:false}]
for(const extra of [{},{refineCuts:'adaptive',maxExtraCuts:0}]){
  test('two narrow tips clear a fixed grid contact '+JSON.stringify(extra),async()=>{
    const args={...extra,axis:'y',contactRecovery:'grid',maxAngularBits:96}
    for(const cuts of [[0,t],[t,0.5],[t,2*t]]){
      const {network:g}=await join(input,{...args,cuts})
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[2,1,1])
      const ys=['start','end'].map(which=>{
        const p=g.points[g.angleBounds[0][which]]
        const [x,y,w]=[p.x,p.y,p.w].map(BigInt)
        assert.equal(x*x+y*y,w*w)
        assert.ok((y<<96n)>4n*w && (y<<96n)<8n*w)
        return [y,w]
      })
      assert.ok(ys[0][0]*ys[1][1]<ys[1][0]*ys[0][1])
    }
    await assert.rejects(join(input,{...args,cuts:[t,5*2**-96]}),e=>e.details?.code==='precision_exhausted')
  })
}
test('grid support query keeps both tangent limits and rational midpoints',()=>{
  const host={a:{x:-2n,y:4n},dx:6n,circle:{x:1n,y:4n,w:1n,rr:9n}}
  for(const axis of [0,1]){
    const c=axis?4:1,events=[]
    const cuts=[c-4,c-3,[c,c+1],c+3,c+4]
    slabGridEvents({axis,cuts},0)(host,events)
    assert.deepEqual(events.map(p=>Number(axis?p.y:p.x)/Number(p.w)),[c-3,c+0.5,c+0.5,c+3])
    assert.deepEqual(events.map(p=>p.r===0n),[true,false,false,true])
  }
})
