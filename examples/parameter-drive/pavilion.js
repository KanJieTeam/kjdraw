const zh = new URLSearchParams(location.search).get('lang')?.startsWith('zh')
import { createKJDrawSDK, createKJDrawEditor, createDesignRelations } from '../../packages/kjdraw-sdk/src/index.js'
const sdk = createKJDrawSDK(),
  seed = sdk.createDocument({ units: 'meter' })
const bindings = [],
  N = 24,
  rad = (i) => (i * 2 * Math.PI) / N
function bind(entityId, path, coefficient, constant = 0) {
  bindings.push({ entityId, path, expression: { constant, terms: [{ parameter: 'diameter', coefficient }] } })
}
await seed.transact('Oculus', (tx) => {
  const add = (id, type, p) => tx.createEntity(type, p, { id })
  const line = (id, start, end) => add(id, 'LINE', { start: [...start, 0], end: [...end, 0] })
  for (let i = 0; i < N; i++)
    for (const j of [2, 3]) {
      const u = rad(i),
        v = rad(i + j),
        id = 'beam' + i + '_' + j
      line(id, [32 * Math.cos(u), 32 * Math.sin(u)], [6 * Math.cos(v), 6 * Math.sin(v)])
      bind(id, 'end.0', Math.cos(v) / 2)
      bind(id, 'end.1', Math.sin(v) / 2)
    }
  for (let i = 0; i < 3; i++) {
    const k = [0.5, 0.5, 0.25][i],
      offset = [0, 0.68, 16][i],
      id = 'ring' + i
    add(id, 'CIRCLE', { center: [0, 0, 0], radius: 12 * k + offset })
    bind(id, 'radius', k, offset)
  }
  add('rim', 'CIRCLE', { center: [0, 0, 0], radius: 32 })
  const dim = (id, pts) =>
    add(id, 'DIMENSION', {
      dimensionType: 'ALIGNED',
      measurement: Math.abs(pts[2][0] - pts[1][0]),
      definitionPoints: pts.map((p) => [...p, 0]),
    })
  dim('span', [
    [6, 38],
    [-6, 0],
    [6, 0],
  ])
  for (let i = 0; i < 3; i++) bind('span', 'definitionPoints.' + i + '.0', i === 1 ? -0.5 : 0.5)
  for (const j of [1, -1]) {
    for (let q = 0; q < 2; q++) {
      let id = 'section' + j + '_' + q
      line(id, [32 * j, -49 - q], [6 * j, -42 - q])
      bind(id, 'end.0', j * 0.5)
    }
    const id = 'edge' + j
    line(id, [6 * j, -42], [6 * j, -43])
    bind(id, 'start.0', j * 0.5)
    bind(id, 'end.0', j * 0.5)
    line('post' + j, [32 * j, -49], [32 * j, -56])
  }
  dim('projection', [
    [32, -60],
    [6, -43],
    [32, -43],
  ])
  bind('projection', 'definitionPoints.1.0', 0.5)
  line('ground', [-36, -56], [36, -56])
})
await seed.transact('Bind', (tx) =>
  createDesignRelations(
    seed,
    tx,
    zh ? '展馆天窗' : 'Pavilion',
    { parameters: [{ name: 'diameter', min: 10, max: 42, value: 12 }], derived: [], bindings, requirements: [] },
    'skylight',
  ),
)
const doc = sdk.openDocument(seed.serialize())
const byId = (id) => document.getElementById(id)
const t = (en, cn) => (zh ? cn : en)
if (zh) {
  document.documentElement.lang = 'zh-CN'
  for (const [id, copy] of Object.entries({
    title: '展馆天窗',
    hint: '将直径改为 40 米，预览屋面和剖面的变化，再确认应用。',
    undo: '撤销',
    redo: '重做',
    edit: '设计参数',
    language: 'English',
  }))
    byId(id).textContent = copy
  byId('language').href = '?lang=en'
  byId('language').lang = 'en'
}
function refresh() {
  const span = doc.getObject('span')?.payload.measurement
  const side = doc.getObject('projection')?.payload.measurement
  byId('readout').textContent =
    span == null || side == null
      ? t('Sample geometry has changed', '示例图元已变化')
      : t('Diameter ', '天窗直径 ') +
        span +
        ' m   ·   ' +
        t('Horizontal projection ', '单侧水平投影 ') +
        Number(side.toFixed(4)) +
        ' m'
  byId('undo').disabled = !doc.history.canUndo
  byId('redo').disabled = !doc.history.canRedo
}
const editor = createKJDrawEditor(byId('drawing'), {
  sdk,
  document: doc,
  theme: 'light',
  locale: zh ? 'zh-CN' : 'en',
  layers: false,
  properties: false,
  grid: false,
  onChange: refresh,
})
await editor.ready
editor.fit()
byId('edit').disabled = false
byId('edit').onclick = () => editor.workbench.openParameters()
for (const op of ['undo', 'redo'])
  byId(op).onclick = async () => {
    try {
      await editor[op]()
      refresh()
    } catch (e) {
      byId('readout').textContent = e.message
    }
  }
refresh()
