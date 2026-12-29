import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join,computeAuditedAlgebraicNetwork as audit} from '../packages/kjdraw-sdk/src/index.js'

const line=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const budget=e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget'

async function check(curves,axis,cuts,maxSubdivisions,maxExtraCuts) {
  const o={axis,cuts,maxSubdivisions,maxExtraCuts,refineCuts:'adaptive'}
  const {blocks,network}=await join(curves,o)
  assert.equal(blocks,cuts.length+1+maxExtraCuts)
  assert.deepEqual(network,(await audit(curves)).network)
  await assert.rejects(join(curves,{...o,maxExtraCuts:maxExtraCuts-1}),budget)
}

test('move a separator away from a crossing instead of further splitting both children',async()=>{
  const curves=[[0,1],[0,1],[0,2],[3,4]].map(([x,u],i)=>line(x,i,u,i))
  await check(curves,'x',[5],4,1)
  const o={axis:'x',maxSubdivisions:4,maxExtraCuts:0,refineCuts:'adaptive'}
  await assert.rejects(join(curves,{...o,cuts:[1.5,5]}),budget)
  const expected=await join(curves,{...o,cuts:[2.5,5]})
  for(const maxExtraCuts of [1,2,3,64])
    assert.deepEqual(await join(curves,{...o,cuts:[5],maxExtraCuts}),expected)
})

test('reconsider the first separator to fit two cuts across six components',async()=>{
  const curves=Array.from({length:6},(_,i)=>line(16*i,0,16*i,2))
  await check(curves,'x',[-8,88],4,2)
  const circles=curves.map(c=>({center:c.start,radius:1,clockwise:false}))
  await check(circles,'x',[-8,88],6,2)
})

test('mandatory fences cannot share an extra cut or lend capacity',async()=>{
  const curves=Array.from({length:12},(_,i)=>line(i,0,i,1))
  await check(curves,'x',[-1,5.5,12],4,4)
  await check(curves.map(({start,end})=>line(0,-start[0],1,-end[0])),'y',[-12,-5.5,1],4,4)
})

test('interior axis extrema delimit feasible gaps on semicircles and major arcs',async()=>{
  for(const bulge of [1,2]) {
    const h=bulge+0.25
    await check([line(1,0,-1,0,bulge),line(-1,h,1,h)],'y',[-4,4],3,1)
    await check([line(0,-1,0,1,bulge),line(-h,-1,-h,1)],'x',[-4,4],3,1)
  }
  const arc={center:[0,0,0],radius:1,clockwise:false,startAngle:10*Math.PI/180,endAngle:170*Math.PI/180,
    startAngleDegrees:10,endAngleDegrees:170}
  await check([arc,line(-1,1.25,1,1.25)],'y',[-4,4],3,1)
})
