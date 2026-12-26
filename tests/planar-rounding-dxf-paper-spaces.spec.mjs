import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createKJDrawSDK, exportPlanarContourApproximation, exportPlanarContourFrame,
  verifyPlanarContourApproximationFile, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const sdk = createKJDrawSDK()
const { request } = roundingCases().find(c => c.label === 'cross/500000000/4/false')
const units = 'meter', boundary = { budget: 'boundary' }
const dxf = { format: 'DXF', version: '2018' }

function withoutObjects(data) {
  // Drop the layout pointers together with their target objects.
  const text = data.replaceAll('\r', '')
    .replace(/^0\nSECTION\n2\nOBJECTS\n[\s\S]*?^0\nENDSEC\n/m, '')
    .replace(/^340\n[0-9a-f]+\n/gim, '')
  assert.doesNotMatch(text, /^OBJECTS$/m)
  return text
}

for (const kind of ['world', 'frame']) {
  test(kind + ' preserves the contour proof across DXF and KJD paper spaces', async t => {
    const framed = kind === 'frame'
    const file = framed ? await exportPlanarContourFrame(request, 'DXF', units)
      : await exportPlanarContourApproximation(request, 'DXF', units, boundary)
    assert.equal(file.status, 'verified_checked', file.reason)
    const proof = framed ? file.frame : file.geometry
    const verify = (data, format) => framed ? verifyPlanarContourFrameFile(request, data, format, units)
      : verifyPlanarContourApproximationFile(request, data, format, units, boundary)

    const doc = await sdk.readDocument(file.data, { format: 'DXF' })
    await doc.transact('Add empty paper layout', tx => tx.createLayout({ name: 'Sheet 2' }))
    const multi = await sdk.writeDocument(doc, dxf)
    assert.match(multi, /^\*PAPER_SPACE_2$/m)
    for (const [label, initial, count] of [
      ['*PAPER_SPACE_2', multi, 2],
      ['*PAPER_SPACE2', multi.replaceAll('*PAPER_SPACE_2', '*PAPER_SPACE2'), 2],
      ['two paper spaces without OBJECTS', withoutObjects(multi), 2],
      ['one paper space without OBJECTS', withoutObjects(file.data), 1],
    ]) await t.test(label, async () => {
      let data = initial
      assert.deepEqual(await verify(data, 'DXF'), proof)
      for (let pass = 1; pass <= 3; pass++) {
        const drawing = await sdk.readDocument(data, { format: 'DXF' })
        const kjd = await sdk.writeDocument(drawing, { format: 'KJD' })
        assert.deepEqual(await verify(kjd, 'KJD'), proof, 'KJD pass ' + pass)
        const reopened = await sdk.readDocument(kjd, { format: 'KJD' })
        assert.equal(reopened.spaces.paperSpaceIds.length, count)
        if (initial.includes('OBJECTS'))
          assert.ok(reopened.spaces.layoutIds.some(id => reopened.getObject(id).name === 'Sheet 2'))
        data = await sdk.writeDocument(reopened, dxf)
        assert.deepEqual(await verify(data, 'DXF'), proof, 'DXF pass ' + pass)
      }
    })
  })
}
