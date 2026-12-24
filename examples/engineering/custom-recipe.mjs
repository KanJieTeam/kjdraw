// Run from a source checkout with node examples/engineering/custom-recipe.mjs.
// In an application, import these APIs from '@kanjieteam/kjdraw'.
import { KJDocument, applyDrawingData, parseDrawingData } from '../../packages/kjdraw-sdk/src/index.js'

const drawing = KJDocument.create({ units: 'millimeter' })
const rows = parseDrawingData('kind,x,y,size\ncrosshair,140,50,10\ncrosshair,210,80,20', 'csv')

function crosshair(tx, row) {
  const x = Number(row.x), y = Number(row.y), half = Number(row.size) / 2
  if (![x, y, half].every(Number.isFinite) || half <= 0) throw Error('Invalid crosshair')
  tx.createEntity('LINE', { start: [x - half, y], end: [x + half, y] })
  tx.createEntity('LINE', { start: [x, y - half], end: [x, y + half] })
}

const count = await applyDrawingData(drawing, rows, {
  recipes: { crosshair },
  expectedRevision: drawing.revision,
})
console.log(count, 'rows created', drawing.listEntities().length, 'lines in revision', drawing.revision)
