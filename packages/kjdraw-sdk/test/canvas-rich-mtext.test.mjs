import assert from 'node:assert/strict'
import test from 'node:test'
import { createKJDrawSDK } from '../src/sdk.js'
import { aciColor, KJCanvasRenderer } from '../src/canvas-renderer.js'
import { layoutCanvasMText } from '../src/geometry/canvas-mtext.js'
import { layoutCadMText } from '../src/geometry/text-layout.js'
import { displayedEntityBounds, hitTestDisplayedEntity } from '../src/selection-geometry.js'

const payload = text => ({ text, height: 2, position: [10, 12, 0], attachmentPoint: 1 })
const measure = (text, height) => [...text].length * height

test('canvas rich paragraphs align and restore scoped font, width, color and height', () => {
  const raw = '\\pxsm1,qc;A{\\fArial|b1|i1|c134|p34;\\C1;\\W0.5;\\H1.5x;工}B\\P\\pq*;C'
  const layout = layoutCanvasMText({ ...payload(raw), width: 20 }, {}, measure)
  assert.equal(layout.text, raw)
  assert.deepEqual(layout.lines.map(line => line.text), ['A工B', 'C'])
  const [a, b, c] = layout.lines[0].runs
  assert.equal(a.left, (20 - 5.5) / 2)
  assert.equal(b.left, a.left + 2)
  assert.equal(b.width, 1.5)
  assert.equal(b.format.color, 1)
  assert.equal(b.format.fontStyle, 'italic bold ')
  assert.match(b.family, /^"Arial"/)
  assert.equal(c.left, b.left + 1.5)
  assert.equal(c.format.height, 2)
  assert.equal(c.format.color, undefined)
  assert.equal(c.family, a.family)
  assert.equal(layout.lines[1].left, 0)
  assert.throws(() => layoutCadMText(payload(raw)), /Rich MTEXT/, 'strict export layout must not strip controls')
})

test('local font controls accept DXF charset hints without pitch and uppercase F', () => {
  const raw = '{\\FStandard;\\H0.5x;\\S^ 2;}{\\FArial|c0;A}{\\fArial|b1|i0|c134;B}C'
  const layout = layoutCanvasMText(payload(raw), {}, measure)
  const [sub, normal, bold, restored] = layout.lines[0].runs
  assert.equal(sub.text, '2')
  assert.equal(sub.format.height, 1)
  assert.match(normal.family, /^"Arial"/)
  assert.equal(bold.format.fontStyle, 'bold ')
  assert.equal(restored.format.fontStyle, '')
  assert.throws(() => layoutCadMText(payload(raw)), /Rich MTEXT/)
})

test('fraction bars span both centered rows and do not bleed into plain text', () => {
  const [n, d, next] = layoutCanvasMText(payload('\\S1/20;X'), {}, measure).lines[0].runs
  assert.equal(n.left, 1)
  assert.equal(d.left, 0)
  assert.equal(n.offset, 3)
  assert.deepEqual(n.bar, { left: 0, width: 4, offset: 2.5 })
  assert.equal(d.bar, undefined)
  assert.equal(next.left, 4)
  assert.equal(next.bar, undefined)
  assert.equal(layoutCanvasMText(payload('\\S 1 / 2 ;'), {}, measure).lines[0].runs[0].width, 6)
})

test('caret tolerance stacks share horizontal space and respect vertical alignment', () => {
  const raw = '\\A1;X{\\H0.7x;\\S+2^ -1;}Y'
  const layout = layoutCanvasMText(payload(raw), {}, measure)
  const [x, upper, lower, y] = layout.lines[0].runs
  assert.equal(upper.text, '+2')
  assert.equal(lower.text, '-1')
  assert.equal(upper.left, lower.left)
  assert.equal(upper.offset - lower.offset, 1.4)
  assert.ok(upper.offset > x.offset && x.offset > lower.offset)
  assert.equal(y.left, lower.left + 2.8)
  assert.equal(layout.lines[0].width, 6.8)
})

