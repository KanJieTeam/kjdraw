import {
  createKJDrawSDK, createKJDrawEditor, createDrawingRecoveryPanel, createDXFTextPanel, createDrawingSummary, createEntityBrowser, extractRegions,
} from '../../packages/kjdraw-sdk/src/index.js'

// Six recessed mounting holes on an 88 mm pitch circle, with an axial section.
async function flange(sdk) {
  const drawing = sdk.createDocument({ title: 'DF-06', units: 'millimeter' })
  await drawing.transact('Drive flange', tx => {
    const layer = (name, color, lineweight) => tx.upsertTableRecord('layers', {
      id: 'df-' + name, name, payload: { color, lineweight, visible: true, plottable: true },
    }).id
    const outline = layer('Profile', 7, 40)
    const holes = layer('Drilling', 4, 30)
    const axes = layer('Axes', 8, 13)
    const section = layer('Section', 4, 13)
    const dims = layer('Dimensions', 2, 18)
    const style = tx.upsertTableRecord('dimensionStyles', {
      id: 'df-style', name: 'DF', payload: { textHeight: 4, arrowSize: 2.6, decimalPlaces: 0 },
    })
    const pt = (x, y) => [x, y, 0]
    const line = (a, b, layerId = axes) => tx.createEntity('LINE', { start: a, end: b, layerId })
    const circle = (x, y, radius, layerId, id) =>
      tx.createEntity('CIRCLE', { center: pt(x, y), radius, layerId }, { id })
    const dim = (x, y, end, offset, endY = y) => tx.createEntity('DIMENSION', {
      dimensionType: 'ROTATED', rotation: 0, styleId: style.id, layerId: dims,
      definitionPoints: [pt(x, offset), pt(x, y), pt(end, endY)],
    })

    for (const radius of [61, 59, 30, 29, 17]) circle(-42, 0, radius, outline, 'ring-' + radius)
    line(pt(-109, 0), pt(25, 0))
    line(pt(-42, -67), pt(-42, 67))
    for (let i = 0; i < 6; i++) {
      const angle = (2 * i + 1) * Math.PI / 6
      const x = -42 + 44 * Math.cos(angle), y = 44 * Math.sin(angle)
      circle(x, y, 8, outline, 'seat-' + (i + 1))
      circle(x, y, 6, holes, 'bolt-' + (i + 1))
      line(pt(x - 10, y), pt(x + 10, y))
      if (i !== 1 && i !== 4) line(pt(x, y - 10), pt(x, y + 10))
    }
    dim(-103, 0, 19, 77)
    line(pt(-86, -28), pt(-100, -63), dims)
    line(pt(-100, -63), pt(-100, -73), dims)
    tx.createEntity('TEXT', { position: pt(-100, -80), text: '6 x Ø12', height: 4, layerId: dims })

    // Cut through the two vertical holes. Reflect the material, keeping each
    // hatch loop counterclockwise on both sides of the shaft.
    line(pt(40, 0), pt(102, 0))
    for (const sign of [1, -1]) {
      const solid = points => {
        const vertices = points.map(([x, y]) => pt(x, sign * y))
        if (sign < 0) vertices.reverse()
        tx.createEntity('HATCH', { boundaryLoops: [{ vertices }], layerId: section,
          patternName: 'ANSI31', patternScale: 1.45 })
        tx.createEntity('LWPOLYLINE', { vertices, closed: true, layerId: outline })
      }
      solid([[46,17],[96,17],[96,29],[95,30],[62,30],[61,31],[61,36],[57,36],[57,38],[46,38]])
      solid([[46,50],[57,50],[57,52],[61,52],[61,59],[59,61],[48,61],[46,59]])
      line(pt(40, sign * 44), pt(67, sign * 44))
    }
    dim(46, 59, 96, 77, 29)
    dim(46, -59, 61, -77)
  })
  return drawing
}

