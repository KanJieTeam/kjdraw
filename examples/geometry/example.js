import {
  createKJDrawEditor, createKJDrawSDK, extractRegions, fillRegion,
} from '../../packages/kjdraw-sdk/src/index.js'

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
  const format = new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US', { maximumFractionDigits: 4 })
  const fillLabel = $('fill').textContent
  let preview, hatchId, filling = false, request = 0

  function updateFill() {
    const filled = editor.document === doc && hatchId && doc.getObject(hatchId)
    $('fill').disabled = !preview || filling || !!filled
    $('fill').textContent = filled ? (zh ? '已填充' : 'Filled') : fillLabel
  }

  async function sync() {
    const current = ++request
    const drawing = editor.document
    $('status').textContent = (zh ? '图元 ' : 'Entities ') + drawing.listEntities().length + '   ·   REV ' + drawing.revision
    $('undo').disabled = !drawing.history.canUndo
    $('redo').disabled = !drawing.history.canRedo
    $('network').disabled = drawing !== doc || !original.every(id => drawing.getObject(id))
    $('washer').disabled = drawing !== doc || !circles.every(id => drawing.getObject(id))
    $('check').disabled = false
    preview = null
    updateFill()
    $('area').textContent = '—'
    $('holes').textContent = ''
    if ($('washer').disabled) return
    try {
      // The centerline participates in Analyze regions only. Resolve the
      // annulus from its hole on every revision, never by a saved face index.
      const report = await extractRegions(doc, { ids: circles, expectedRevision: doc.revision })
      if (request !== current || editor.document !== doc || report.revision !== doc.revision) return
      const ring = report.regions.find(r => r.holes.length === 1)
      if (!ring) return
      const unit = report.units === 'millimeter' ? 'mm' : report.units
      $('area').textContent = format.format(ring.netArea) + ' ' + unit + '²'
      $('holes').textContent = ring.holes.length + (zh ? ' 孔' : ' hole')
      preview = { report, id: ring.id }
      updateFill()
    } catch (error) {
      if (request === current) $('status').textContent = error.message
    }
  }

  function action(id, task) {
    $(id).onclick = async () => {
      try { await task() }
      catch (error) { $('status').textContent = error.message }
    }
  }
  action('fill', async () => {
    if (!preview || editor.document !== doc || filling) return
    filling = true
    updateFill()
    try {
      const result = await fillRegion(doc, preview.report, preview.id)
      hatchId = result.hatchId
    } finally {
      filling = false
      updateFill()
    }
  })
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
  await sync()
}
start().catch(error => { $('status').textContent = error.message })
