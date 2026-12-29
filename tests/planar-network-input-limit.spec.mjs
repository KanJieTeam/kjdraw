import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeAlgebraicNetwork as build, computeAuditedAlgebraicNetwork as audit,
  computeJoinedAlgebraicNetwork as joined, streamAuditedAlgebraicNetwork as stream,
  computeAlgebraicNetworkRegion as region, previewAlgebraicNetwork as preview,
  createKJDrawSDK,
} from '../packages/kjdraw-sdk/src/index.js'

const circle={center:[0,0,0],radius:2,clockwise:false}
const line={start:[-4,0,0],end:[4,0,0],bulge:0}
const denied=(reason)=>e=>e.details?.status==='refused'&&
  e.details.code==='unsupported_geometry'&&reason.test(e.details.reason)

test('initial span limit is a separate positive safe integer, including for empty requests',async()=>{
  for(const maxInputSpans of [0,-1,1.5,NaN,Infinity,null,'1',false,1048577]){
    const options={maxInputSpans}
    for(const call of [build,audit,(input,opt)=>joined(input,{axis:'x',cuts:[0],...opt}),
      (input,opt)=>stream(input,()=>assert.fail(),opt)]){
      await assert.rejects(call([],options),e=>e.details?.code==='invalid_input'&&/maxInputSpans/.test(e.message))
    }
  }
  for(const maxInputSpans of [1,1048576]){
    const g=await build([line],{maxInputSpans})
    assert.equal(g.edges.length,1)
  }
})

test('full circles cost two input spans while a native angle arc costs one',async()=>{
  const arc={...circle,startAngle:Math.PI/4,endAngle:7*Math.PI/4}
  for(const run of [build,audit]){
    await assert.rejects(run([circle],{maxInputSpans:1}),denied(/1 spans/))
    const g=await run([arc],{maxInputSpans:1})
    assert((g.network??g).edges.length>1)
    await assert.rejects(run([arc],{maxInputSpans:1,maxSubdivisions:1}),denied(/subdivision budget/))
    await assert.rejects(run([circle,line],{maxInputSpans:2}),denied(/2 spans/))
    const result=await run([circle,line],{maxInputSpans:3})
    assert.equal((result.network??result).sources.length,2)
  }
})

test('initial limit covers the entire stream before delivery and the entire joined input',async()=>{
  const curves=[circle,{...circle,center:[20,0,0]}]
  let calls=0
  await assert.rejects(stream(curves,()=>{calls++},{maxInputSpans:3}),denied(/3 spans/))
  assert.equal(calls,0)
  const result=await stream(curves,()=>{calls++},{maxInputSpans:4,maxSubdivisions:2})
  assert.equal(calls,2)
  assert.equal(result.uses,4)
  for(const refineCuts of [false,true,'adaptive']){
    const opt={axis:'x',cuts:[0,20],refineCuts}
    await assert.rejects(joined(curves,{...opt,maxInputSpans:3}),denied(/3 spans/))
    assert.equal((await joined(curves,{...opt,maxInputSpans:4})).network.edges.length,4)
  }
})

test('network regions charge both operands and previews charge the expanded selection',async()=>{
  const operands=[circle,{...circle,radius:1}].map(c=>({fillRule:'nonzero',curves:[c]}))
  const req={operation:'difference',operands}
  await assert.rejects(region(req,{maxInputSpans:3}),denied(/3 spans/))
  assert.equal((await region(req,{maxInputSpans:4})).network.edges.length,4)
  const doc=createKJDrawSDK().createDocument({units:'millimeter'})
  await doc.transact('circle',tx=>tx.createEntity('CIRCLE',{center:circle.center,radius:2},{id:'rim'}))
  const q={expectedRevision:doc.revision,ids:['rim']}
  await assert.rejects(preview(doc,q,{maxInputSpans:1}),denied(/1 spans/))
  assert.equal((await preview(doc,q,{maxInputSpans:2})).graph.edges.length,2)
})

test('input spans and output uses remain independent at the legacy threshold',async()=>{
  const n=131073,input=Array(n).fill(line)
  await assert.rejects(build(input,{maxSubdivisions:n}),denied(/131072 curves/))
  await assert.rejects(build(input,{maxInputSpans:n}),denied(/subdivision budget/))
  const g=await build(input,{maxInputSpans:n,maxSubdivisions:n})
  assert.equal(g.edges.length,1)
  assert.equal(g.edges[0].uses.length,n)
  assert(g.edges[0].uses.every((u,i)=>u.source===i&&!u.reverse))
})
