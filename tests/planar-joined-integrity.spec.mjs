import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const line=(a,b,c,d,bulge=0)=>({start:[a,b,0],end:[c,d,0],bulge})
function checkFrozen(row){
  if(row===null || typeof row!=='object')return
  assert.ok(Object.isFrozen(row))
  for(const child of Object.values(row))checkFrozen(child)
}

for(const cuts of [[-2,0,2],[-7,0,7]])test('all joined records immutable and bound to original ids at '+cuts,async()=>{
  const curves=[line(-16,1,16,1),line(-12,3,-3,3),line(-3,3,-12,3),
    {center:[-7,0,0],radius:2,clockwise:false},
    {center:[7,0,0],radius:2,clockwise:true,startAngle:2.7,endAngle:0.51},
    line(5,0,9,0,1),line(9,0,5,0,-1),line(8,-4,8,4),line(-16,-5,16,-5)]
  const raw=curves.map(c=>c.center?structuredClone(c):[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)])
  const saved=structuredClone(curves)
  const result=await join(curves,{axis:'x',cuts})
  checkFrozen(result)
  const g=result.network
  assert.equal(g.angleBounds[0].source,4)
  assert.ok(g.edges.some(e=>e.uses.some(u=>u.source===3 && u.half===0)))
  assert.ok(g.edges.some(e=>e.uses.some(u=>u.source===3 && u.half===1)))
  assert.ok(g.edges.some(e=>e.uses.some(u=>u.source===5) && e.uses.some(u=>u.source===6)))
  assert.throws(()=>{g.edges[0].uses[0].source=42},TypeError)
  curves[0].start[0]=42
  curves[4].center[0]=42
  assert.deepEqual(g.sources,saved)
  const report=JSON.parse(JSON.stringify(g))
  checkNetwork(raw,report)
  auditNetwork(raw,report)
})

for(const axis of ['x','y'])for(const sign of [-1,1])test('synthetic fence remains exterior at '+axis+' sign '+sign,async()=>{
  for(const c of [2**29-3,2**29-2,999999960,999999998,1e9]){
    const p=along=>axis==='x'?[along,sign*c,0]:[sign*c,along,0]
    const circle={center:p(0),radius:2,clockwise:sign===1}
    const a={start:p(-3),end:p(3),bulge:0}
    const b={start:p(3),end:p(-3),bulge:0}
    for(const rows of [[circle],[circle,a,b]]){
      const {network:g,blocks}=await join(rows,{axis,cuts:[0]})
      assert.equal(blocks,2)
      checkFrozen(g)
      assert.deepEqual(g.sources,rows)
      // A vertical diameter meets the circle off both canonical seams.
      const vertical=axis==='y'
      const expected=rows.length===1?[2,2,2]:vertical?[6,7,3]:[4,5,3]
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length],expected)
      const raw=rows.map(s=>s.center?s:[...s.start.slice(0,2),0,...s.end.slice(0,2)])
      const copy=JSON.parse(JSON.stringify(g))
      checkNetwork(raw,copy)
      auditNetwork(raw,copy)
    }
  }
  const edge=sign*1e9
  const circle={center:axis==='x'?[0,edge,0]:[edge,0,0],radius:2,clockwise:false}
  await assert.rejects(join([circle],{axis,cuts:[0],maxSubdivisions:1}),e=>e.details?.code==='unsupported_geometry')
  const invalid={...circle,center:axis==='x'?[0,edge+sign,0]:[edge+sign,0,0]}
  await assert.rejects(join([invalid],{axis,cuts:[0]}),e=>e.details?.code==='invalid_input')
})
