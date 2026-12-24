import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createKJDrawSDK } from '../packages/kjdraw-sdk/src/index.js'
import { reviewDrawingFiles, writeReviewReport } from '../examples/drawing-review/report.mjs'

const hiddenText = 'EXCLUDED-SHEET-THIRTY'
const options = { units: 'millimeter', scope: 'model', identity: 'semantic' }

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'kjdraw-report-privacy-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const before = join(root, 'source.kjd'), out = join(root, 'review')
  const sdk = createKJDrawSDK(), document = sdk.createDocument({ units: 'millimeter' })
  const base = document.getTable('layers').records[0]
  await document.transact('Separate review and context layers', tx => {
    const layer = tx.upsertTableRecord('layers', { name: 'Context', payload: structuredClone(base.payload) })
    tx.createEntity('LINE', { start: [0, 0, 0], end: [50, 0, 0], layerId: base.id })
    tx.createEntity('TEXT', { position: [2, 4, 0], text: hiddenText, height: 1, layerId: layer.id })
  })
  await writeFile(before, await sdk.writeDocument(document, { format: 'KJD' }))
  return { before, out, layers: [base.name] }
}

async function contents(out) {
  const files = (await readdir(out)).sort()
  return Promise.all(files.map(async file => [file, await readFile(join(out, file), 'utf8')]))
}

test('layer filters omit full-layout previews for both revisions and avoid excluded coordinate hints', async t => {
  const { before, out, layers } = await fixture(t)
  const original = await readFile(before)
  const full = await reviewDrawingFiles({ before, ...options, window: [-5, -5, 60, 20] })
  assert.ok(full.drawings[0].previews[0].svg.includes(hiddenText))
  const report = await reviewDrawingFiles({ before, after: before, ...options, layers })
  assert.equal(report.comparison.counts.unchanged, 1)
  for (const drawing of report.drawings) {
    assert.equal(drawing.coverage.selectedEntities, 1)
    assert.equal(drawing.coverage.excludedEntities, 1)
    assert.equal(drawing.previews[0].window, null)
    assert.equal(drawing.previews[0].svg, null)
    assert.equal(drawing.previews[0].report.status, 'unavailable')
  }
  await writeReviewReport(report, out)
  const files = await contents(out)
  assert.deepEqual(files.map(([name]) => name), ['findings.csv', 'report.html', 'report.json'])
  for (const [, content] of files) assert.ok(!content.includes(hiddenText))
  assert.match(await readFile(join(out, 'report.html'), 'utf8'), /Layer-filtered reports omit previews/u)
  assert.deepEqual(await readFile(before), original)
})

test('refresh refuses leftover previews before any replacements and preserves unrelated files', async t => {
  const { before, out, layers } = await fixture(t)
  const previous = await reviewDrawingFiles({ before, after: before, ...options })
  await writeReviewReport(previous, out)
  await writeFile(join(out, 'notes.svg'), 'unrelated')
  await writeReviewReport(previous, out)
  const saved = await contents(out)
  assert.ok(saved.some(([name]) => name === 'after-1.svg'))
  assert.ok(saved.some(([name, value]) => name === 'notes.svg' && value === 'unrelated'))
  for (const change of [{}, { after: before, layers }]) {
    const next = await reviewDrawingFiles({ before, ...options, ...change })
    await assert.rejects(writeReviewReport(next, out), /new report directory/u)
    assert.deepEqual(await contents(out), saved)
  }
})
