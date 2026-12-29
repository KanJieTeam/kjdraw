import {test} from 'node:test'
import assert from 'node:assert/strict'
import {streamAuditedAlgebraicNetwork as stream,computeAuditedAlgebraicNetwork as audited}
  from '../packages/kjdraw-sdk/src/index.js'

const line=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const circle=(x,y,radius)=>({center:[x,y,0],radius,clockwise:false})
const collect=async(curves,options)=>{
  const blocks=[]
  const totals=await stream(curves,b=>{blocks.push(b)},options)
  return {blocks,totals}
}
const invalid=e=>e.details?.code==='invalid_input'
const budget=e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget'

test('empty stream checks its policy and still owns the unbounded face',async()=>{
  const {totals,blocks}=await collect([])
  assert.deepEqual(totals,{blocks:0,sources:0,points:0,edges:0,walks:0,faces:1,uses:0})
  assert.ok(Object.isFrozen(totals))
  assert.equal(blocks.length,0)
  await assert.rejects(collect([],{maxSubdivisions:0}),invalid)
  await assert.rejects(stream([],null),invalid)
  await assert.rejects(collect([],null),invalid)
})

test('stream snapshots sources, maps interleaved arcs and awaits each consumer',async()=>{
  const curves=[line(10,0,12,0),circle(-4,0,1),{...circle(11,0,0.5),startAngle:0,endAngle:1}]
  const expected=structuredClone(curves),policy={maxSubdivisions:20}
  let busy=false
  const ids=[]
  const totals=await stream(curves,async b=>{
    assert.equal(busy,false)
    busy=true
    if(!ids.length){
      curves[0].start[0]=Infinity
      curves[2].center[0]=0
      curves.length=0
    }
    policy.maxSubdivisions=1
    await new Promise(resolve=>setTimeout(resolve,1))
    assert.ok(Object.isFrozen(b) && Object.isFrozen(b.sourceIds) && Object.isFrozen(b.network))
    assert.deepEqual(b.network.sources,b.sourceIds.map(i=>expected[i]))
    if(ids.length) assert.equal(b.sourceIds[b.network.angleBounds[0].source],2)
    ids.push(b.sourceIds)
    busy=false
  },policy)
  assert.deepEqual(ids,[[1],[0,2]])
  assert.equal(totals.sources,3)
  assert.equal(busy,false)
})

test('nested rings, an inner bridge, opposite copies and exterior walks keep their owners',async()=>{
  const curves=[circle(0,20,2),circle(0,0,5),line(-1,0,1,0),circle(0,0,2),
    line(1,0,-1,0),line(20,0,21,0)]
  const {blocks,totals}=await collect(curves)
  assert.deepEqual(blocks.map(b=>b.sourceIds),[[1,2,3,4],[0],[5]])
  const whole=(await audited(curves)).network
  assert.deepEqual(totals,{blocks:3,sources:6,points:whole.points.length,edges:whole.edges.length,
    walks:whole.walks.length,faces:whole.faces.length,uses:9})
  let p=0,e=0,w=0,f=0
  const exterior=[]
  for(const b of blocks){
    assert.deepEqual([b.pointBase,b.edgeBase,b.walkBase,b.faceBase],[p,e,w,f])
    exterior.push(...b.network.faces[0].holes.map(i=>w+i))
    p+=b.network.points.length
    e+=b.network.edges.length
    w+=b.network.walks.length
    f+=b.network.faces.length-1
  }
  assert.equal(new Set(exterior).size,3)
  assert.equal(whole.faces[0].holes.length,3)
  assert.equal(blocks[0].network.faces.filter(x=>x.shell!==null && x.holes.length===1).length,2)
})

test('an axis cut never severs a tangency, a major bulge, or a transitive chain',async()=>{
  for(const sign of [-1,1]){
    const curves=[circle(0,0,1),circle(2,0,1),line(-1,0,1,0,sign*3),
      line(-0.5,-sign*3,0.5,-sign*3),line(3,0,4,0)]
    const {blocks}=await collect(curves)
    assert.equal(blocks.length,1)
    assert.deepEqual(blocks[0].network,(await audited(curves)).network)
  }
})

test('dyadic projection preserves a gap hidden by binary64 addition',async()=>{
  const x=2**26+2**-26,u=2**-26
  const {blocks}=await collect([circle(x,0,u/2),circle(x+u,0,u/4)])
  assert.equal(blocks.length,2)
  const touching=await collect([circle(x,0,u/2),circle(x+u,0,u/2)])
  assert.equal(touching.blocks.length,1)
  assert.equal(touching.totals.points,3)
})

test('one interval per block is sufficient for separated sources, never for a crossing',async()=>{
  const a=line(0,0,1,0),b=line(10,0,11,0),c=line(10.5,-1,10.5,1)
  const policy={maxSubdivisions:1}
  await assert.rejects(audited([a,b],policy),budget)
  assert.equal((await collect([a,b],policy)).totals.uses,2)
  const prefix=[]
  await assert.rejects(stream([a,b,c],b=>{prefix.push(b.sourceIds)},policy),budget)
  assert.deepEqual(prefix,[[0]])
  await assert.rejects(stream([a,b,line(30,0,30,0)],()=>assert.fail()),invalid)
})

test('consumer failure stops output without rewriting the error',async()=>{
  const err=new Error('consumer stopped')
  let calls=0
  await assert.rejects(stream([circle(0,0,1),circle(10,0,1)],async()=>{
    calls++
    throw err
  }),e=>e===err)
  assert.equal(calls,1)
})
