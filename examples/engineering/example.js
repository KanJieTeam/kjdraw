import { KJCanvasRenderer } from '../../packages/kjdraw-sdk/src/canvas-renderer.js'
import {
  KJAgentToolSession, registerPlateAgent, createKJDrawSDK,
  applyPlateOperation, readPlate, auditDrawing, renderDrawingDiff, verifyDrawingDXF,
} from '../../packages/kjdraw-sdk/src/index.js'

const byId = id => document.getElementById(id)
const url = new URL(location.href)
let zh = (url.searchParams.get('lang') ?? navigator.language).startsWith('zh')
const t = (en, cn) => zh ? cn : en
const translations = [...document.querySelectorAll('[data-zh]')].map(element => [element, element.textContent])
function translate() {
  document.documentElement.lang = t('en', 'zh-CN')
  document.title = t('KJDraw · Mounting plate', 'KJDraw · 参数化安装板')
  for (const [element, english] of translations) element.textContent = t(english, element.dataset.zh)
  byId('language').textContent = t('中文', 'English')
}
translate()
byId('language').onclick = () => {
  zh = !zh
  url.searchParams.set('lang', zh ? 'zh' : 'en')
  history.replaceState(null, '', url.href)
  translate()
  for (const button of document.querySelectorAll('td button')) button.textContent = t('Preview', '预览')
  byId('checks').textContent = ''
  status(t('Drag a hole to preview a move.', '拖动孔位预览修改。'))
  paint()
}
const sdk = createKJDrawSDK()
registerPlateAgent(sdk)
const drawing = sdk.createDocument({ units: 'millimeter' })
await applyPlateOperation(drawing, { kind: 'create', id: 'P1', width: 1200, height: 800, rows: 4, columns: 3, margin: 90, diameter: 24 })
const session = new KJAgentToolSession(sdk, drawing)
const canvas = byId('drawing')
const renderer = new KJCanvasRenderer(canvas, {
  theme: 'dark', grid: false, padding: matchMedia('(max-width: 520px)').matches ? 20 : 52,
})
const stacked = matchMedia('(max-width: 800px)')
function placeReview() {
  const review = byId('review')
  if (stacked.matches) byId('status').after(review)
  else byId('diameter').after(review)
}
stacked.addEventListener('change', placeReview)
placeReview()
const params = byId('parameters')
let before, pending, comparing = false, busy = false, drag, depth = 0
const plate = () => readPlate(drawing, 'P1')
function status(text) { byId('status').textContent = text }
function value(result) {
  if (!result.ok) throw Error(result.error?.message ?? result.message ?? JSON.stringify(result))
  return result.value
}
function buttons() {
  for (const control of document.querySelectorAll('button, input')) control.disabled = busy
  byId('undo').disabled = busy || pending || depth === 0 || !drawing.history.canUndo || !before
  byId('redo').disabled = busy || pending || !drawing.history.canRedo
  byId('compare').disabled = busy || pending || !before
  if (pending) {
    for (const el of document.querySelectorAll('input,form button,td button,#diameter,#kjd,#dxf,#verify,#audit,#language')) el.disabled = true
  }
}
async function run(task) {
  if (busy) return
  busy = true
  buttons()
  try { await task() }
  catch (error) {
    const text = error.message
    if (zh && /plate boundary|invalid hole geometry/.test(text)) status('孔位接触或超出板边界，请调整坐标或孔径。')
    else if (zh && /overlap or touch/.test(text)) status('孔位重叠或相切，请增加间距。')
    else if (zh && /visible change/.test(text)) status('参数没有变化。')
    else status(text)
    byId('status').scrollIntoView({ block: 'nearest' })
  }
  finally { busy = false; buttons() }
}
function paint() {
  const diff = Boolean(pending || (comparing && before))
  canvas.hidden = diff
  byId('diff').hidden = !diff
  byId('key').hidden = !diff
  if (diff) renderDrawingDiff(byId('diff'), pending ? drawing : before, pending ? pending.preview : drawing)
  else {
    renderer.resize()
    renderer.setDocument(drawing, { fit: true })
  }
  byId('compare').textContent = comparing ? t('Show drawing','显示图纸') : t('Compare last edit','对比上次修改')
}
function refresh() {
  const state = plate()
  const table = document.querySelector('tbody')
  table.replaceChildren()
  for (const input of params.querySelectorAll('input')) input.value = state[input.name]
  for (const item of state.holes) {
    const row = table.insertRow()
    row.insertCell().textContent = item.hole
    const coordinates = ['x', 'y'].map(axis => {
      const entry = document.createElement('input')
      entry.inputMode = 'decimal'
      entry.value = String(Number(item[axis].toFixed(3)))
      entry.dataset.original = entry.value
      entry.title = String(item[axis])
      entry.setAttribute('aria-label', axis.toUpperCase() + ' ' + item.hole)
      row.insertCell().append(entry)
      return entry
    })
    row.insertCell().textContent = item.diameter
    const edit = document.createElement('button')
    edit.textContent = t('Preview', '预览')
    edit.onclick = () => run(() => propose({ kind: 'editRow', hole: item.hole,
      x: coordinates[0].value === coordinates[0].dataset.original ? item.x : number(coordinates[0]),
      y: coordinates[1].value === coordinates[1].dataset.original ? item.y : number(coordinates[1]) }))
    row.insertCell().append(edit)
  }
  byId('counts').textContent = state.quantities.map(q => 'Ø' + q.diameter + ' × ' + q.count).join('   ·   ')
  byId('revision').textContent = 'P1   /   R' + drawing.revision
  byId('review').hidden = !pending
  byId('checks').textContent = ''
  paint()
  buttons()
}
function number(field) {
  if (!field.value.trim() || !Number.isFinite(Number(field.value))) throw Error(t('Enter a number', '请输入数值'))
  return Number(field.value)
}
async function propose(change) {
  const operation = { ...change, id: 'P1' }
  const expectedRevision = drawing.revision
  value(await session.call('cad_read_drawing', {}))
  value(await session.call('cad_read_plate', { id: 'P1', expectedRevision }))
  const preview = drawing.fork()
  await applyPlateOperation(preview, operation, expectedRevision)
  const result = value(await session.call('cad_propose_plate', { expectedRevision, units: 'millimeter', operation }))
  const { changes, verification } = result.engineeringEvidence
  comparing = false
  pending = { preview, id: result.planId }
  byId('delta').textContent = t('Added ', '新增 ') + changes.added.length + t(' · Removed ', ' · 删除 ') +
    changes.removed.length + t(' · Modified ', ' · 修改 ') + changes.modified.length +
    t(' · Holes checked ', ' · 已验孔位 ') + verification.checkedHoles
  byId('review').hidden = false
  paint()
  status(t('Review the highlighted changes. The original is unchanged.', '请核对高亮修改。原图尚未变更。'))
  const review = byId('review')
  if (stacked.matches && byId('view').getBoundingClientRect().top < 0) {
    byId('view').scrollIntoView({ block: 'start' })
  }
  review.scrollIntoView({ block: 'nearest' })
}
byId('approve').onclick = () => run(async () => {
  const original = drawing.fork(), proposal = pending
  try {
    value(await session.approve(proposal.id, 'local-reviewer'))
    before = original
    depth++
    status(t('Applied and verified.', '已批准并完成验证。'))
  } finally { pending = null; refresh() }
})
byId('reject').onclick = () => run(() => {
  value(session.reject(pending.id, 'local-reviewer'))
  pending = null
  refresh()
  status(t('Proposal discarded.', '已放弃修改。'))
})
params.onsubmit = event => {
  event.preventDefault()
  run(() => propose({ kind: 'update', ...Object.fromEntries([...params.querySelectorAll('input')].map(field => [field.name, number(field)])) }))
}
byId('diameter').onclick = () => run(() => {
  const state = plate()
  return propose({ kind: 'setDiameter', holes: state.holes.filter(h => h.hole % state.columns === 0).map(h => h.hole), diameter: 32 })
})
for (const command of ['undo', 'redo']) byId(command).onclick = () => run(async () => {
  before = drawing.fork()
  await drawing[command]()
  depth += command === 'redo' ? 1 : -1
  comparing = false
  refresh()
  status(byId(command).textContent)
})
byId('compare').onclick = () => { comparing = !comparing; paint() }
byId('fit').onclick = paint
function download(name, text) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
byId('kjd').onclick = () => download('P1.kjd', drawing.serialize())
async function verify() {
  const report = await verifyDrawingDXF(drawing)
  if (!report.ok) throw Error(report.issues.join(', '))
  byId('checks').textContent = t('Verified DXF entities · ', '已核对 DXF 图元 · ') + report.sourceCount
}
byId('verify').onclick = () => run(verify)
byId('dxf').onclick = () => run(async () => {
  await verify()
  download('P1.dxf', await sdk.writeDocument(drawing, { format: 'DXF' }))
})
byId('audit').onclick = () => {
  const issues = auditDrawing(drawing)
  byId('checks').textContent = issues.length ? issues.length + ' · ' + issues[0].message : t('No issues detected.', '未发现问题。')
}
function locationOnDrawing(event) {
  const rect = canvas.getBoundingClientRect()
  return renderer.screenToWorld([event.clientX - rect.left, event.clientY - rect.top])
}
canvas.onpointerdown = event => {
  if (busy || drag || event.button !== 0) return
  const [x, y] = locationOnDrawing(event)
  // A finger can cover multiple holes on a fitted drawing. Keep the
  // nearest hole under the original grip instead of snapping its center.
  const radius = (event.pointerType === 'touch' ? 20 : 12) / renderer.camera.scale
  let hole, distance = Infinity
  for (const candidate of plate().holes) {
    const d = Math.hypot(candidate.x - x, candidate.y - y)
    if (d < distance && d <= Math.max(radius, candidate.diameter / 2)) {
      hole = candidate
      distance = d
    }
  }
  if (!hole) return
  drag = { pointer: event.pointerId, hole, start: [event.clientX, event.clientY], grip: [x - hole.x, y - hole.y] }
  canvas.setPointerCapture(event.pointerId)
}
function draggedPoint(event) {
  return locationOnDrawing(event).map((x, i) => Math.round(x - drag.grip[i]))
}
canvas.onpointermove = event => {
  if (drag?.pointer !== event.pointerId) return
  const [x, y] = draggedPoint(event)
  status('#' + drag.hole.hole + '   X ' + x + '   Y ' + y + ' mm')
}
canvas.onpointerup = event => {
  if (drag?.pointer !== event.pointerId) return
  const { hole, start } = drag
  const [x, y] = draggedPoint(event)
  drag = null
  if (Math.hypot(event.clientX - start[0], event.clientY - start[1]) < 3) {
    status(t('Drag a hole to preview a move.', '拖动孔位预览修改。'))
    return
  }
  run(() => propose({ kind: 'moveHole', hole: hole.hole, x, y }))
}
canvas.onlostpointercapture = () => { drag = null }
new ResizeObserver(paint).observe(byId('view'))
refresh()
status(t('Drag a hole to preview a move.', '拖动孔位预览修改。'))
