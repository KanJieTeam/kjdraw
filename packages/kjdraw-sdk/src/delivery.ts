import type { KJDocument } from './document.js'
import { displayedEntityBounds } from './selection-geometry.js'
import { createKJDrawSDK } from './sdk.js'
import { exportDrawingSvg, type KJSvgDrawingExport } from './svg-export.js'

type XY = readonly [number, number]
export interface SurveyPair {
  source: XY
  target: XY
  disabled?: boolean
}
export function parseSurveyPairs(value: string): SurveyPair[] {
  if (value.length > 1_000_000) throw Error('Control table too large')
  return value
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean)
    .map((line, i) => {
      const parts = line.replace(/^#\s*/, '').split(/\s*[,，;]\s*|\s+/)
      if (
        parts.length !== 4 ||
        parts.some(
          (v) =>
            !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(v) || !Number.isFinite(Number(v)),
        )
      )
        throw Error('Expected X, Y, X′, Y′ at row ' + (i + 1))
      const [x, y, u, v] = parts.map(Number)
      return { source: [x!, y!], target: [u!, v!], disabled: line.startsWith('#') }
    })
}
/** Least-squares planar similarity. Residuals and RMS use target units. No outlier is silently removed. */
export function fitControlPoints(input: readonly SurveyPair[]) {
  if (
    input.length > 10000 ||
    input.some((p) => [p.source, p.target].some((v) => v.length !== 2 || !v.every(Number.isFinite)))
  )
    throw Error('Invalid control points')
  const pairs = input.filter((p) => !p.disabled)
  if (pairs.length < 2) throw Error('At least two enabled control points are required')
  const first = pairs[0]!
  let dx = 0,
    dy = 0,
    du = 0,
    dv = 0
  for (const {
    source: [x, y],
    target: [u, v],
  } of pairs) {
    dx += x - first.source[0]
    dy += y - first.source[1]
    du += u - first.target[0]
    dv += v - first.target[1]
  }
  const X = first.source[0] + dx / pairs.length,
    Y = first.source[1] + dy / pairs.length,
    U = first.target[0] + du / pairs.length,
    V = first.target[1] + dv / pairs.length
  let denom = 0,
    dot = 0,
    cross = 0
  for (const {
    source: [x, y],
    target: [u, v],
  } of pairs) {
    denom += (x - X) ** 2 + (y - Y) ** 2
    dot += (x - X) * (u - U) + (y - Y) * (v - V)
    cross += (x - X) * (v - V) - (y - Y) * (u - U)
  }
  const a = dot / denom,
    b = cross / denom,
    scale = Math.hypot(a, b)
  if (!Number.isFinite(scale) || scale <= 0) throw Error('Degenerate control points')
  const map = ([x, y]: XY): XY => [U + a * (x - X) - b * (y - Y), V + b * (x - X) + a * (y - Y)]
  const residuals = input.map(({ source, target, disabled }) => {
    const [x, y] = map(source),
      rx = x - target[0],
      ry = y - target[1]
    return { rx, ry, error: Math.hypot(rx, ry), used: !disabled }
  })
  const rms = Math.sqrt(
    residuals.reduce((s, p) => (p.used ? s + p.error ** 2 : s), 0) / pairs.length,
  )
  if (!Number.isFinite(rms) || residuals.some((r) => !Number.isFinite(r.error)))
    throw Error('Unrepresentable residual')
  return { scale, rotation: Math.atan2(b, a), map, residuals, rms }
}

