import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import {
  exportPlanarContourApproximation, exportPlanarContourFrame, KJValidationError,
  verifyPlanarContourApproximationFile, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const { request } = roundingCases()[0]
const samples = []

function variants(data) {
  const eol = data.includes('\r\n') ? '\r\n' : '\n'
  const lines = data.trimEnd().split(eol), records = []
  for (let i = 0; i < lines.length; i += 2) {
    if (+lines[i] === 0) records.push([])
    records.at(-1).push([+lines[i], lines[i + 1]])
  }
  const serialize = (...edits) => {
    const values = new Map(edits)
    return records.flat().flatMap(tag => [tag[0], values.get(tag) ?? tag[1]]).join(eol) + eol
  }
  assert.equal(serialize(), data)
  const find = (type, code, name) => records.find(r => r[0][1] === type &&
    r.some(([c, v]) => c === code && v === name))
  const model = find('LAYOUT', 1, 'Model')
  const paper = find('BLOCK_RECORD', 2, '*PAPER_SPACE')
  const map = find('DICTIONARY', 3, 'Model')
  const name = model.findIndex(([c, v]) => c === 1 && v === 'Model')
  const link = paper.findIndex(([c]) => c === 340)
  assert.ok(name > 0 && link > 0)

  // Only the AcDbLayout 330 points to the block. Earlier 330s include the owner.
  const block = model.slice(name + 1).find(([c]) => c === 330)
  const upper = [model[name], 'MODEL']
  const paddedBlock = [block, block[1] + ' '], paddedLayout = [paper[link], paper[link][1] + ' ']
  const padded = {
    both: serialize(upper, paddedBlock, paddedLayout),
    model330: serialize(upper, paddedBlock),
    paper340: serialize(upper, paddedLayout),
  }
  const sheet = find('LAYOUT', 1, 'Layout1')
  const rename = (r, code) => [r.find(([c, v]) => c === code && v === 'Layout1'), ' Sheet A ']
  const names = [serialize(upper), serialize([model[name], 'mOdEl'], rename(map, 3), rename(sheet, 1))]

  // Hide the Model name and the paper block's layout pointer without touching ENTITIES.
  const bad = [[101, 'Embedded Object'], [1001, 'ACAD']].map(marker => {
    model.splice(name, 0, marker)
    paper.splice(link, 0, marker)
    const both = serialize()
    model.splice(name, 1)
    const paperOnly = serialize()
    paper.splice(link, 1)
    model.splice(name, 0, marker)
    const modelOnly = serialize()
    model.splice(name, 1)
    return { code: marker[0], modelOnly, paperOnly, both }
  })

  for (const r of [model, paper, map]) r.push([1001, 'ACAD'], [1000, 'sample'])
  const xdata = serialize()
  // The extension's 360 precedes AcDbDictionary and is not a layout entry.
  const seed = records[0].find((_, i, r) => r[i - 1]?.[1] === '$HANDSEED')
  const id = seed[1]
  seed[1] = (parseInt(id, 16) + 1).toString(16).toUpperCase()
  const owner = map.findIndex(([c]) => c === 5)
  map.splice(owner + 1, 0, [102, '{ACAD_XDICTIONARY'], [360, id], [102, '}'])
  assert.deepEqual(records.at(-2)[0], [0, 'ENDSEC'])
  records.splice(-2, 0, [[0, 'DICTIONARY'], [5, id], [330, map[owner][1]],
    [100, 'AcDbDictionary'], [280, 1], [281, 1]])
  return { bad, padded, names, xdata, extended: serialize() }
}

for (const [kind, save, verify] of [
  ['world', exportPlanarContourApproximation, verifyPlanarContourApproximationFile],
  ['frame', exportPlanarContourFrame, verifyPlanarContourFrameFile],
]) {
  const file = await save(request, 'DXF', 'meter')
  assert.equal(file.status, 'verified_checked', file.reason)
  const proof = file.geometry ?? file.frame
  const check = data => verify(request, data, 'DXF', 'meter')
  const { bad, padded, names, xdata, extended } = variants(file.data)
  const expected = kind === 'frame' ? ['INSERT'] : proof.contours.map(() => 'LWPOLYLINE')
  samples.push([extended, names, [...bad.map(b => b.both), padded.both], expected])
  test(kind + ' accepts mixed-case Model and spaces in paper layout names', async () => {
    for (const text of names) assert.deepEqual(await check(text), proof)
  })
  for (const [key, text] of Object.entries(padded)) {
    test(kind + ' rejects trailing spaces on layout handles ' + key, async () => {
      await assert.rejects(check(text), KJValidationError)
    })
  }
  test(kind + ' accepts trailing layout XDATA and a leading 102 extension dictionary', async () => {
    assert.deepEqual(await check(xdata), proof)
    assert.deepEqual(await check(extended), proof)
  })
  for (const { code, ...cases } of bad) {
    test(kind + ' rejects premature DXF group ' + code + ' in layout links', async () => {
      for (const [key, text] of Object.entries(cases))
        await assert.rejects(check(text), KJValidationError, key)
    })
  }
}

test('ezdxf resolves truncated or space-padded layout links to empty paper space', t => {
  const oracle = `import io, json, sys, ezdxf
def read(text):
    return ezdxf.read(io.StringIO(text, newline=None))
for extended, names, cases, expected in json.load(sys.stdin):
    good = read(extended)
    assert expected and [e.dxftype() for e in good.modelspace()] == expected
    assert good.rootdict['ACAD_LAYOUT'].has_extension_dict
    assert good.modelspace().dxf_layout.has_xdata('ACAD')
    for text in names:
        model = read(text).modelspace()
        assert model.block_record_name.upper() == '*MODEL_SPACE'
        assert [e.dxftype() for e in model] == expected
    assert ' Sheet A ' in read(names[1]).layouts.names()
    for text in cases:
        doc = read(text)
        assert doc.modelspace().block_record_name.upper() == '*PAPER_SPACE'
        assert len(doc.modelspace()) == 0
        assert [e.dxftype() for e in doc.blocks['*MODEL_SPACE']] == expected`
  const child = spawnSync(process.env.KJDRAW_PYTHON || 'python', ['-B', '-c', oracle], {
    input: JSON.stringify(samples), encoding: 'utf8', windowsHide: true,
    env: { ...process.env, PYTHONOPTIMIZE: '0', PYTHONPATH: process.env.KJDRAW_EZDXF_PATH || process.env.PYTHONPATH || '' },
  })
  if (child.error?.code === 'ENOENT' || /No module named ['"]ezdxf['"]/.test(child.stderr || ''))
    return t.skip('Optional ezdxf reader unavailable')
  assert.ifError(child.error)
  assert.equal(child.status, 0, child.stderr)
})
