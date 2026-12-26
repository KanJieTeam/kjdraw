import assert from 'node:assert/strict'
import test from 'node:test'
import {
  exportPlanarContourFrame, KJValidationError, readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const units = 'meter'
const ring = points => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

function sample(n) {
  const y = 2 - 2 ** -n
  return {
    operation: 'difference', tolerance: 1e-7,
    contours: [
      ring([[0, 0], [1e-7, 2 ** -52], [2, -(2 ** 23)], [4, 0], [4, 2], [2 + 2 ** -51, 2], [0, 2]]),
      ring([[Number.MIN_VALUE, 2], [1, y], [2, 2], [3, y], [4 - 2 ** -51, 2], [2, 0.5]]),
    ],
  }
}

// Inject tokens after serialization so binary64 rounding cannot erase the mutation.
function scaleText(original, key, tokens) {
  const doc = structuredClone(original)
  const insert = Object.values(doc.objects).find(o => o.type === 'INSERT')
  assert.deepEqual(insert.payload.scale, [1, 1, 1])
  insert.payload.scale = 'INSERT_SCALE'
  const data = JSON.stringify(doc).replace('"scale":"INSERT_SCALE"', '"' + key + '" : [ ' + tokens.join(', ') + ' ]')
  assert.deepEqual(JSON.parse(data), original)
  return data
}

for (const n of [48, 49, 50, 51, 52]) {
  test('KJD frame checks exact INSERT scale tokens at n=' + n, async t => {
    const request = sample(n)
    const file = await exportPlanarContourFrame(request, 'KJD', units)
    assert.equal(file.status, 'verified_checked', file.reason)
    const original = JSON.parse(file.data)
    const read = data => readPlanarContourFrame(data, 'KJD', units)
    const verify = data => verifyPlanarContourFrameFile(request, data, 'KJD', units)
    const baseline = await read(file.data)

    for (const [key, tokens] of [
      ['scale', ['1e0', '1.000', '0.1e1']],
      ['\\u0073cale', ['10e-1', '0.0100E+02', '1.0e-0']],
    ]) await t.test('accepts exact unity under ' + key, async () => {
      const data = scaleText(original, key, tokens)
      assert.deepEqual(await read(data), baseline)
      assert.deepEqual(await verify(data), file.frame)
    })

    for (const [key, token] of [
      ['scale', '1.00000000000000001'],
      ['\\u0073cale', '0.99999999999999999'],
      ['sc\\u0061le', '100000000000000001e-17'],
    ]) for (const axis of [0, 1, 2]) {
      await t.test('rejects ' + key + '[' + axis + '] = ' + token, async () => {
        const tokens = ['1', '1', '1']
        tokens[axis] = token
        const data = scaleText(original, key, tokens)
        await assert.rejects(read(data), KJValidationError)
        await assert.rejects(verify(data), KJValidationError)
      })
    }

    await t.test('ignores unrelated scale arrays in extensions and custom metadata', async () => {
      const doc = structuredClone(original)
      const insert = Object.values(doc.objects).find(o => o.type === 'INSERT')
      insert.extension.scale = [1, 'EXTRA_SCALE', 1]
      doc.metadata.custom.scale = ['EXTRA_SCALE', 1, 1]
      const data = JSON.stringify(doc).replaceAll('"EXTRA_SCALE"', '1.00000000000000001')
      assert.deepEqual(await read(data), baseline)
      assert.deepEqual(await verify(data), file.frame)
    })
  })
}
