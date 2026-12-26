import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createKJDrawSDK, exportPlanarContourFrame, KJValidationError,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK()
const units = 'meter'
const square = (lo, hi) => ({
  closed: true,
  vertices: [[lo, lo], [hi, lo], [hi, hi], [lo, hi]].map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})
const input = { operation: 'intersection', tolerance: 1e-7, contours: [square(0, 4), square(1, 3)] }
const file = await exportPlanarContourFrame(input, 'KJD', units)
assert.equal(file.status, 'verified_checked', file.reason)

function definition(doc) {
  const insert = Object.values(doc.objects).find(o => o.type === 'INSERT')
  const block = doc.objects[insert.payload.blockRecordId]
  assert.equal(block.type, 'BLOCK_RECORD')
  return block
}

function kjd(flags) {
  const doc = JSON.parse(file.data)
  const { payload } = definition(doc)
  if (flags === undefined) delete payload.dxfFlags
  else payload.dxfFlags = flags
  return JSON.stringify(doc)
}

async function convert(data, from, to) {
  const doc = await sdk.readDocument(data, { format: from })
  return sdk.writeDocument(doc, to === 'DXF' ? { format: to, version: '2018' } : { format: to })
}

// Locate only group 70 on the referenced definition and its table entry.
// The closed LWPOLYLINE also has a group 70 and must retain its value of 1.
function blockFlags(data, expected, replacement = expected, only) {
  const name = definition(JSON.parse(file.data)).name
  const lines = data.split(/\r?\n/)
  const found = []
  for (let i = 0; i < lines.length - 1;) {
    const start = i
    i += 2
    while (i < lines.length - 1 && lines[i] !== '0') i += 2
    const type = lines[start + 1]
    if (type !== 'BLOCK_RECORD' && type !== 'BLOCK') continue
    const tags = []
    for (let j = start + 2; j < i; j += 2) tags.push(j)
    if (!tags.some(j => lines[j] === '2' && lines[j + 1] === name)) continue
    const flag = tags.find(j => lines[j] === '70')
    assert.notEqual(flag, undefined)
    assert.equal(lines[flag + 1], String(expected))
    found.push(type)
    if (only && type !== only) continue
    if (replacement === null) {
      lines.splice(flag, 2)
      i -= 2
    } else lines[flag + 1] = String(replacement)
  }
  assert.deepEqual(found.sort(), ['BLOCK', 'BLOCK_RECORD'])
  return lines.join('\r\n')
}

async function reject(data, format) {
  await assert.rejects(readPlanarContourFrame(data, format, units), KJValidationError)
  await assert.rejects(verifyPlanarContourFrameFile(input, data, format, units), KJValidationError)
}

async function accept(data, format) {
  const decoded = await readPlanarContourFrame(data, format, units)
  assert.deepEqual(decoded.origin, file.frame.origin)
  assert.deepEqual(await verifyPlanarContourFrameFile(input, data, format, units), file.frame)
}

test('missing and zero block flags preserve the exact frame in KJD and DXF', async () => {
  for (const flags of [undefined, 0]) {
    const data = kjd(flags)
    await accept(data, 'KJD')
    const dxf = blockFlags(await convert(data, 'KJD', 'DXF'), 0, flags ?? null)
    await accept(dxf, 'DXF')
    await accept(await convert(dxf, 'DXF', 'KJD'), 'KJD')
  }
})

for (const flags of [1, 2, 4, 8, 16, 32, 64, 128, 255, -1, 0.5, '0', '4', null, false, true, [], {}]) {
  test(`KJD frame rejects block flags ${JSON.stringify(flags)}`, async () => {
    await reject(kjd(flags), 'KJD')
  })
}

test('a nonzero KJD flag cannot round down to zero during parsing', async () => {
  const token = value => kjd('FLAG_TOKEN').replace('"FLAG_TOKEN"', value)
  for (const zero of ['-0', '0.0', '0e5']) await accept(token(zero), 'KJD')
  await reject(token('1e-500'), 'KJD')
})

test('KJD to DXF preserves flag 4 and both frame readers reject it', async () => {
  const data = kjd(4)
  await reject(data, 'KJD')
  const dxf = await convert(data, 'KJD', 'DXF')
  blockFlags(dxf, 4)
  await reject(dxf, 'DXF')
})

for (const type of ['BLOCK_RECORD', 'BLOCK']) {
  test(`DXF frame rejects invalid group 70 on ${type} alone`, async () => {
    const dxf = await convert(file.data, 'KJD', 'DXF')
    for (const value of [4, 'invalid']) await reject(blockFlags(dxf, 0, value, type), 'DXF')
  })
}

test('DXF to KJD preserves flag 4 and both frame readers reject it', async () => {
  const original = await exportPlanarContourFrame(input, 'DXF', units)
  assert.equal(original.status, 'verified_checked', original.reason)
  const dxf = blockFlags(original.data, 0, 4)
  await reject(dxf, 'DXF')
  const data = await convert(dxf, 'DXF', 'KJD')
  assert.equal(definition(JSON.parse(data)).payload.dxfFlags, 4)
  await reject(data, 'KJD')
})
