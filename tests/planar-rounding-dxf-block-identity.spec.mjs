import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import {
  exportPlanarContourFrame, KJValidationError, readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const { request } = roundingCases().find(c => c.label === 'cross/500000000/4/false')
const units = 'meter'
const file = await exportPlanarContourFrame(request, 'DXF', units)
assert.equal(file.status, 'verified_checked', file.reason)
const read = data => readPlanarContourFrame(data, 'DXF', units)
const verify = data => verifyPlanarContourFrameFile(request, data, 'DXF', units)
const baseline = await read(file.data)
assert.equal(baseline.localContours.length, 2)

// Edit only the frame block names. Preserve handles, coordinates and space definitions.
const fields = ['BLOCK_RECORD 2', 'BLOCK 2', 'BLOCK 3', 'INSERT 2']
const eol = file.data.includes('\r\n') ? '\r\n' : '\n'
const lines = file.data.split(eol)
const slots = new Map()
for (let i = 0, type; i + 1 < lines.length; i += 2) {
  const code = Number(lines[i])
  if (code === 0) type = lines[i + 1]
  if (lines[i + 1] === 'PLANAR_FRAME') slots.set(type + ' ' + code, i + 1)
}
assert.deepEqual(new Set(slots.keys()), new Set(fields))
function drawing(names) {
  const copy = lines.slice()
  for (const [i, field] of fields.entries()) copy[slots.get(field)] = names[i]
  return copy.join(eol)
}

const samples = []
for (const [mixed, alias] of [
  [['pin', 'Pin', 'PIN', 'pIn'], 'pın'],
  [['mass', 'Mass', 'MASS', 'mAss'], 'maß'],
]) {
  const name = mixed[0]
  assert.equal(name.toUpperCase(), alias.toUpperCase())
  const ascii = fields.map(() => name)
  const good = drawing(mixed)
  const uniform = drawing(fields.map(() => alias))
  const block = drawing(ascii.with(1, alias).with(2, alias))
  samples.push([good, uniform, drawing(ascii.with(3, alias)), block])

  test('DXF resolves mixed ASCII case and consistent Unicode names for ' + name, async () => {
    for (const data of [good, uniform]) {
      assert.deepEqual(await read(data), baseline)
      assert.deepEqual(await verify(data), file.frame)
    }
  })

  const changes = fields.map((field, i) => [field, drawing(ascii.with(i, alias))])
  changes.push(['BLOCK 2 and 3', block])
  for (const [field, data] of changes) {
    test('DXF rejects ' + alias + ' in ' + field + ' when the other records reference ' + name, async () => {
      await assert.rejects(read(data), KJValidationError)
      await assert.rejects(verify(data), KJValidationError)
    })
  }
}

test('ezdxf distinguishes a missing INSERT target from an empty referenced block', t => {
  const oracle = `import io, json, sys, ezdxf
def insert(text):
    doc = ezdxf.read(io.StringIO(text, newline=None))
    entity, = doc.modelspace()
    assert entity.dxftype() == 'INSERT'
    return entity
for mixed, uniform, missing, empty in json.load(sys.stdin):
    for text in (mixed, uniform):
        assert [e.dxftype() for e in insert(text).virtual_entities()] == ['LWPOLYLINE'] * 2
    assert insert(missing).block() is None
    assert list(insert(empty).virtual_entities()) == []`
  const child = spawnSync(process.env.KJDRAW_PYTHON || 'python', ['-B', '-X', 'utf8', '-c', oracle], {
    input: JSON.stringify(samples), encoding: 'utf8', windowsHide: true,
    env: { ...process.env, PYTHONOPTIMIZE: '0', PYTHONPATH: process.env.KJDRAW_EZDXF_PATH || process.env.PYTHONPATH || '' },
  })
  if (child.error?.code === 'ENOENT' || /No module named ['"]ezdxf['"]/.test(child.stderr || ''))
    return t.skip('Optional ezdxf reader unavailable')
  assert.ifError(child.error)
  assert.equal(child.status, 0, child.stderr)
})
