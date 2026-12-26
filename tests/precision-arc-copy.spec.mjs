import assert from 'node:assert/strict'
import test from 'node:test'
import { createKJDrawSDK, createDXFFileAdapter, entityLength2 } from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK(), adapter = createDXFFileAdapter()
const lo = 13, hi = 13.000000000000002
const run = (document, name, args) => sdk.executeCommand(name, args, { document })
const fromFile = (a, b) => adapter.read([0,'SECTION',2,'ENTITIES',0,'ARC',10,0,20,0,40,2,50,a,51,b,
  0,'ENDSEC',0,'EOF',''].join('\n'))
async function tags(doc) {
  const reopened = await adapter.read(await adapter.write(doc, { version: '2018' }))
  return reopened.listEntities().map(e => e.source.arcDegrees)
}

test('one-ULP DXF degree edit supersedes only that tip and survives undo, redo and copy', async () => {
  for (const start of [true, false]) {
    const before = start ? [lo,25] : [25,lo], after = start ? [hi,25] : [25,hi]
    const doc = await fromFile(...before)
    const [original] = doc.listEntities()
    const key = start ? 'startAngleDegrees' : 'endAngleDegrees'
    await run(doc, 'PROPERTIES', { id: original.id, patch: { payload: { [key]: hi } } })
    assert.deepEqual(await tags(doc), [after])
    assert.ok(await doc.undo())
    assert.deepEqual(await tags(doc), [before])
    assert.ok(await doc.redo())
    assert.deepEqual(await tags(doc), [after])
    await run(doc, 'COPY', { ids: [original.id], dx: 8 })
    assert.deepEqual(await tags(doc), [after,after])
    const [edited, copy] = doc.listEntities()
    assert.equal(copy.source.copiedFromId, original.id)
    assert.equal(copy.source.format, undefined)
    assert.equal(entityLength2(edited).value, entityLength2(copy).value)
  }
})

test('DXF COPY retains both tips across a collapsed radian pair, with independent history', async () => {
  for (const pair of [[lo,hi],[hi,lo]]) {
    const doc = await fromFile(...pair)
    const [original] = doc.listEntities()
    await run(doc, 'COPY', { ids: [original.id], dx: 8 })
    assert.deepEqual(await tags(doc), [pair,pair])
    assert.equal(entityLength2(doc.listEntities()[1]).value, entityLength2(original).value)
    assert.ok(await doc.undo())
    assert.deepEqual(await tags(doc), [pair])
    assert.ok(await doc.redo())
    assert.deepEqual(await tags(doc), [pair,pair])
  }
})

test('COPY retires stale explicit companions while a horizontal mirror negates exact degrees', async () => {
  const doc = sdk.createDocument()
  await run(doc, 'CREATE', { type: 'ARC', payload: {
    center: [0,0], radius: 2, startAngle: lo * Math.PI / 180, endAngle: hi * Math.PI / 180,
    startAngleDegrees: lo, endAngleDegrees: hi,
  } })
  const ids = [doc.listEntities()[0].id]
  await run(doc, 'COPY', { ids, dx: 5, payloadPatch: { startAngle: 0 } })
  await run(doc, 'MIRROR', { ids, start: [0,1], end: [1,1] })
  assert.deepEqual(await tags(doc), [[lo,hi],[0,hi],[-hi,-lo]])
  assert.equal(entityLength2(doc.listEntities()[2]).value, 6.200655107570901e-17)
})

test('a collapsed reflected copy is rejected atomically when its phase cannot be preserved', async () => {
  const doc = await fromFile(lo,hi)
  const ids = [doc.listEntities()[0].id]
  await assert.rejects(run(doc, 'MIRROR', { ids, start: [0,0], end: [0,1] }), /collapse distinct endpoints/)
  assert.deepEqual(await tags(doc), [[lo,hi]])
})
