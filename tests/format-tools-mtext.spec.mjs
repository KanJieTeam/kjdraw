import assert from 'node:assert/strict'
import test from 'node:test'
import { layoutCanvasMText } from '../packages/kjdraw-sdk/src/geometry/canvas-mtext.js'
import { layoutCadMText } from '../packages/kjdraw-sdk/src/geometry/text-layout.js'
const source = (text) => Object.freeze({ text, position: [0, 0], height: 2 })
const layout = (text) => layoutCanvasMText(source(text))
test('only bounded, empty font and colour scopes recover in the preview', () => {
  const text = '{\\fExample|b0|i0|c0;\\C3;'
  const result = layout(text)
  assert.equal(result.text, text)
  assert.deepEqual(result.approximations, ['unterminated-local-font-scope'])
  assert.equal(result.lines.flatMap((row) => row.runs).length, 0)
  assert.throws(() => layoutCadMText(source(text)))
  for (const bad of [
    text + 'x',
    '{' + text,
    '{\\C1;',
    '\\Funsafe',
    '{\\fhttp://example.invalid|c0;\\C3;',
    '\\pxi1,tbad;abc',
    '\\pt1;\tA',
  ])
    assert.throws(() => layout(bad))
})
test('MTEXT preview renders scoped underlines and validates unused tab stops', () => {
  const raw = '\\pxi1,t2,4;\\LNote\\l 2\\P\\ptz;end'
  const out = layout(raw)
  assert.equal(out.text, raw)
  assert.equal(out.lines[0].runs[0].left, 2)
  assert.ok(out.lines[0].runs[0].bar.offset < 0)
  assert.equal(out.lines[0].runs[1].bar, undefined)
  assert.equal(out.lines[1].text, 'end')
  assert.deepEqual(layout('{\\fFont·A|b0|i0|c0;abc}').approximations, ['local-font-fallback'])
  assert.throws(() => layout('{\\furl(foo)|c0;abc}'))
})