export type DrawingWindow = readonly [number, number, number, number]
export interface AtlasFrame {
  name: string
  bounds: DrawingWindow
}
const html = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
function valid(b: DrawingWindow) {
  if (b.length !== 4 || !b.every(Number.isFinite) || !(b[0] < b[2] && b[1] < b[3]))
    throw Error('Invalid print window')
}
export function plotWindows(doc: KJDocument, frameLayer?: string): AtlasFrame[] {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  const out: AtlasFrame[] = [],
    cache = new WeakMap()
  for (const e of doc.listEntities({ ownerId: doc.modelSpaceId })) {
    const layer = doc.getObject(String(e.payload.layerId ?? ''))
    if (frameLayer && layer?.name !== frameLayer) continue
    if (
      !frameLayer &&
      (layer?.payload.visible === false ||
        layer?.payload.frozen ||
        layer?.payload.plottable === false ||
        e.payload.visible === false)
    )
      continue
    if (frameLayer && !(e.type === 'LWPOLYLINE' && e.payload.closed)) continue
    const b = displayedEntityBounds(doc, e, cache)
    if (!b) throw Error('Missing printable extent for ' + e.type)
    if (frameLayer) {
      valid(b)
      out.push({ name: frameLayer + '-' + (out.length + 1), bounds: b })
    } else {
      x0 = Math.min(x0, b[0])
      y0 = Math.min(y0, b[1])
      x1 = Math.max(x1, b[2])
      y1 = Math.max(y1, b[3])
    }
  }
  if (frameLayer) {
    if (!out.length) throw Error('No closed polyline frames on this layer')
    return out
  }
  if (!Number.isFinite(x0)) throw Error('No printable geometry')
  const pad = Math.max((x1 - x0) * 0.03, (y1 - y0) * 0.03, 1e-6)
  return [{ name: 'Model', bounds: [x0 - pad, y0 - pad, x1 + pad, y1 + pad] }]
}
export interface TileOptions {
  widthMm: number
  heightMm: number
  mmPerUnit: number
  overlapMm?: number
}
export function tileDrawing(bounds: DrawingWindow, o: TileOptions): AtlasFrame[] {
  valid(bounds)
  const { widthMm: w, heightMm: h, mmPerUnit: k, overlapMm: m = 0 } = o
  if (![w, h, k, m].every(Number.isFinite) || k <= 0 || m < 0 || m >= Math.min(w, h))
    throw Error('Invalid tile or scale')
  const cols = Math.max(1, Math.ceil(((bounds[2] - bounds[0]) * k - m) / (w - m))),
    rows = Math.max(1, Math.ceil(((bounds[3] - bounds[1]) * k - m) / (h - m)))
  if (!Number.isSafeInteger(cols * rows) || cols * rows > 128) throw Error('Maximum 128 sheets')
  const tiles: AtlasFrame[] = []
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = bounds[0] + (c * (w - m)) / k,
        y = bounds[3] - (r * (h - m)) / k
      const tile: DrawingWindow = [x, y - h / k, x + w / k, y]
      valid(tile)
      tiles.push({ name: 'R' + (r + 1) + '-C' + (c + 1), bounds: tile })
    }
  return tiles
}
async function pages(
  doc: KJDocument,
  frames: readonly AtlasFrame[],
  o: { widthMm?: number; heightMm?: number; mmPerUnit?: number; signal?: AbortSignal },
) {
  if (!frames.length || frames.length > 128) throw Error('Choose 1 to 128 sheets')
  const sdk = createKJDrawSDK(),
    d = doc.fork(),
    layoutId = d.spaces.layoutIds.find(
      (id) => d.getObject(id)?.payload.blockRecordId === d.modelSpaceId,
    )
  if (!layoutId) throw Error('No model layout')
  const outputs: KJSvgDrawingExport[] = []
  let budget = 0
  const scale = o.mmPerUnit
  if (scale != null && !(scale > 0 && Number.isFinite(scale))) throw Error('Invalid plot scale')
  for (const { bounds: b } of frames) {
    o.signal?.throwIfAborted()
    valid(b)
    await sdk.executeCommand(
      'PAGESETUP',
      {
        layoutId,
        dxf: {
          paperWidth: o.widthMm ?? 420,
          paperHeight: o.heightMm ?? 297,
          paperUnits: 1,
          plotType: 4,
          windowMinX: b[0],
          windowMinY: b[1],
          windowMaxX: b[2],
          windowMaxY: b[3],
          marginLeft: 0,
          marginTop: 0,
          marginRight: 0,
          marginBottom: 0,
          ...(scale
            ? { flags: 4, scaleNumerator: scale, scaleDenominator: 1 }
            : { flags: 20, standardScaleType: 0 }),
        },
      },
      { document: d },
    )
    const result = exportDrawingSvg(d, { layoutId })
    budget += result.svg.length
    if (budget > 32000000) throw Error('Print set is too large')
    outputs.push(result)
  }
  o.signal?.throwIfAborted()
  return outputs
}
/** Print at actual size, without page headers, scaling or browser margins. */
export async function exportDrawingAtlas(
  doc: KJDocument,
  frames: readonly AtlasFrame[],
  o: { widthMm?: number; heightMm?: number; mmPerUnit?: number; signal?: AbortSignal } = {},
) {
  const requested = frames.map((f) => ({ name: f.name, bounds: [...f.bounds] as DrawingWindow }))
  const entries = await pages(doc, requested, { ...o })
  const { widthMm: w, heightMm: h } = entries[0]!.paper
  const sheets = entries.map(({ svg, report, paper }, i) => ({
    name: requested[i]!.name,
    svg,
    report,
    paper,
  }))
  const body = sheets
    .map(
      (s, i) =>
        '<section aria-label="' +
        html(s.name) +
        '">' +
        s.svg.replace(/<[^>]+>/g, (tag) =>
          tag
            .replace(/ id="([^"]+)"/g, (_, id: string) => ' id="s' + i + '-' + id + '"')
            .replace(
              / (clip-path|mask|fill|stroke|filter)="url\(#/g,
              (_, name: string) => ' ' + name + '="url(#s' + i + '-',
            ),
        ) +
        '</section>',
    )
    .join('')
  return {
    sheets,
    html:
      '<!doctype html><meta charset="utf-8"><title>KJDraw</title><style>@page{size:' +
      w +
      'mm ' +
      h +
      'mm;margin:0}body{margin:0}section{break-after:page}section:last-child{break-after:auto}svg{display:block}</style>' +
      body,
  }
}

