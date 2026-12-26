import assert from 'node:assert/strict'
import test from 'node:test'
import {arcDegrees} from '../packages/kjdraw-sdk/src/geometry/arc-angle-units.js'
import {computeAlgebraicNetwork, createDXFFileAdapter, createKJDrawSDK, previewAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'

const sdk=createKJDrawSDK()
const dxf=(arcs,line=[])=>[0,'SECTION',2,'ENTITIES',
  ...arcs.flatMap(([s,t])=>[0,'ARC',8,0,10,0,20,0,30,0,40,2,50,s,51,t]),
  ...(line.length ? [0,'LINE',8,0,10,line[0],20,line[1],11,line[2],21,line[3]] : []),
  0,'ENDSEC',0,'EOF',''].join('\n')
const open=text=>sdk.readDocument(text,{format:'DXF'})
const preview=async doc=>(await previewAlgebraicNetwork(doc,{
  expectedRevision:doc.revision, ids:doc.listEntities().slice().sort((a,b)=>a.handle.localeCompare(b.handle)).map(x=>x.id)
})).graph
const arc=(s,t)=>({center:[0,0,0],radius:2,clockwise:false,
  startAngle:s*Math.PI/180,endAngle:t*Math.PI/180,startAngleDegrees:s,endAngleDegrees:t})
const counts=g=>[g.points.length,g.edges.length,g.walks.length,g.faces.length]

test('twelfth-turn DXF endpoints are exact junctions even across the zero seam',async()=>{
  for(const d of [30,60,120,150,210,240,300,330,-330,390]) {
    const k=((d/30)%12+12)%12
    const x=k<3||k>9?1:-1, y=k<6?1:-1
    const line=k%2?[0,y,2*x,y]:[x,0,x,2*y]
    const tuple=[...line.slice(0,2),0,...line.slice(2)]
    for (const [a,b] of [[d-10,d],[d,d+10]]) {
      const doc=await open(dxf([[a,b]],line))
      const g=await preview(doc)
      assert.deepEqual(counts(g),[4,3,1,1])
      const bound=g.angleBounds[0]
      const id=a===d?bound.start:bound.end
      assert.equal(a===d?bound.startExact:bound.endExact,true)
      assert.equal(g.edges.filter(e=>e.from===id||e.to===id).length,3)
      checkNetwork([arc(a,b),tuple],JSON.parse(JSON.stringify(g)))
    }
    const g=await preview(await open(dxf([[d-10,d],[d,d+10],[d-10,d+10]],line)))
    assert.deepEqual(counts(g),[5,4,1,1])
    assert.deepEqual(g.edges.map(e=>e.uses.length).sort(),[1,1,2,2])
    assert.equal(g.angleBounds[0].end,g.angleBounds[1].start)
  }
})

test('DXF preserves consecutive starts and endpoint provenance over KJD and DXF exchange',async()=>{
  for(const [a,b] of [[68.99999999999999,69],[75,75.00000000000001],[30,30.000000000000004]]) {
    let doc=await open(dxf([[a,90],[b,90]]))
    const g=await preview(doc)
    assert.deepEqual(counts(g),[3,2,1,1])
    assert.notEqual(g.angleBounds[0].start,g.angleBounds[1].start)
    for(const version of ['KJD','R12','2018','2018']){
      doc=version==='KJD'?await sdk.readDocument(doc.serialize(),{format:'KJD'}):
        await open(await createDXFFileAdapter().write(doc,{version}))
      assert.deepEqual(await preview(doc),g)
    }
  }
})

test('a changed endpoint drops its stale DXF phase without moving the unchanged endpoint',async()=>{
  const doc=await open(dxf([[30,69]]))
  const {id,payload}=doc.listEntities()[0]
  await doc.transact('Change one angle',tx=>tx.updateObject(id,{payload:{...payload,startAngle:Math.PI/4}}))
  const g=await preview(doc)
  assert.equal(g.sources[0].startAngleDegrees,undefined)
  assert.equal(g.sources[0].endAngleDegrees,69)
  const reopened=await open(await sdk.writeDocument(doc,{format:'DXF',version:'2018'}))
  assert.deepEqual(await preview(reopened),g)
})

test('angular source degrees must agree with the payload and the independent verifier',async()=>{
  const raw=arc(30,60)
  for(const startAngleDegrees of [31,NaN,null,'30']){
    await assert.rejects(computeAlgebraicNetwork([{...raw,startAngleDegrees}]),e=>e.details.code==='invalid_input')
  }
  const bad=structuredClone(await computeAlgebraicNetwork([raw]))
  checkNetwork([raw],bad)
  bad.sources[0].endAngleDegrees=61
  assert.throws(()=>checkNetwork([raw],bad),/degree source mismatch/)
  const reverse={...arc(60,30),clockwise:true}
  const g=await computeAlgebraicNetwork([raw,reverse])
  checkNetwork([raw,reverse],g)
  assert.deepEqual(counts(g),[2,1,1,1])
  assert.deepEqual(g.edges[0].uses.map(x=>x.reverse),[false,true])
  await assert.rejects(computeAlgebraicNetwork([arc(30,390)]),/nonzero partial sweep/)
})

test('degree and radian inputs share a phase only when the exact turn fractions agree',async()=>{
  const quarter={center:[0,0,0],radius:2,clockwise:false,startAngle:Math.PI/4,endAngle:Math.PI/2}
  const oct=await computeAlgebraicNetwork([quarter,arc(45,90)])
  assert.equal(oct.edges.length,1)
  const r={...quarter,startAngle:Math.PI/6}
  const g=await computeAlgebraicNetwork([r,arc(30,90)])
  assert.equal(g.edges.length,2)
  assert.notEqual(g.angleBounds[0].start,g.angleBounds[1].start)
  checkNetwork([r,arc(30,90)],g)
})


test('R12 native 2D polylines retain bulge direction and reject non-planar vertex modes',async()=>{
  const doc=sdk.createDocument()
  await doc.transact('Cross a semicircle',tx=>{
    tx.createEntity('LWPOLYLINE',{closed:false,vertices:[
      {point:[2,0,0],bulge:1},{point:[-2,0,0],bulge:0},
    ]})
    tx.createEntity('LINE',{start:[0,0,0],end:[0,3,0]})
  })
  const adapter=createDXFFileAdapter()
  const g=await preview(doc)
  assert.deepEqual(counts(g),[5,4,1,1])
  const legacy=await adapter.read(await adapter.write(doc,{version:'R12'}))
  assert.deepEqual(await preview(legacy),g)
  const {id,payload}=legacy.listEntities({type:'POLYLINE'})[0]
  const update=async p=>legacy.transact('Change flags',tx=>tx.updateObject(id,{payload:p}))
  await update({...payload,dxfFlags:128})
  assert.deepEqual(await preview(legacy),g)
  await update({...payload,dxfFlags:8})
  await assert.rejects(preview(legacy),/3D polyline/)
  const vertices=structuredClone(payload.vertices)
  vertices[0].dxfFlags=16
  await update({...payload,vertices})
  await assert.rejects(preview(legacy),/ordinary 2D/)
})

test('twelfth-turn degree witnesses remain distinct at a one-step perturbation',async()=>{
  const y=[0,1,2,1]
  for(const [end,expected] of [[29.999999999999996,[4,2,2,1]],[30,[4,3,1,1]],[30.000000000000004,[5,4,1,1]]]) {
    const g=await preview(await open(dxf([[0,end]],y)))
    assert.deepEqual(counts(g),expected)
    assert.equal(g.angleBounds[0].endExact,end===30)
  }
})

test('huge finite degree input is reduced on the degree grid before overflow',async()=>{
  const g=await preview(await open(dxf([[0,1e308]],[0,1,3,1])))
  assert.equal(1e308%360,296)
  assert.deepEqual(counts(g),[6,5,1,1])
  assert.equal(g.sources[0].endAngleDegrees,1e308)
  const reference=await preview(await open(dxf([[0,296]],[0,1,3,1])))
  assert.deepEqual(g.points,reference.points)
  assert.deepEqual(g.edges,reference.edges)
})

test('DXF exports exact turn fractions after endpoint edits, even across the zero seam',async()=>{
  for (const [arcs,line,radians,degrees,expected] of [
    [[[180,190],[202.5,240]],[],9*Math.PI/8,202.5,[3,2,1,1]],
    [[[0,60]],[0,0,3,3],9*Math.PI/4,405,[4,3,1,1]],
    [[[0,60]],[0,0,0,3],9*Math.PI/2,810,[4,3,1,1]],
    [[[270,300]],[0,0,3,-3],-9*Math.PI/4,-405,[4,3,1,1]],
  ]) {
    const doc=await open(dxf(arcs,line))
    const {id}=doc.listEntities()[0]
    await doc.transact('Trim arc',tx=>tx.updateObject(id,{payload:{endAngle:radians}}))
    const before=await preview(doc)
    assert.deepEqual(counts(before),expected)
    for(const version of ['R12','2018']){
      const out=await open(await createDXFFileAdapter().write(doc,{version}))
      assert.equal(out.listEntities()[0].source.arcDegrees[1],degrees)
      const after=await preview(out)
      assert.deepEqual(counts(after),expected)
      assert.deepEqual(after.edges,before.edges)
      const raw=arcs.map(([s,t],i)=>{
        const input=arc(s,i===0 ? degrees : t)
        if (Math.abs(s)<=360 && s%45===0) delete input.startAngleDegrees
        return input
      })
      if (line.length) raw.push([...line.slice(0,2),0,...line.slice(2)])
      checkNetwork(raw,after)
    }
  }
})

test('degree conversion preserves every binary64 radian with an exact dyadic degree image',()=>{
  // PI = 5 * 176855943800711 * 2^-48. Removing powers of two from
  // the input significand leaves one of 25 possible odd multiples.
  for (let k=1;k<=49;k+=2) for (let e=-1074;e<=971;e++){
    const radians=(176855943800711*k)*2**e
    const direct=36*k*2**(e+48)
    const expected=Number.isFinite(direct) ? direct :
      Number((BigInt(36*k)<<BigInt(e+48))%360n)
    assert.equal(arcDegrees(radians),expected)
    assert.equal(arcDegrees(-radians),-expected)
  }
})
