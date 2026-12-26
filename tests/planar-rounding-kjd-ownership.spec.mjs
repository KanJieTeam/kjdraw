import assert from 'node:assert/strict'
import test from 'node:test'
import {
  exportPlanarContourApproximation as save,
  verifyPlanarContourApproximationFile as replay,
  KJValidationError,
} from '../packages/kjdraw-sdk/src/index.js'

const units = 'millimeter'
const square = x => ({
  closed: true,
  vertices: [[x,0],[x+4,0],[x+4,4],[x,4]].map(([x,y]) => ({ point: [x,y,0] })),
})
const intersection = x => ({ operation: 'intersection', contours: [square(0),square(x)] })
const overlap = intersection(2), empty = intersection(10)

async function drawing(request = overlap) {
  const file = await save(request,'KJD',units)
  assert.equal(file.status,'verified_checked',file.reason)
  assert.equal(file.geometry.contours.length,request === empty ? 0 : 1)
  return JSON.parse(file.data)
}

const ring = doc => Object.values(doc.objects).find(e => e.type === 'LWPOLYLINE')
const reject = (doc,request = overlap) =>
  assert.rejects(replay(request,JSON.stringify(doc),'KJD',units),KJValidationError)

test('legacy scene import cannot supply default millimeters for an inch drawing', async () => {
  const { type, payload: { closed, vertices } } = ring(await drawing())
  await reject({ units: 'inch', entities: [{ type, closed, vertices }] })
})

test('empty intersections require an actual empty KJD drawing', async () => {
  await drawing(empty)
  await reject({},empty)
  await reject({ units, contours: [square(0)] },empty)
})

test('swapping space IDs cannot turn paper geometry into model geometry', async () => {
  const doc = await drawing()
  const { modelSpaceId: model, paperSpaceIds: [paper] } = doc.spaces
  const entity = ring(doc)
  entity.ownerId = paper
  doc.objects[model].payload.entityIds = []
  doc.objects[paper].payload.entityIds = [entity.id]
  doc.spaces.modelSpaceId = paper
  doc.spaces.paperSpaceIds = [model]
  await reject(doc)
})

test('KJD migration cannot coerce a string into a closed polyline', async () => {
  const doc = await drawing()
  const { payload } = ring(doc)
  delete payload.contractVersion
  payload.closed = 'false'
  await reject(doc)
})

test('KJD requires a boolean erased flag even when the ring remains visible', async () => {
  const doc = await drawing()
  ring(doc).erased = 0
  await reject(doc)
})

test('a truthy erased string cannot hide a ring for an empty intersection', async () => {
  const doc = await drawing()
  ring(doc).erased = 'false'
  await reject(doc,empty)
})
