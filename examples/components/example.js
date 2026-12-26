import {
  createKJDrawSDK, createKJDrawEditor, createDrawingSummary, createEntityBrowser,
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
let editor, widget, browsing = false, coding = false, busy = false
const t = (en, cn) => zh ? cn : en
const labels = [...document.querySelectorAll('[data-zh]')].map(el => [el, el.textContent])
const options = () => ({ locale: t('en', 'zh-CN'), theme: dark ? 'dark' : 'light' })
const selectedHoles = () => editor.getSelection().filter(id => id.startsWith('bolt-')).length === 6
const pitchCircle = () => editor.document.getObject('pitch-circle', { includeErased: true })

function controls() {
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
  const api = browsing ? 'createEntityBrowser' : 'createDrawingSummary'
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
  byId('summary').setAttribute('aria-pressed', String(!browsing))
  byId('entities').setAttribute('aria-pressed', String(browsing))
  if (editor) {
    widget?.dispose()
    const mount = browsing ? createEntityBrowser : createDrawingSummary
    widget = mount(byId('widget'), editor, options())
    byId('widget').scrollTop = 0
  }
  showCode()
}

function translate() {
  document.documentElement.lang = options().locale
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
byId('summary').onclick = () => { browsing = false; panel() }
byId('entities').onclick = () => { browsing = true; panel() }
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
  editor.on('selectionchange', controls)
  editor.on('change', controls)
  controls()
  panel()
} catch (error) {
  report(error)
} finally {
  byId('loading').hidden = true
}