/** Offline HTML contains visible vector geometry. Never share a snapshot without reviewing its contents. */
export async function exportOfflineDrawing(doc: KJDocument, window?: DrawingWindow) {
  const revision = doc.revision
  const layers = doc.getTable('layers')!.records.map((l) => [l.id, l.name ?? l.id])
  const units = doc.header.units
  const [page] = await pages(
    doc,
    [{ bounds: window ?? plotWindows(doc)[0]!.bounds, name: 'Model' }],
    { widthMm: 420, heightMm: 297 },
  )
  if (!page || doc.revision !== revision) throw Error('Drawing changed while exporting')
  const data = JSON.stringify({
    layers,
    units,
    scale: page.paper.millimetersPerDrawingUnit,
  }).replaceAll('<', '\\u003c')
  const markup = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';script-src 'unsafe-inline';base-uri 'none';form-action 'none'">
<title>KJDraw · Offline</title>
<style>*{box-sizing:border-box}body{background:#edf1f3;margin:0;font:14px/1.6 system-ui;color:#15302b}header{display:flex;gap:12px;align-items:center;flex-wrap:wrap;padding:10px 16px;background:white}strong{font-size:20px}button{background:white;font:inherit;padding:4px 12px;border:1px solid #abc;border-radius:7px}button.active{background:#cefa87}section{display:flex;height:calc(100vh - 70px)}aside{width:min(24vw,220px);background:white;padding:15px;overflow:auto}label{display:block;overflow-wrap:anywhere}main{flex:1;min-width:0}main>svg{width:100%;height:100%;background:white;touch-action:none;cursor:crosshair}</style>
<header><strong>KJDraw</strong><button id="fit">Fit · 全图</button><button id="measure">Distance · 测距</button><output></output><small>${page.report.status === 'complete' ? '' : 'Approximate · 部分图形为近似显示'}</small></header>
<section><aside>Layers · 图层</aside><main>${page.svg}</main></section>
<script>
'use strict'
const data=${data},svg=document.querySelector('svg'),v=svg.viewBox.baseVal,init=[v.x,v.y,v.width,v.height]
const point=e=>new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())
let anchor,drag,mark
const output=document.querySelector('output'),measure=document.getElementById('measure')
const clear=()=>{anchor=null;mark?.remove();output.textContent=''}
document.getElementById('fit').onclick=()=>{clear();svg.setAttribute('viewBox',init.join(' '))}
for(const [id,name] of data.layers){
 const label=document.createElement('label'),check=document.createElement('input')
 check.type='checkbox';check.checked=true;label.append(check,document.createTextNode(name));document.querySelector('aside').append(label)
 check.onchange=()=>{for(const g of svg.querySelectorAll('[data-layer-id]'))if(g.getAttribute('data-layer-id')===id)g.style.display=check.checked?'':'none'}
}
measure.onclick=()=>{clear();measure.classList.toggle('active')}
svg.onwheel=e=>{
 e.preventDefault();const p=point(e),k=e.deltaY>0?1.2:1/1.2
 if(v.width*k>42000||v.width*k<.000001)return
 v.x=p.x-(p.x-v.x)*k;v.y=p.y-(p.y-v.y)*k;v.width*=k;v.height*=k
}
svg.onpointerdown=e=>{
 const p=point(e)
 if(measure.classList.contains('active')&&e.button===0){
 if(!anchor){clear();anchor=p;mark=document.createElementNS('http://www.w3.org/2000/svg','line');mark.setAttribute('stroke','#eb493c');mark.setAttribute('stroke-width','2');mark.setAttribute('vector-effect','non-scaling-stroke');svg.append(mark);mark.setAttribute('x1',p.x);mark.setAttribute('y1',p.y);mark.setAttribute('x2',p.x);mark.setAttribute('y2',p.y);output.textContent='Pick end · 选择终点'}
 else{mark.setAttribute('x2',p.x);mark.setAttribute('y2',p.y);output.textContent=(Math.hypot(p.x-anchor.x,p.y-anchor.y)/data.scale).toFixed(4)+' '+data.units;anchor=null}
 }else{drag=p;svg.setPointerCapture(e.pointerId)}
}
svg.onpointermove=e=>{const p=point(e);if(drag){v.x+=drag.x-p.x;v.y+=drag.y-p.y}else if(anchor){mark.setAttribute('x2',p.x);mark.setAttribute('y2',p.y)}}
svg.onlostpointercapture=()=>drag=null
</script></html>`
  return { html: markup, report: page.report }
}
