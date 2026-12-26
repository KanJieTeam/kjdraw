import assert from 'node:assert/strict'
import test from 'node:test'
import { createDXFFileAdapter, createKJDrawSDK, previewAlgebraicNetwork } from '../packages/kjdraw-sdk/src/index.js'
import { arcExportIndex } from '../packages/kjdraw-sdk/src/geometry/arc-export-index.js'
import { planArcExports } from '../packages/kjdraw-sdk/src/geometry/arc-degree-plan.js'

const sdk=createKJDrawSDK(), adapter=createDXFFileAdapter()
const arc=(s,t)=>['ARC',10,0,20,0,40,2,50,s,51,t]
const line=(x,y,u,v)=>['LINE',10,x,20,y,11,u,21,v]
const circle=(x,y,r)=>['CIRCLE',10,x,20,y,40,r]
const source=records=>[0,'SECTION',2,'ENTITIES',
  ...records.flatMap(([type,...fields],i)=>[0,type,5,String(i+10),8,0,...fields]),
  0,'ENDSEC',0,'EOF',''].join('\n')
async function setup(records,payload){
  const doc=await adapter.read(source(records))
  const {id}=doc.listEntities()[0]
  await doc.transact('Trim ARC',tx=>tx.updateObject(id,{payload}))
  return doc
}
const graph=async doc=>(await previewAlgebraicNetwork(doc,{
  expectedRevision:doc.revision,ids:doc.listEntities().map(o=>o.id)
})).graph
const counts=g=>[g.points.length,g.edges.length,g.walks.length,g.faces.length]
function contact(g){
  const ids=[new Set(),new Set()]
  let common=0
  for(const e of g.edges){
    if(e.uses.length>1) common++
    for(const use of e.uses){ ids[use.source].add(e.from);ids[use.source].add(e.to) }
  }
  return {vertices:[...ids[0]].filter(p=>ids[1].has(p)).length,common}
}
const decoded=bytes=>typeof bytes==='string'?bytes:new TextDecoder().decode(bytes)
function arcTags(bytes){
  const fields=decoded(bytes).trimEnd().split(/\r?\n/), arcs=[]
  let row
  for(let i=0;i<fields.length;i+=2){
    const code=Number(fields[i]), value=fields[i+1]
    if(!code){
      row=undefined
      if(value==='ARC'){ row=[];arcs.push(row) }
    }
    if(row && (code===50||code===51)) row[code-50]=Number(value)
  }
  return arcs
}

test('radian edits keep the true side of twelfth-turn contacts in the native DXF angles',async()=>{
  for (const [d,peer] of [[150,line(-3,1,0,1)],[300,line(1,-3,1,0)]]) {
    for(const clockwise of [false,true]){
      const start=d+(clockwise?10:-10)
      const doc=await setup([arc(start,d-5),peer],{clockwise,endAngle:d*Math.PI/180})
      const before=await graph(doc)
      assert.deepEqual(counts(before),clockwise?[4,2,2,1]:[5,4,1,1])
      for(const version of ['R12','2018']){
        const bytes=await adapter.write(doc,{version})
        const [pair]=arcTags(bytes)
        assert.equal(pair[clockwise?1:0],start)
        const value=pair[clockwise?0:1]
        assert.ok(value>(d>180?d-360:d) && value<(d>180?d-360:d)+1e-10)
        const after=await graph(await adapter.read(bytes))
        assert.deepEqual(counts(after),counts(before))
        assert.deepEqual(contact(after),contact(before))
      }
    }
  }
})

test('an oblique secant and an eccentric circle constrain rounding in opposite directions',async()=>{
  for(const [peer,r,expected,tag] of [
    [line(0,0,2,1),0.4636476090008061,[4,2,2,1],26.565051177077986],
    [circle(1,0,2),1.318116071652818,[5,5,2,2],75.52248781407009],
  ]){
    const doc=await setup([arc(0,10),peer],{endAngle:r})
    const g=await graph(doc)
    assert.deepEqual(counts(g),expected)
    for(const version of ['R12','2018']){
      const bytes=await adapter.write(doc,{version})
      assert.deepEqual(arcTags(bytes),[[0,tag]])
      const reopened=await adapter.read(bytes)
      const after=await graph(reopened)
      assert.deepEqual(counts(after),expected)
      assert.deepEqual(contact(after),contact(g))
      assert.deepEqual(arcTags(await adapter.write(reopened,{version})),[[0,tag]])
    }
  }
})

test('consecutive same-circle endpoints keep their gap or overlap, independent of entity order',async()=>{
  const r=150*Math.PI/180
  for(const [peer,common] of [[150,1],[150.00000000000003,0]]){
    const doc=await setup([arc(140,145),arc(peer,170)],{endAngle:r})
    const before=await graph(doc)
    assert.equal(contact(before).common,common)
    const bytes=await adapter.write(doc,{version:'2018'})
    const [[,changed],[unchanged]]=arcTags(bytes)
    assert.equal(unchanged,peer)
    assert.equal(Math.sign(changed-peer),common?1:-1)
    assert.deepEqual(contact(await graph(await adapter.read(bytes))),contact(before))
    const list=doc.listEntities()
    const planned=planArcExports(list.slice().reverse())
    assert.equal(planned.get(list[0].handle)[1],changed)
  }
})

