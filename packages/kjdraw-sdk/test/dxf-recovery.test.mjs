import assert from 'node:assert/strict'
import test from 'node:test'
import { createKJDrawSDK } from '../src/index.js'

const dxf = {format:'DXF'}
const recovery = {...dxf, dxfMissingReferences:'preserve'}
const entity = [
  0,'LINE',5,'AB1',102,'{ACAD_REACTORS',330,'CAFE',102,'}',100,'AcDbEntity',8,'0',100,'AcDbLine',
  10,'1.25',20,'2.50',30,'0',11,'3.75',21,'4.5',31,'0',
].join('\r\n')
const prefix = [0,'SECTION',2,'HEADER',9,'$ACADVER',1,'AC1032',0,'ENDSEC',0,'SECTION',2,'ENTITIES',999,'a  comment  ',''].join('\r\n')
const suffix = '0\r\nENDSEC\r\n0\r\nEOF\r\n'
const source = prefix + entity + '\r\n' + suffix
const moved = source.replace('1.25','3.25').replace('2.50','5.5').replace('3.75','5.75').replace('4.5','7.5')
const reason = e => /DXF recovery copy/.test(e.cause?.message ?? e.message)

test('damaged source links require explicit recovery and retain all unaffected bytes on coordinate edits', async () => {
  for (const raw of [source, source.slice(0,-suffix.length),new Blob([source]),new TextEncoder().encode(source)]) {
    const sdk=createKJDrawSDK(),doc=await sdk.readDocument(raw,dxf)
    const id=doc.listEntities()[0].id
    await sdk.executeCommand('MOVE',{ids:[id],dx:2,dy:3},{document:doc})
    await assert.rejects(sdk.writeDocument(doc,dxf),e=>/unresolved/.test(e.cause?.message))
    assert.equal(await sdk.writeDocument(doc,recovery),moved)
    assert.ok(await doc.undo())
    assert.equal(await sdk.writeDocument(doc,recovery),source)
    await assert.rejects(sdk.writeDocument(doc,{...recovery,version:'2010'}),reason)
    const copy=await sdk.readDocument(await sdk.writeDocument(doc,{format:'KJD'}),{format:'KJD'})
    await assert.rejects(sdk.writeDocument(copy,recovery),reason)
    await doc.transact('unsupported property edit',tx=>tx.updateObject(id,{payload:{color:2}}))
    await assert.rejects(sdk.writeDocument(doc,recovery),reason)
    await doc.undo()
    await sdk.executeCommand('CREATE',{type:'CIRCLE',payload:{center:[0,0],radius:5}},{document:doc})
    await assert.rejects(sdk.writeDocument(doc,recovery),reason)
  }
})

test('ambiguous DXF recovery coordinates and handles are refused', async () => {
  for (const raw of [source.replace('10\r\n1.25','10\r\n1.25\r\n10\r\n1.25'),source.replace(suffix,entity+'\r\n'+suffix)]) {
    const sdk=createKJDrawSDK(),doc=await sdk.readDocument(raw,dxf)
    await sdk.executeCommand('MOVE',{ids:[doc.listEntities()[0].id],dx:1,dy:0},{document:doc})
    await assert.rejects(sdk.writeDocument(doc,recovery),reason)
  }
})

test('legacy DXF zero scale is retained separately and cannot override an explicit scale change',async()=>{
  const sdk=createKJDrawSDK()
  const raw=source.replace('102\r\n{ACAD_REACTORS\r\n330\r\nCAFE\r\n102\r\n}\r\n','').replace('AcDbEntity','AcDbEntity\r\n48\r\n0.000')
  const doc=await sdk.readDocument(raw,dxf)
  const e=doc.listEntities()[0]
  assert.equal(e.type,'LINE')
  assert.equal(e.payload.linetypeScale,undefined)
  assert.match(await sdk.writeDocument(doc,dxf),/\r\n48\r\n0\r\n/)
  await doc.transact('set scale',tx=>tx.updateObject(e.id,{payload:{linetypeScale:2}}))
  assert.match(await sdk.writeDocument(doc,dxf),/\r\n48\r\n2\r\n/)
})

test('repeated recovery never treats a later changed record as the original frozen snapshot', async () => {
  const sdk = createKJDrawSDK()
  const doc = await sdk.readDocument(source, dxf)
  const id = doc.listEntities()[0].id
  const initial = doc.snapshot()
  assert.ok(Object.isFrozen(initial))
  assert.equal(await sdk.writeDocument(doc, recovery), source)
  assert.equal(await sdk.writeDocument(doc, recovery), source)
  await sdk.executeCommand('MOVE', { ids: [id], dx: 2, dy: 3 }, { document: doc })
  assert.notEqual(initial, doc.snapshot())
  assert.equal(await sdk.writeDocument(doc, recovery), moved)
  await doc.transact('Change a nested reactor link', tx => tx.updateObject(id, {
    payload: { unresolvedDxfReactorHandles: ['FEED'] },
  }))
  await assert.rejects(sdk.writeDocument(doc, recovery), reason)
  await doc.undo()
  assert.equal(await sdk.writeDocument(doc, recovery), moved)
  await doc.undo()
  assert.equal(await sdk.writeDocument(doc, recovery), source)
})

