import test from 'node:test'
import assert from 'node:assert/strict'
import { findSnapCandidates, prepareSnapIndex } from '../src/snapping.js'

test('mixed point and insertion bounds agree with a full scan and skip distant records', async () => {
  const types = ['POINT', 'INSERT', 'TEXT', 'MTEXT', 'ATTDEF', 'ATTRIB', 'IMAGE', 'TABLE']
  let reads = 0
  const data = Array.from({length: 2048}, (_, i) => ({
    id: String(i), type: types[i % types.length],
    payload: { position: [i >> 3, 1, 0], get visible() { reads++; return true } },
  }))
  const doc = list => ({
    listEntities: () => list, spaces: { modelSpaceId: 'm' }, revision: 1, getTable: () => ({ records: [] }),
  })
  const indexed = doc(Object.freeze(data)), full = doc(data.slice())
  assert.ok(await prepareSnapIndex(indexed))
  for (const x of [0, 0.25, 32.5, 255, -1, 1e8]) {
    const options = { radius: 0.5, excludeEntityIds: ['4'] }
    const expected = findSnapCandidates(full, [x, 1], options)
    reads = 0
    assert.deepEqual(findSnapCandidates(indexed, [x, 1], options), expected)
    assert.ok(reads <= 16, 'unrelated inserts should not reach candidate generation')
  }
  const updated = data.slice()
  updated[511] = { ...data[511], payload: { position: [999, 1, 0] } }
  assert.equal(findSnapCandidates(doc(Object.freeze(updated)), [999, 1], {radius: 1})[0].entityIds[0], '511')
})
