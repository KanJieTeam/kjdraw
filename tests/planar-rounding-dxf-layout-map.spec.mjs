import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import {
  exportPlanarContourApproximation, exportPlanarContourFrame, KJValidationError,
  readPlanarContourFrame, verifyPlanarContourApproximationFile, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const { request } = roundingCases().find(c => c.label === 'cross/500000000/4/false')
const units = 'meter'
const boundary = { budget: 'boundary' }

function layoutVariants(data, framed) {
  const eol = data.includes('\r\n') ? '\r\n' : '\n'
  const lines = data.trimEnd().split(eol)
  assert.equal(lines.length % 2, 0)
  const tags = Array.from({ length: lines.length / 2 }, (_, i) => [+lines[2 * i], lines[2 * i + 1]])
  function pointer(name) {
    const i = tags.findIndex(([code, value]) => code === 3 && value === name)
    assert.ok(i >= 0)
    assert.equal(tags[i + 1][0], 350)
    return tags[i + 1]
  }
  const model = pointer('Model'), paper = pointer('Layout1')
  const [a, b] = [model[1], paper[1]]
  assert.notEqual(a, b)
  const serialize = (rows = tags) => rows.flat().join(eol) + data.slice(data.trimEnd().length)
  assert.equal(serialize(), data)

  const links = [pointer('ACAD_LAYOUT'), model, paper]
  const hard = serialize(tags.map(tag => links.includes(tag) ? [360, tag[1]] : tag))

  // A positional reader can use the second subclass even when the real
  // AcDbLayout and all its references are still present and correct.
  const start = tags.findIndex(([code, value], i) => code === 100 && value === 'AcDbLayout' &&
    tags[i + 1]?.[0] === 1 && tags[i + 1][1] === 'Model')
  assert.ok(start > 0)
  assert.deepEqual(tags[start - 1], [100, 'AcDbPlotSettings'])
  function spoof(name) {
    const index = tags.findIndex(([code, value], i) => code === 2 && value === name &&
      tags[i - 1]?.[1] === 'AcDbBlockTableRecord')
    assert.ok(index > 0)
    const record = tags.slice(0, index).findLastIndex(([code]) => code === 0)
    assert.deepEqual(tags[record], [0, 'BLOCK_RECORD'])
    const handle = tags.slice(record, index).find(([code]) => code === 5)?.[1]
    assert.ok(handle)
    const fake = [[100, 'AcDbPlotSettings'], [1, 'Model'], [330, handle]]
    return { name, handle, data: serialize(tags.toSpliced(start, 0, ...fake)) }
  }
  const forged = [spoof('*PAPER_SPACE')]
  if (framed) forged.push(spoof('PLANAR_FRAME'))

  // Swap only the two dictionary pointers, leaving the actual entities untouched.
  model[1] = b
  paper[1] = a
  const swapped = serialize()

  // Complete the same permutation on LAYOUT handles and BLOCK_RECORD references.
  for (const tag of tags) {
    if (tag[0] !== 5 && tag[0] !== 340) continue
    if (tag[1] === a) tag[1] = b
    else if (tag[1] === b) tag[1] = a
  }
  const renumbered = serialize()
  assert.notEqual(renumbered, swapped)
  return { swapped, renumbered, hard, forged }
}

const samples = []
for (const kind of ['world', 'frame']) {
  const framed = kind === 'frame'
  const file = framed ? await exportPlanarContourFrame(request, 'DXF', units)
    : await exportPlanarContourApproximation(request, 'DXF', units, boundary)
  assert.equal(file.status, 'verified_checked', file.reason)
  const proof = framed ? file.frame : file.geometry
  const verify = data => framed ? verifyPlanarContourFrameFile(request, data, 'DXF', units)
    : verifyPlanarContourApproximationFile(request, data, 'DXF', units, boundary)
  const { swapped, renumbered, hard, forged } = layoutVariants(file.data, framed)
  const expected = framed ? ['INSERT'] : proof.contours.map(() => 'LWPOLYLINE')
  samples.push({ swapped, renumbered, hard, forged, expected, verify, proof })

  test(kind + ' accepts consistent DXF layout handle renumbering', async () => {
    assert.deepEqual(await verify(renumbered), proof)
  })
  test(kind + ' accepts group 360 references in the layout dictionaries', async () => {
    assert.deepEqual(await verify(hard), proof)
  })
  for (const { name, data } of forged) {
    test(kind + ' rejects a second AcDbPlotSettings pointing Model at ' + name, async () => {
      await assert.rejects(verify(data), KJValidationError)
    })
    if (framed) test('raw DXF frame reader rejects a false Model owner ' + name, async () => {
      await assert.rejects(readPlanarContourFrame(data, 'DXF', units), KJValidationError)
    })
  }
  test(kind + ' rejects exchanged Model and Layout1 dictionary pointers', async () => {
    await assert.rejects(verify(swapped), KJValidationError)
  })
  if (framed) test('raw DXF frame reader rejects the exchanged pointers', async () => {
    await assert.rejects(readPlanarContourFrame(swapped, 'DXF', units), KJValidationError)
  })
}

test('ezdxf sees an empty model after the swap and rewrites consistent layouts', async t => {
  const oracle = `import io, json, sys, ezdxf
def drawing(text):
    return ezdxf.read(io.StringIO(text, newline=None))
out = []
for swapped, renumbered, hard, forged, expected in json.load(sys.stdin):
    bad, good = drawing(swapped), drawing(renumbered)
    assert expected and [e.dxftype() for e in good.modelspace()] == expected
    assert [e.dxftype() for e in drawing(hard).modelspace()] == expected
    assert len(bad.modelspace()) == 0
    assert [e.dxftype() for e in bad.blocks['*MODEL_SPACE']] == expected
    for case in forged:
        doc = drawing(case['data'])
        model = doc.modelspace()
        assert model.block_record_handle == case['handle']
        assert model.block_record_name.upper() == case['name']
        assert [e.dxftype() for e in doc.blocks['*MODEL_SPACE']] == expected
        if case['name'] == '*PAPER_SPACE':
            assert len(model) == 0
        else:
            assert len(model) and all(e.dxftype() == 'LWPOLYLINE' for e in model)
    buf = io.StringIO()
    good.write(buf)
    out.append(buf.getvalue())
print(json.dumps(out))`
  const child = spawnSync(process.env.KJDRAW_PYTHON || 'python', ['-B', '-c', oracle], {
    input: JSON.stringify(samples.map(s => [s.swapped, s.renumbered, s.hard, s.forged, s.expected])),
    encoding: 'utf8', windowsHide: true,
    env: { ...process.env, PYTHONOPTIMIZE: '0', PYTHONPATH: process.env.KJDRAW_EZDXF_PATH || process.env.PYTHONPATH || '' },
  })
  if (child.error?.code === 'ENOENT' || /No module named ['"]ezdxf['"]/.test(child.stderr || ''))
    return t.skip('Optional ezdxf reader unavailable')
  assert.ifError(child.error)
  assert.equal(child.status, 0, child.stderr)
  const rewritten = JSON.parse(child.stdout)
  assert.equal(rewritten.length, samples.length)
  for (const [i, { verify, proof }] of samples.entries()) assert.deepEqual(await verify(rewritten[i]), proof)
})