const byId = id => document.getElementById(id)
const url = new URL(location.href)
let zh = (url.searchParams.get('lang') ?? navigator.language).startsWith('zh')
let dark = matchMedia('(prefers-color-scheme: dark)').matches
let editor, widget, view = 'summary', coding = false, busy = false
const t = (en, cn) => zh ? cn : en
const labels = [...document.querySelectorAll('[data-zh]')].map(el => [el, el.textContent])
const options = () => ({ locale: t('en', 'zh-CN'), theme: dark ? 'dark' : 'light' })
const selectedHoles = () => editor.getSelection().filter(id => id.startsWith('bolt-')).length === 6
const pitchCircle = () => editor.document.getObject('pitch-circle', { includeErased: true })

// Keep manual edits to the eight referenced circles, excluding construction
// lines, chamfers, the section and any unrelated geometry in the drawing.
async function projectedArea(drawing, counterbores) {
  const prefix = counterbores ? 'seat-' : 'bolt-'
  const ids = ['ring-61', 'ring-17', ...Array.from({ length: 6 }, (_, i) => prefix + (i + 1))]
  const expectedRevision = drawing.revision
  const report = await extractRegions(drawing, { ids, expectedRevision })
  const face = report.regions.find(r => r.outer.sourceIds.length === 1 && r.outer.sourceIds[0] === ids[0])
  const holes = face?.holes ?? []
  if (report.units !== 'millimeter' || !face || holes.length !== 7 ||
      !ids.slice(1).every(id => holes.some(h => h.sourceIds.length === 1 && h.sourceIds[0] === id))) return null
  return { ids, gross: face.outerArea, net: face.netArea, removed: holes.reduce((sum, h) => sum + h.area, 0) }
}

function areaCode() {
  return `import { createKJDrawSDK, createKJDrawEditor, extractRegions } from '@kanjieteam/kjdraw'

// ${t('Use the SDK build from this branch that exports extractRegions in a browser ESM project.', '请在浏览器 ESM 项目中使用本分支导出 extractRegions 的 SDK 构建。')}
const cad = document.createElement('div')
const area = document.createElement('output')
document.body.append(cad, area)
cad.style.height = '420px'
const sdk = createKJDrawSDK()
const drawing = sdk.createDocument({ units: 'millimeter' })
const counterbores = ${counterbores}
await drawing.transact('Flange', tx => {
  const circle = (id, x, y, radius) =>
    tx.createEntity('CIRCLE', { center: [x, y, 0], radius }, { id })
  circle('ring-61', 0, 0, 61)
  circle('ring-17', 0, 0, 17)
  for (let i = 0; i < 6; i++) {
    const a = (2 * i + 1) * Math.PI / 6
    circle((counterbores ? 'seat-' : 'bolt-') + (i + 1),
      44 * Math.cos(a), 44 * Math.sin(a), counterbores ? 8 : 6)
  }
})
const editor = createKJDrawEditor(cad, {
  sdk, document: drawing, layout: 'focus', grid: false,
  theme: '${options().theme}', locale: '${options().locale}', readonly: ${byId('readonly').checked},
})
await editor.ready
editor.fit()
const result = await projectedArea(drawing, counterbores)
if (result) area.value = result.net.toFixed(2) + ' mm²'

${projectedArea.toString()}
`
}

let counterbores = false, measurement = null, request = 0

