import { spawnSync } from 'node:child_process'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDrawingData, applyDrawingData } from '../src/drawing-data.js'
import { auditDrawing, diffDrawings, verifyDrawingDXF } from '../src/drawing-review.js'
import { displayedEntityBounds } from '../src/selection-geometry.js'
import { exportDrawingSvg } from '../src/svg-export.js'
import { createDrawingPrintHtml } from '../src/print-export.js'
import { createKJDrawSDK } from '../src/sdk.js'

async function loadTable(file) {
  const format = extname(file).toLowerCase().slice(1)
  const info = await stat(file)
  if (!info.isFile() || info.size > 4 * 1024 * 1024) throw Error('Expected a data file up to 4 MiB')
  const bytes = await readFile(file)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  if (format !== 'xlsx') return parseDrawingData(decoder.decode(bytes), format)
  const python = process.env.KJDRAW_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
  const converter = fileURLToPath(new URL('./excel-table.py', import.meta.url))
  const result = spawnSync(python, ['-I', '-B', converter], {
    input: bytes, timeout: 15000, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
  })
  if (result.error?.code === 'ENOENT') throw Error('XLSX requires Python 3.9+. Set KJDRAW_PYTHON or export CSV.')
  if (result.error) throw result.error
  if (result.status !== 0) throw Error(result.stderr.toString().trim() || 'Invalid XLSX workbook')
  return parseDrawingData(decoder.decode(result.stdout), 'json')
}

// Print through the same bounded model window as the public SVG API.
// Plot setup lives only on a fork, never in the editable source or its history.
async function printFiles(document, changes) {
  const drawing = document.fork()
  const { modelSpaceId, layoutIds } = drawing.spaces
  const changed = new Set([...changes.added, ...changes.modified])
  const printable = drawing.listEntities({ ownerId: modelSpaceId }).filter(entity => {
    const layer = drawing.getObject(entity.payload.layerId)?.payload
    const visible = layer && layer.visible !== false && !layer.frozen && layer.plottable !== false && entity.payload.visible !== false
    if (!visible && changed.has(entity.id)) throw Error('Batch changed a non-printable entity on layer ' + entity.payload.layerId)
    changed.delete(entity.id)
    return visible
  })
  if (changed.size) throw Error('Batch output requires model space geometry')
  const elevated = printable.filter(
    e => e.type === 'POINT' && e.payload.position[2] !== 0)
  if (elevated.length) await drawing.transact('Project survey points for printing', tx => {
    for (const { id, payload } of elevated) {
      const [x, y] = payload.position
      tx.updateObject(id, { payload: { position: [x, y, 0] } })
    }
  })
  const layoutId = layoutIds.find(id => drawing.getObject(id)?.payload.blockRecordId === modelSpaceId)
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity
  const cache = new WeakMap()
  for (const entity of printable) {
    const bounds = displayedEntityBounds(drawing, entity, cache)
    if (!bounds) throw Error('Cannot fit ' + entity.type + ' to a bounded print window')
    left = Math.min(left, bounds[0]); bottom = Math.min(bottom, bounds[1])
    right = Math.max(right, bounds[2]); top = Math.max(top, bounds[3])
  }
  if (!layoutId || !Number.isFinite(left)) throw Error('No printable model geometry')
  const padding = Math.max(1, (right - left) * .05, (top - bottom) * .05)
  const sdk = createKJDrawSDK()
  await sdk.executeCommand('PAGESETUP', { layoutId, dxf: {
    paperWidth: 420, paperHeight: 297, paperUnits: 1, plotType: 4,
    windowMinX: left - padding, windowMinY: bottom - padding,
    windowMaxX: right + padding, windowMaxY: top + padding,
    flags: 20, standardScaleType: 0,
  } }, { document: drawing })
  const { svg, report } = exportDrawingSvg(drawing, { layoutId })
  if (!report.rendered) throw Error('No printable entities rendered')
  const { html } = createDrawingPrintHtml(drawing, { layoutId })
  return { svg, html, report: { ...report, projectedPointIds: elevated.map(e => e.id) } }
}

export async function batch(args, openInput) {
  const [input, output, flag, base] = args
  if (!input || !output || (args.length !== 2 && (args.length !== 4 || flag !== '--base' || extname(base).toLowerCase() !== '.kjd'))) {
    throw Error('Usage: kjdraw batch <table.csv|tsv|json|xlsx> <new-directory> [--base input.kjd]')
  }
  const rows = await loadTable(input)
  const sdk = createKJDrawSDK()
  const document = base ? (await openInput(base)).document : sdk.createDocument({ units: 'millimeter' })
  const before = document.fork()
  await applyDrawingData(document, rows)
  const diff = diffDrawings(before, document)
  const verification = await verifyDrawingDXF(document)
  if (!verification.ok) throw Error('DXF verification failed. ' + verification.issues.join(', '))
  const issues = auditDrawing(document)
  const errors = issues.filter(issue => issue.severity === 'error')
  if (errors.length) throw Error('Drawing audit failed. ' + [...new Set(errors.map(issue => issue.code))].join(', '))
  const plot = await printFiles(document, diff)
  const dxf = await sdk.writeDocument(document, { format: 'DXF' })
  const report = {
    rows: rows.length, documentId: document.id, revision: document.revision,
    entities: document.listEntities().length, diff, issues, verification, plot: plot.report,
  }
  // Only a new directory is accepted. No row or label can control an output path.
  await mkdir(output)
  for (const [name, data] of [
    ['drawing.kjd', document.serialize()], ['drawing.dxf', dxf],
    ['drawing.svg', plot.svg], ['print.html', plot.html],
    ['report.json', JSON.stringify(report, null, 2) + '\n'],
  ]) await writeFile(join(output, name), data, { flag: 'wx' })
  return { output, rows: rows.length, entities: report.entities, revision: report.revision,
    issues: issues.length, dxfVerified: verification.ok, plot: plot.report.status }
}
