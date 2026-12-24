import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const base = new URL('../docs/media/lower-manhattan/', import.meta.url)
const load = file => readFile(new URL(file, base))

test('Lower Manhattan video and source attribution match the recorded run', async () => {
  const run = JSON.parse(await load('run.json'))
  const { screenCapture, file, timing } = run
  for (const [name, expected] of [['fit.png', screenCapture.posterSHA256], ['open-edit.webm', screenCapture.publishedSHA256]]) {
    assert.equal(createHash('sha256').update(await load(name)).digest('hex'), expected)
  }
  assert.equal(screenCapture.speed, 1)
  assert.equal(run.objectSnap, false)
  assert.equal(file.count, 107213)
  assert.equal(Object.values(run.conversion.layers).reduce((n, x) => n + x, 0), file.count)
  assert.equal(run.independentRead.modelSpace, file.count)
  assert.ok(timing.previewFrames > 1 && timing.firstPreviewMs < timing.editableMs)
  assert.deepEqual(run.checks.map(c => c.moved), [false, true, false, true, false, false])
  for (const check of run.checks) {
    assert.deepEqual(check.handles, run.checks[0].handles)
    assert.equal(check.sourceVerticesMatched, 16)
  }
  for (const page of ['index.html', 'zh.html']) {
    const html = (await load(page)).toString()
    assert.ok(html.includes('src="open-edit.webm"'))
    assert.ok(html.includes('poster="fit.png"'))
    for (const id of Object.values(run.sources)) assert.ok(html.includes('https://data.cityofnewyork.us/d/' + id))
  }
})
