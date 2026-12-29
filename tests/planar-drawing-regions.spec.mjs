import test from 'node:test'
import assert from 'node:assert/strict'
import {createKJDrawSDK, extractRegions, fillRegion, regionAt, holesOf, netArea} from '../packages/kjdraw-sdk/src/index.js'

async function plate(x,gap=0) {
  const doc=createKJDrawSDK().createDocument({units:'millimeter'})
  await doc.transact('Plate',tx=>{
    const p=[[0,0,0],[40,0,0],[40,30,0],[0,30,0]]
    const line=(id,start,end)=>tx.createEntity('LINE',{start,end},{id})
    p.forEach((v,i)=>line('e'+i,v,i===3?[0,gap,0]:p[(i+1)%4]))
    if(!gap){
      tx.createEntity('CIRCLE',{center:[10,15,0],radius:5},{id:'bore'})
      line('divider',[x,0,0],[x,30,0])
    }
    tx.createEntity('TEXT',{position:[2,4,0],text:'metal',height:1})
  })
  return doc
}

test('a shared divider creates two sides and an independently selectable disk',async()=>{
  const doc=await plate(20),expectedRevision=doc.revision
  const r=await extractRegions(doc,{expectedRevision})
  assert.equal(r.status,'verified_checked')
  assert.equal(r.regions.length,3)
  const left=regionAt(r,[1,1]),right=regionAt(r,[22,1]),bore=regionAt(r,[10,15])
  assert.equal(holesOf(r,left.id).length,1)
  assert.deepEqual(left.holes[0].sourceIds,['bore'])
  assert.equal(left.outerArea,600)
  assert.equal(right.netArea,600)
  assert.ok(Math.abs(netArea(r,left.id)-(600-Math.PI*25))<1e-10)
  assert.equal(bore.netArea,left.holes[0].area)
  assert.equal(regionAt(r,[50,20]),null)
  for(const p of [[5,15],[10,20],[20,7],[0,0]])assert.throws(()=>regionAt(r,p),/boundary/)
  assert.throws(()=>regionAt(r,new Array(2)),/finite/)
  const alt=await extractRegions(doc,{expectedRevision,ids:['bore']})
  assert.throws(()=>netArea(alt,left.id),/Unknown region/)
  assert.ok(Object.isFrozen(r.regions[0].outer.vertices))
  const {hatchId}=await fillRegion(doc,r,left.id)
  assert.equal(doc.getObject(hatchId).payload.boundaryLoops.length,2)
  await doc.undo()
  assert.equal(doc.getObject(hatchId),null)
  await doc.redo()
  assert.equal(doc.getObject(hatchId).type,'HATCH')
})

test('one representable step around tangency keeps the cap or rejects unsafe fill',async()=>{
  for(const side of [-1,0,1]){
    const doc=await plate(15+side*2**-49)
    const r=await extractRegions(doc,{expectedRevision:doc.revision})
    assert.equal(r.regions.length,side<0?4:3)
    assert.ok(Math.abs(r.regions.reduce((s,f)=>s+f.netArea,0)-1200)<1e-9)
    const left=regionAt(r,[2,15])
    assert.equal(left.holes.length,side<0?0:1)
    if(side===0)await assert.rejects(fillRegion(doc,r,left.id),/touching/)
    if(side<0)assert.ok(r.regions.some(f=>f.netArea>0&&f.netArea<1e-18))
  }
})

test('a small opening is reported and never silently sealed',async()=>{
  const doc=await plate(0,1e-10)
  const report=await extractRegions(doc,{expectedRevision:doc.revision})
  assert.deepEqual(report.regions,[])
  assert.equal(report.stats.openEnds,2)
  assert.equal(regionAt(report,[3,4]),null)
})

test('point location follows major and minor arcs including their internal chords',async()=>{
  for(const bulge of [2,-2,0.5,-0.5]){
    const doc=createKJDrawSDK().createDocument({units:'millimeter'})
    await doc.transact('cap',tx=>{
      tx.createEntity('LWPOLYLINE',{closed:true,vertices:[{point:[-1,0,0],bulge},{point:[1,0,0],bulge:0}]})
    })
    const report=await extractRegions(doc,{expectedRevision:doc.revision})
    assert.equal(report.regions.length,1)
    assert.equal(regionAt(report,[0,-bulge/2]).id,report.regions[0].id)
    assert.equal(regionAt(report,[0,bulge/2]),null)
    assert.throws(()=>regionAt(report,[0,0]),/boundary/)
    assert.throws(()=>regionAt(report,[0,-bulge]),/boundary/)
  }
})