test('an empty representable interval between two oblique lines refuses the complete export',async()=>{
  const doc=await setup([arc(0,10),line(0,0,2,1),line(0,-(2**-51),2,1)],{endAngle:0.4636476090008061})
  const before=doc.serialize()
  assert.deepEqual(counts(await graph(doc)),[6,5,1,1])
  for(const version of ['R12','2018']) {
    await assert.rejects(async()=>adapter.write(doc,{version}),e=>e.details?.code==='precision_exhausted')
  }
  assert.equal(doc.serialize(),before)
})

test('a locked degree adjacent to the seam leaves no available native degree',async()=>{
  const doc=await setup([arc(170,175),arc(179.99999999999997,190)],{endAngle:3.1415926535897927})
  await assert.rejects(async()=>adapter.write(doc,{version:'2018'}),e=>e.details?.code==='precision_exhausted')
})

test('outward broad phase keeps major bulge extrema, closed edges and tangencies in their own space',()=>{
  const target={type:'ARC',ownerId:'a',payload:{center:[0,4,0],radius:1}}
  const curve={type:'LWPOLYLINE',ownerId:'a',payload:{closed:true,vertices:[
    {point:[-1,0,0],bulge:-4},{point:[1,0,0],bulge:4},
  ]}}
  const tangent={type:'CIRCLE',ownerId:'a',payload:{center:[0,6,0],radius:1}}
  const items=[target,curve,tangent,{...curve,ownerId:'b'}]
  for(let j=0;j<512;j++)items.push({type:'CIRCLE',ownerId:'a',payload:{center:[10+j,0,0],radius:1}})
  const hits=arcExportIndex(items)(target)
  assert.deepEqual(hits.map(p=>p.bulge??0).sort((a,b)=>a-b),[-4,0,4])
})

test('disjoint trimmed arcs can use a degree cell blocked by the complete supporting circle',async()=>{
  const x=2**-35, radius=1e-18
  for(const other of ['ARC','CIRCLE']){
    const doc=sdk.createDocument()
    await doc.transact('Trim near the top',tx=>{
      tx.createEntity('ARC',{center:[0,0,0],radius:1,startAngle:Math.PI/2-x,endAngle:Math.PI})
      tx.createEntity(other,{center:[x,1,0],radius,...(other==='ARC'?{startAngle:0,endAngle:Math.PI}:{})})
    })
    if(other==='CIRCLE'){
      await assert.rejects(async()=>adapter.write(doc,{version:'2018'}),e=>e.details?.code==='precision_exhausted')
    } else {
      const before=await graph(doc)
      assert.deepEqual(counts(before),[4,2,2,1])
      const reopened=await adapter.read(await adapter.write(doc,{version:'2018'}))
      assert.deepEqual(counts(await graph(reopened)),counts(before))
    }
  }
})

test('two moving ends must not both cross a previously inactive root',async()=>{
  const arcs=[
    {center:[0,0,0],radius:1,startAngle:0,endAngle:0.012},
    {center:[0,0.023999424004147188,0],radius:1,startAngle:-0.012,endAngle:0},
  ]
  for(const order of [arcs,[...arcs].reverse()]){
    const doc=sdk.createDocument()
    await doc.transact('Two free ends',tx=>{for(const a of order)tx.createEntity('ARC',a)})
    const before=await graph(doc)
    assert.deepEqual(counts(before),[4,2,2,1])
    const reopened=await adapter.read(await adapter.write(doc,{version:'R12'}))
    assert.deepEqual(counts(await graph(reopened)),counts(before))
  }
})

test('packed circles cannot hide a near-endpoint event from the movement filter',async()=>{
  const arcs=Array.from({length:48},(_,i)=>({
    type:'CIRCLE',handle:String(i+1),payload:{center:[0.001*i,0,0],radius:2},
  }))
  const target={type:'ARC',handle:'a1',payload:{center:[0,0,0],radius:2,startAngle:0,endAngle:1.318116071652818}}
  const peer={type:'CIRCLE',handle:'a2',payload:{center:[1,0,0],radius:2}}
  assert.deepEqual(planArcExports([target,...arcs,peer]).get('a1'),[0,75.52248781407009])
  const plain=planArcExports([target]).get('a1')
  assert.notEqual(plain[1],75.52248781407009)
  assert.deepEqual(planArcExports([target,...arcs]).get('a1'),plain)
})

test('a blocked group gets priority even when disjoint groups require opposite orders',async()=>{
  const arcs=[
    {center:[0,0,0],radius:1,startAngle:0,endAngle:0.012},
    {center:[0,0.023999424004147188,0],radius:1,startAngle:-0.012,endAngle:0},
    {center:[0.9999280008639958,0.011999712002073594,0],radius:4.997858831909993e-17,startAngle:0,endAngle:Math.PI/2},
  ]
  const copy=arcs.map((a,i)=>({...a,center:a.center.map(x=>1024*x),radius:a.radius*1024,
    ...(i===2?{startAngle:-Math.PI/2,endAngle:0}:{})}))
  for(const order of [arcs,copy,[...arcs,...copy],[...arcs,...copy].reverse()]){
    const doc=sdk.createDocument()
    await doc.transact('Constrained ends',tx=>{for(const a of order)tx.createEntity('ARC',a)})
    const before=await graph(doc)
    assert.deepEqual(counts(before),order.length===3?[7,5,2,1]:[14,10,4,1])
    for(const version of ['2018','R12']){
      const reopened=await adapter.read(await adapter.write(doc,{version}))
      assert.deepEqual(counts(await graph(reopened)),counts(before))
    }
  }
})
