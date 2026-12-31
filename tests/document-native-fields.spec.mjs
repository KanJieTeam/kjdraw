import { test } from 'node:test'
import assert from 'node:assert/strict'
import { KJDocument } from '../packages/kjdraw-sdk/src/document.js'

function fromHeader(extra) {
  const state = structuredClone(KJDocument.create({ units: 'millimeter' }).snapshot())
  Object.assign(state.header, extra)
  return KJDocument.open(state)
}

test('header reads distinguish absent, falsy and nested fields without exposing writable state', () => {
  const doc = fromHeader({
    nativePlotLayouts: [{ name: 'Sheet A' }],
    nativeDxfRecords: { compactSourcePolylines: false, header: [{ code: 70, value: 0 }] },
  })
  assert.equal(doc.getHeaderValue('units'), 'millimeter')
  assert.equal(doc.getHeaderValue('nativeDxfRecords', 'compactSourcePolylines'), false)
  assert.equal(doc.getHeaderValue('constructor'), undefined)
  assert.equal(doc.getHeaderValue('nativeDxfRecords', '__proto__'), undefined)
  assert.equal(doc.getHeaderValue('nativeDxfRecords', 'objects'), undefined)
  assert.equal(doc.getHeaderValue('nativeMultiLeaderEraseHandles'), undefined)
  const tags = doc.getHeaderValue('nativeDxfRecords', 'header')
  assert.throws(() => { tags[0].value = 3 }, TypeError)
  assert.throws(() => { doc.getHeaderValue('nativePlotLayouts')[0].name = 'bad' }, TypeError)
  assert.equal(doc.getHeaderValue('nativeDxfRecords').header[0].value, 0)
})

test('native records preserve source ordering, tags and DXF types without synthesizing normalized tables', () => {
  const one = { type: 'STYLE', tags: [{ code: 5, value: 'AB' }, { code: 2, value: 'Sample' }] }
  const two = { type: 'STYLE', tags: [{ code: 5, value: 'CF' }] }
  const dim = { type: 'DIMSTYLE', tags: [{ code: 105, value: 'FF' }, { code: 40, value: 2 }] }
  const doc = fromHeader({ nativeDxfRecords: { tables: [one, dim, null, { type: 'STYLE' }, two] } })
  const styles = doc.getNativeDxfTableRecords(' style ')
  assert.deepEqual(styles, [one, two])
  assert.deepEqual(doc.getNativeDxfTableRecords('DIMSTYLE'), [dim])
  assert.throws(() => { styles[0].tags.pop() }, TypeError)
  assert.deepEqual(doc.getNativeDxfTableRecords('STYLE'), [one, two])
  assert.deepEqual(KJDocument.create().getNativeDxfTableRecords('STYLE'), [])
  assert.deepEqual(doc.getNativeDxfTableRecords('LAYER'), [])
})

test('entity tag query skips erased rows, stops at first match, and observes undo', async () => {
  const doc = KJDocument.create()
  await doc.transact('add entities', tx => {
    tx.createEntity('CIRCLE', { center: [0, 0, 0], radius: 3,
      dxfSourceTags: [{ code: 1001, value: 'EXAMPLE' }, { code: 1000, value: 'alpha' }, { code: 1000, value: 'beta' }],
    }, { id: 'tagged' })
    tx.createEntity('CIRCLE', { center: [4, 0, 0], radius: 2 }, { id: 'plain' })
  })
  const seen = []
  assert.equal(doc.someEntitySourceTag(1000, value => { seen.push(value); return true }), true)
  assert.deepEqual(seen, ['alpha'])
  const match = () => doc.someEntitySourceTag(1000, value => value === 'beta')
  assert.equal(match(), true)
  assert.equal(doc.someEntitySourceTag(1002, () => true), false)
  await doc.transact('erase target', tx => { tx.eraseObject('tagged') })
  assert.equal(match(), false)
  await doc.undo()
  assert.equal(match(), true)
})

test('raw entity tags are available when dedicated source tags are absent', async () => {
  const doc = KJDocument.create()
  await doc.transact('retained tags', tx => {
    tx.createEntity('PROXY_ENTITY', { originalType: 'SAMPLE', rawTags: [{ code: 1000, value: 'sample' }] })
  })
  assert.equal(doc.someEntitySourceTag(1000, value => value === 'sample'), true)
  assert.throws(() => doc.someEntitySourceTag(1000.5, () => true))
})