test('paragraph indents, tracking and wrapping keep whole Unicode scalars and finite bounds', () => {
  for (let attachmentPoint = 1; attachmentPoint <= 9; attachmentPoint++) {
    const layout = layoutCanvasMText({ ...payload('\\pxi0.5;\\T0.95;中😀A'), width: 5, attachmentPoint, rotation: .3 }, {}, measure)
    assert.deepEqual(layout.lines.map(line => line.text), ['中😀', 'A'])
    assert.equal(layout.lines[0].runs[1].left - layout.lines[0].runs[0].left, 1.9)
    assert.ok(layout.corners.flat().every(Number.isFinite))
  }
})

test('canvas rich layout keeps the plain contract and rejects unsupported, unsafe or oversized controls', () => {
  for (const raw of ['{\\fArial;abc}\\Px', 'literal \\\\H and \\{test\\}']) {
    const plain = layoutCadMText(payload(raw))
    assert.deepEqual(layoutCanvasMText(payload(raw)).lines.map(line => line.text), plain.lines.map(line => line.text))
  }
  for (const raw of ['\\C5;\\f../evil.ttf;A', '\\furl(x)|b1|i0|c0|p0;a', '\\fArial|b1;A', '\\C999;x',
    '\\H2x;x\\X', '\\A3;x', '\\W0;A', '\\pxqj;A', '\\S1/;', '\\S1/2/3;', '\\S /2;', '\\S1#2;', '\\Fbad|c256;X', '\\F../font;X', '\\S^ ;', '\\TInfinity;X', '\\C1;\\fA',
    '\\A0;' + '{'.repeat(9) + 'X' + '}'.repeat(9), '\\A0;' + 'X'.repeat(65536), '\\C1;X'.repeat(4097),
    '\\C1;' + 'X\\P'.repeat(4096)]) {
    assert.throws(() => layoutCanvasMText(payload(raw)), /MTEXT/)
  }
})

test('renderer paints formatted text in a block, preserves selection highlights and leaves the source untouched', async () => {
  const sdk = createKJDrawSDK(), document = sdk.createDocument()
  const raw = '{\\fArial|b1|i0|c134|p34;\\W0.8;\\C1;CAM}B'
  let insert
  await document.transact('add', tx => {
    const block = tx.upsertTableRecord('blockRecords', { name: 'sample', type: 'BLOCK_RECORD', payload: { basePoint: [0,0,0] } })
    tx.createEntity('MTEXT', payload(raw), { ownerId: block.id })
    insert = tx.createEntity('INSERT', { blockRecordId: block.id, position: [20,0,0], scale: [2,2,1] })
  })
  const calls = [], scales = []
  const context = new Proxy({
    measureText: text => ({ width: text.length * 2, actualBoundingBoxAscent: 2 }),
    fillText(text) { calls.push({ text, color: this.fillStyle, font: this.font }) },
    scale(x, y) { scales.push([x, y]) },
  }, { get: (target, key) => target[key] ?? (() => {}) })
  const canvas = { width: 640, height: 400, clientWidth: 640, clientHeight: 400, getContext: () => context,
    getBoundingClientRect: () => ({ width: 640, height: 400 }) }
  const before = document.serialize()
  const renderer = new KJCanvasRenderer(canvas, { document, grid: false, pixelRatio: 1, selectionColor: '#112233' })
  try {
    calls.length = scales.length = 0
    const report = renderer.render()
    assert.equal(report.unsupported, 0)
    assert.equal(report.approximated, 1)
    assert.deepEqual(calls.map(c => c.text), ['CAM', 'B'])
    assert.equal(calls[0].color, aciColor(1))
    assert.notEqual(calls[1].color, calls[0].color)
    assert.match(calls[0].font, /^bold /)
    assert.deepEqual(scales, [[.8, 1]])
    const bounds = displayedEntityBounds(document, insert)
    assert.ok(bounds && bounds[0] === 40 && bounds[2] > 40)
    assert.equal(hitTestDisplayedEntity(document, insert, [41, 23], .01), true)
    calls.length = 0
    renderer.setSelection([insert.id])
    assert.deepEqual(calls.map(c => c.color), ['#112233', '#112233'])
    assert.equal(document.serialize(), before)
  } finally { renderer.dispose() }
})