async function measure() {
  const token = ++request
  measurement = null
  controls()
  byId('area-values').hidden = true
  byId('net').value = byId('gross').textContent = byId('deduct').textContent = ''
  if (view !== 'area' || !editor) return
  const drawing = editor.document
  const revision = drawing.revision
  const status = byId('area-state')
  status.hidden = false
  status.textContent = t('Measuring…', '正在计算…')
  let result
  try {
    result = await projectedArea(drawing, counterbores)
  } catch (error) {
    if (token !== request) return
    status.textContent = t('Cannot measure this profile. ', '无法计算该轮廓。') + error.message
    return
  }
  if (request !== token || editor.document !== drawing || drawing.revision !== revision) return
  if (!result) {
    status.textContent = t('The profile needs seven separate holes inside the rim. Undo the last edit to check again.',
      '外缘内需要七个独立孔。可撤销上次编辑后重新检查。')
    return
  }
  measurement = { drawing, revision, ...result }
  const format = new Intl.NumberFormat(options().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  byId('net').value = format.format(result.net)
  byId('gross').textContent = format.format(result.gross) + ' mm²'
  byId('deduct').textContent = '−' + format.format(result.removed) + ' mm²'
  byId('area-values').hidden = false
  status.hidden = true
  controls()
}

async function selectProfile(inspect) {
  const current = measurement
  if (!current || current.drawing !== editor.document || current.revision !== editor.document.revision) return
  coding = false
  showCode()
  await editor.setSelection(current.ids)
  if (inspect && measurement === current) editor.workbench.openInspection({ view: 'network', preview: true })
}

function controls() {
  for (const id of ['select-rings', 'inspect-rings']) byId(id).disabled = busy || !measurement
  for (const id of ['through', 'recess']) byId(id).disabled = busy || !editor
  byId('through').setAttribute('aria-pressed', String(!counterbores))
  byId('recess').setAttribute('aria-pressed', String(counterbores))
  const pitch = byId('pitch')
  const circle = editor && pitchCircle()
  const visible = circle && !circle.erased
  pitch.textContent = visible ? t('− Pitch circle', '− 分度圆') : t('+ Pitch circle', '+ 分度圆')
  pitch.disabled = !editor || busy || byId('readonly').checked
  byId('bolts').textContent = editor && selectedHoles() ? t('Deselect', '取消选择') : t('Select holes', '选中螺栓孔')
  for (const id of ['bolts', 'readonly', 'inspect']) byId(id).disabled = !editor || busy
}

function showCode() {
  byId('preview').setAttribute('aria-pressed', String(!coding))
  byId('code').setAttribute('aria-pressed', String(coding))
  byId('pitch').hidden = byId('bolts').hidden = coding
  byId('copy').hidden = byId('snippet').hidden = !coding
  byId('cad').inert = coding
  if (!coding) return
  if (view === 'area') {
    byId('snippet').querySelector('code').textContent = areaCode()
    return
  }
  const api = view === 'entities' ? 'createEntityBrowser' : 'createDrawingSummary'
  byId('snippet').querySelector('code').textContent = `import {
  createKJDrawSDK, createKJDrawEditor, ${api},
} from '@kanjieteam/kjdraw'

// <div id="cad"></div><div id="widget"></div>
// CSS   #cad { height: 560px }
const sdk = createKJDrawSDK()
const editor = createKJDrawEditor('#cad', {
  sdk, document: await flange(sdk),
  theme: '${options().theme}', locale: '${options().locale}',
  readonly: ${byId('readonly').checked}, layout: 'focus', grid: false,
})
await editor.ready
editor.fit()
const widget = ${api}(document.getElementById('widget'), editor)

${flange.toString()}
`
}

function panel() {
  for (const id of ['summary', 'entities', 'area']) byId(id).setAttribute('aria-pressed', String(id === view))
  byId('area-panel').hidden = view !== 'area'
  byId('widget').hidden = view === 'area'
  widget?.dispose()
  widget = null
  if (editor && view !== 'area') {
    const mount = view === 'entities' ? createEntityBrowser : createDrawingSummary
    widget = mount(byId('widget'), editor, options())
    byId('widget').scrollTop = 0
  }
  void measure()
  showCode()
}

let textPanel
function showTextPanel() {
  if (!byId('text-edit').parentElement.open) return
  textPanel ??= createDXFTextPanel(byId('text-edit'), options())
}
byId('text-edit').parentElement.addEventListener('toggle', showTextPanel)

function translate() {
  textPanel?.setOptions(options())
  document.documentElement.lang = options().locale
  document.querySelector('[data-area-options]').setAttribute('aria-label', t('Projection', '投影方式'))
  document.title = t('KJDraw · Components', 'KJDraw · 组件中心')
  for (const [el, en] of labels) el.textContent = t(en, el.dataset.zh)
  byId('language').textContent = t('中文', 'English')
  byId('theme').setAttribute('aria-label', dark ? t('Light mode', '浅色模式') : t('Dark mode', '深色模式'))
  document.body.classList.toggle('dark', dark)
  controls()
  panel()
}

function report(error) {
  byId('issue').textContent = error.message ?? String(error)
  byId('issue').hidden = false
}

async function act(fn) {
  if (busy) return
  busy = true
  byId('issue').hidden = true
  controls()
  try { await fn() } catch (error) { report(error) }
  finally { busy = false; controls() }
}

byId('language').onclick = () => {
  zh = !zh
  url.searchParams.set('lang', t('en', 'zh'))
  history.replaceState(null, '', url)
  editor?.setLocale(options().locale)
  translate()
}
byId('theme').onclick = () => {
  dark = !dark
  editor?.setTheme(options().theme)
  translate()
}
for (const id of ['summary', 'entities', 'area']) byId(id).onclick = () => { view = id; panel() }
for (const id of ['through', 'recess']) byId(id).onclick = () => {
  counterbores = id === 'recess'
  showCode()
  void measure()
}
byId('select-rings').onclick = () => act(() => selectProfile(false))
byId('inspect-rings').onclick = () => act(() => selectProfile(true))
byId('preview').onclick = () => { coding = false; showCode() }
byId('code').onclick = () => { coding = true; showCode() }
byId('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(byId('snippet').textContent)
    byId('copy').textContent = t('Copied', '已复制')
  } catch {
    getSelection().selectAllChildren(byId('snippet'))
    byId('copy').textContent = t('Text selected', '已选中')
  }
  setTimeout(() => { byId('copy').textContent = t('Copy code', '复制代码') }, 1600)
}
byId('inspect').onclick = () => {
  coding = false
  showCode()
  editor.workbench.openInspection()
}
byId('readonly').onchange = event => {
  editor.setOptions({ readonly: event.target.checked })
  controls()
  showCode()
}
byId('bolts').onclick = () => act(() => editor.setSelection(selectedHoles()
  ? [] : Array.from({ length: 6 }, (_, i) => 'bolt-' + (i + 1))))