test('missing HATCH source lists preserve declared counts and do not consume the next path', async () => {
  const sdk = createKJDrawSDK()
  const square = (origin, count) => [
    92, 3, 72, 0, 73, 1, 93, 4, 10, origin, 20, 0, 10, origin+1, 20, 0,
    10, origin+1, 20, 1, 10, origin, 20, 1, 97, count,
  ]
  const raw = prefix + [
    0,'HATCH',5,'A5',100,'AcDbEntity',67,0,8,'0',100,'AcDbHatch',10,0,20,0,30,0,210,0,220,0,230,1,
    2,'SOLID',70,1,71,1,91,2,...square(0,1),...square(3,2),75,0,76,1,98,0,
  ].join('\r\n') + '\r\n' + suffix
  const doc = await sdk.readDocument(raw,dxf)
  const hatch = doc.listEntities()[0].payload
  assert.deepEqual(hatch.dxfOmittedBoundaryHandles,[{loop:0,declared:1},{loop:1,declared:2}])
  assert.equal(hatch.boundaryLoops.length,2)
  const result = await sdk.writeDocument(doc,dxf)
  assert.match(result,/\r\n97\r\n0\r\n92\r\n/)
  assert.match(result,/\r\n97\r\n0\r\n75\r\n/)
  const next = (await sdk.readDocument(result,dxf)).listEntities()[0].payload
  assert.equal(next.dxfOmittedBoundaryHandles,undefined)
  assert.deepEqual(next.boundaryLoops,hatch.boundaryLoops)
  assert.equal(next.associative,true)
  for (const extra of ['330\r\nAB','330\r\n0','330\r\nxyz','76\r\n0']) {
    await assert.rejects(sdk.readDocument(raw.replace('97\r\n2\r\n75','97\r\n2\r\n'+extra+'\r\n75'),dxf),
      e => /source boundary handle/.test(e.cause?.message ?? e.message))
  }
})

test('coordinate-only DXF edits preserve UTF-8, sorting keys and extension data, without implicit conversion', async () => {
  const sdk = createKJDrawSDK()
  const options = { ...dxf, dxfSourceEdits:'coordinates' }
  const table = [0,'ENDSEC',0,'SECTION',2,'OBJECTS',0,'SORTENTSTABLE',5,'EE',100,'AcDbSortentsTable',330,'FF',331,'AB1',5,'AB1',''].join('\r\n')
  const input = '\ufeff' + source.replace('102\r\n{ACAD_REACTORS\r\n330\r\nCAFE\r\n102\r\n}\r\n','')
    .replace('a  comment','测量  α').replace(suffix,table + suffix)
  for (const raw of [input, new TextEncoder().encode(input), new Blob([input])]) {
    const doc = await sdk.readDocument(raw,options)
    await sdk.executeCommand('MOVE',{ids:[doc.listEntities()[0].id],dx:2,dy:3},{document:doc})
    const expected = input.replace('1.25','3.25').replace('2.50','5.5').replace('3.75','5.75').replace('4.5','7.5')
    assert.equal(await sdk.writeDocument(doc,options),expected)
    await assert.rejects(sdk.writeDocument(doc,recovery),reason)
    assert.ok(await doc.undo())
    assert.equal(await sdk.writeDocument(doc,options),input)
  }
  const ordinary = await sdk.readDocument(input,dxf)
  await assert.rejects(sdk.writeDocument(ordinary,options),reason)
  const damaged = await sdk.readDocument(source,options)
  await assert.rejects(sdk.writeDocument(damaged,options),reason)
  const duplicate = await sdk.readDocument(input.replace("5\r\nEE","5\r\nAB1"),options)
  await sdk.executeCommand('MOVE',{ids:[duplicate.listEntities()[0].id],dx:2,dy:3},{document:duplicate})
  await assert.rejects(sdk.writeDocument(duplicate,options),reason)
})

test('coordinate-only DXF edits preserve text and alignment points without authorizing a label change',async()=>{
  const sdk = createKJDrawSDK()
  const options = { ...dxf, dxfSourceEdits:'coordinates' }
  const raw = prefix + [0,'TEXT',5,'A2',100,'AcDbEntity',8,'0',100,'AcDbText',10,1,20,2,30,0,
    40,2,1,'Label  ',72,1,11,3,21,4,31,0,100,'AcDbText',73,0,''].join('\r\n') + suffix
  const doc = await sdk.readDocument(raw,options)
  const id = doc.listEntities()[0].id
  await sdk.executeCommand('MOVE',{ids:[id],dx:2,dy:3},{document:doc})
  const saved = await sdk.writeDocument(doc,options)
  assert.equal(saved,raw.replace('10\r\n1\r\n20\r\n2','10\r\n3\r\n20\r\n5').replace('11\r\n3\r\n21\r\n4','11\r\n5\r\n21\r\n7'))
  await doc.transact('change label',tx=>tx.updateObject(id,{payload:{text:'other'}}))
  await assert.rejects(sdk.writeDocument(doc,options),reason)
})
