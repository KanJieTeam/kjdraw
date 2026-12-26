import { createKJDrawEditor, createKJDrawSDK } from '../../packages/kjdraw-sdk/src/index.js'

const zh = new URLSearchParams(location.search).get('lang') === 'zh'
const $ = id => document.getElementById(id)
if (zh) {
  document.documentElement.lang = 'zh-CN'
  document.title = 'KJDraw · 图纸分析'
  for (const el of document.querySelectorAll('[data-zh]')) el.textContent = el.dataset.zh
  document.querySelector('nav').setAttribute('aria-label', '几何操作')
  $('lang').href = '?lang=en'
  $('reset').href = '?lang=zh'
  $('docs').href += '?lang=zh'
}
async function start() {
  const sdk = createKJDrawSDK()
  const doc = sdk.createDocument({ documentId: 'washer', units: 'millimeter' })
  const circles = []
  await doc.transact('Draw washer sources', tx => {
    for (const radius of [20, 8]) circles.push(tx.createEntity('CIRCLE', { center: [0, 0, 0], radius }).id)
    tx.createEntity('LINE', { start: [-28, 0, 0], end: [28, 0, 0] })
  })
  const editor = createKJDrawEditor('#editor', {
    sdk, document: doc, locale: zh ? 'zh-CN' : 'en', title: zh ? '垫圈 · 毫米' : 'Washer · mm',
    layout: 'compact', toolbar: false, layers: false, properties: false, grid: false,
  })
  await editor.ready
  editor.fit()
  const original = doc.listEntities().map(e => e.id)
  function sync() {
    const drawing = editor.document
    $('status').textContent = (zh ? '图元 ' : 'Entities ') + drawing.listEntities().length + '   ·   REV ' + drawing.revision
    $('undo').disabled = !drawing.history.canUndo
    $('redo').disabled = !drawing.history.canRedo
    $('network').disabled = drawing !== doc || !original.every(id => drawing.getObject(id))
    $('washer').disabled = drawing !== doc || !circles.every(id => drawing.getObject(id))
    $('check').disabled = false
  }
  function action(id, task) {
    $(id).onclick = async () => {
      try { await task(); sync() }
      catch (error) { $('status').textContent = error.message }
    }
  }
  action('washer', async () => {
    await editor.setSelection(circles)
    editor.workbench.openInspection({ view: 'contours', operation: 'difference', preview: true })
  })
  action('network', async () => {
    await editor.setSelection(original)
    editor.workbench.openInspection({ view: 'network', preview: true })
  })
  action('check', () => editor.workbench.openInspection({ view: 'dxf', preview: true }))
  action('undo', () => editor.undo())
  action('redo', () => editor.redo())
  editor.on('change', sync)
  editor.on('documentchange', sync)
  sync()
}
start().catch(error => { $('status').textContent = error.message })