byId('pitch').onclick = () => act(() => {
  const circle = pitchCircle()
  if (circle) return editor.execute(circle.erased ? 'RESTORE' : 'ERASE', { ids: [circle.id] })
  return editor.execute('CREATE', {
    type: 'CIRCLE', options: { id: 'pitch-circle' },
    payload: { center: [-42, 0, 0], radius: 44, layerId: 'df-Axes', trueColor: 0xe08320 },
  })
})

translate()
try {
  const sdk = createKJDrawSDK()
  const drawing = await flange(sdk)
  const mounted = createKJDrawEditor(byId('cad'), {
    sdk, document: drawing, ...options(), layout: 'focus', grid: false, onError: report,
  })
  await mounted.ready
  editor = mounted
  editor.setLocale(options().locale)
  // The embedded canvas has no command bar. Use that space for the section
  // and reserve the navigator's width on phones.
  const renderer = editor.workbench.renderer
  function fitFlange() {
    editor.fit()
    const { clientWidth: width, clientHeight: height } = renderer.canvas
    const scale = Math.min((width - 86) / 212, (height - 40) / 166)
    if (scale > renderer.camera.scale) {
      renderer.zoomAt(scale / renderer.camera.scale)
      if (width < 540) renderer.panBy(-19, 0)
    }
    editor.setTheme(options().theme)
  }
  const resize = new ResizeObserver(fitFlange)
  resize.observe(renderer.canvas)
  editor.on('dispose', () => resize.disconnect())
  editor.element.querySelector('[data-action="nav-fit"]').addEventListener('click', fitFlange)
  fitFlange()
  createDrawingRecoveryPanel(byId('recovery'), editor, { key: 'kjdraw-component-demo-flange-v1' })
  editor.on('selectionchange', controls)
  for (const event of ['change', 'documentchange']) editor.on(event, () => {
    controls()
    if (view === 'area') void measure()
  })
  editor.on('dispose', () => { request++ })
  controls()
  panel()
} catch (error) {
  report(error)
} finally {
  byId('loading').hidden = true
}
