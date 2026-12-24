import test from 'node:test'
import assert from 'node:assert/strict'
import { KJDocument } from '../packages/kjdraw-sdk/src/document.js'
import {
  applyDrawingRepairs, auditDrawing, diffDrawings, planDrawingRepairs, verifyDrawingDXF,
} from '../packages/kjdraw-sdk/src/drawing-review.js'

const line = (tx, id, start, end, props = {}, options = {}) => tx.createEntity('LINE', { start, end, ...props }, { id, ...options })
async function drawing(build) {
  const doc = KJDocument.create()
  await doc.transact('Fixtures', build)
  return doc
}
const codes = doc => auditDrawing(doc).map(issue => issue.code)

test('audit covers duplicates, degeneracy, open paths and self-crossings without a write', async () => {
  const doc = await drawing(tx => {
    line(tx, 'first', [0, 0], [5, 0])
    line(tx, 'reversed', [5, 0], [0, 0])
    line(tx, 'zero', [2, 0], [2, 0])
    tx.createEntity('LWPOLYLINE', { vertices: [[20,0],[25,5],[20,5],[25,0]] }, { id: 'bow' })
  })
  const previous = doc.serialize()
  const issues = auditDrawing(doc)
  assert.deepEqual(issues.map(i => i.code), ['duplicate', 'zero-length', 'open-contour', 'intersection'])
  assert.deepEqual(issues.at(-1).entityIds, ['bow'])
  assert.equal(issues[1].severity, 'error')
  assert.deepEqual(auditDrawing(doc, { spatial: false }).map(i => i.code), ['duplicate','zero-length','open-contour'])
  assert.equal(doc.serialize(), previous)
})

test('finite-segment intersections, spacing, shared endpoints and elevations are distinguished', async () => {
  const doc = await drawing(tx => {
    line(tx, 'edge', [0,0], [10,0])
    line(tx, 'joint', [10,0], [12,0])
    line(tx, 'near', [1,0.2], [3,0.2])
    line(tx, 'cross', [7,-2], [7,2])
    line(tx, 'above', [0,1,3], [10,-1,3])
    tx.createEntity('CIRCLE', { center:[2,0.55], radius:0.1 }, { id:'hole' })
    tx.createEntity('CIRCLE', { center:[7,2], radius:0.5 }, { id:'touch' })
  })
  const results = auditDrawing(doc, { minSpacing:0.3 }).map(i => i.code + '-' + i.entityIds.join('-')).sort()
  assert.deepEqual(results, ['clearance-edge-near','clearance-near-hole','intersection-cross-touch','intersection-edge-cross'])
  assert.equal(codes(doc).includes('clearance'), false)
})

test('label QA uses annotation text, and detects missing leader and hatch links', async () => {
  const doc = await drawing(tx => {
    tx.createEntity('DIMENSION', { definitionPoints:[[0,10],[0,0],[10,0]], textPosition:[5,10] }, {id:'dimension'})
    tx.createEntity('TEXT', { position:[5,10], text:'Label', height:2 }, { id:'label' })
    tx.createEntity('LEADER', { vertices:[[0,0],[10,10]], annotationId:'missing' }, {id:'leader'})
    tx.createEntity('HATCH', { boundaryLoops:[{ vertices:[[0,0],[10,0],[10,10]], sourceBoundaryIds:['unknown'] }] }, {id:'hatch'})
  })
  const issues = auditDrawing(doc)
  assert.deepEqual(issues.filter(i => i.code === 'missing-association').flatMap(i => i.entityIds), ['leader','hatch'])
  assert.deepEqual(issues.find(i => i.code === 'label-overlap')?.entityIds, ['dimension','label'])
})

test('rules receive immutable entities and limits fail visibly', async () => {
  const doc = await drawing(tx => {
    for (let i=0; i<500; i++) line(tx, 'line-'+i, [0,0], [2,i])
  })
  const result = auditDrawing(doc, { spatial:false, rules:[entities => {
    assert.ok(Object.isFrozen(entities) && Object.isFrozen(entities[0]))
    return [{code:'fixture', severity:'warning', message:'custom', entityIds:[entities[0].id]}]
  }] })
  assert.deepEqual(result.map(i => i.code), ['fixture'])
  assert.equal(auditDrawing(doc, {maxPairs:20}).at(-1).code, 'audit-truncated')
  assert.throws(() => auditDrawing(doc, {minSpacing:Infinity}))
  assert.throws(() => auditDrawing(doc, {maxPairs:0}))
  assert.throws(() => auditDrawing(doc, {maxIssues:0}))
  assert.throws(() => auditDrawing(doc, {tolerance:-1}))
})

test('approval is explicit, bound to one live document and undoable as one revision', async () => {
  const doc = await drawing(tx => {
    line(tx, 'good', [0,0], [20,0])
    line(tx, 'copy', [0,0], [20,0])
    line(tx, 'zero', [1,1], [1,1])
    line(tx, 'near-zero', [10,5], [10+1e-11,5])
    line(tx, 'different-style', [0,0], [20,0], {color:5})
    line(tx, 'backwards', [20,0], [0,0])
  })
  const plan = planDrawingRepairs(doc)
  assert.deepEqual(plan.entityIds, ['copy','zero'])
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.repairs[0]))
  await assert.rejects(applyDrawingRepairs(doc, plan, {approved:false}))
  await assert.rejects(applyDrawingRepairs(doc, {...plan, entityIds:['good']}, {approved:true}))
  await assert.rejects(applyDrawingRepairs(doc.fork(), plan, {approved:true}))
  assert.equal(doc.revision, 1)
  assert.deepEqual(await applyDrawingRepairs(doc, plan, {approved:true}), ['copy','zero'])
  assert.equal(doc.revision, 2)
  assert.equal(doc.listEntities().length, 4)
  assert.equal(doc.getObject('copy', {includeErased:true}).erased, true)
  await doc.undo()
  assert.equal(doc.listEntities().length, 6)
  await assert.rejects(applyDrawingRepairs(doc, plan, {approved:true}), /stale/)
  await doc.redo()
  assert.equal(doc.listEntities().length, 4)
})

test('protected, locked, extended and referenced entities are never auto-repaired', async () => {
  const doc = await drawing(tx => {
    const layer = tx.upsertTableRecord('layers',{ name:'Locked',type:'LAYER',payload:{locked:true} })
    line(tx, 'first', [0,0], [10,0])
    line(tx, 'referenced', [0,0], [10,0])
    line(tx, 'protected', [1,0], [1,0], { layerId:layer.id })
    line(tx, 'extended', [2,0], [2,0], {}, { extension:{ xdata:{OWNER:['tag']} } })
    tx.createEntity('DIMENSION', {definitionPoints:[[0,5],[0,0],[10,0]], dimensionAssociations:[{definitionPointIndex:1,entityId:'referenced',feature:'start'}]})
  })
  const plan = planDrawingRepairs(doc)
  assert.deepEqual(plan.entityIds, [])
  assert.deepEqual(await applyDrawingRepairs(doc, plan, {approved:true}), [])
  assert.equal(doc.revision, 1)
})

test('drawing diff follows active identity across deletion, persistence, editing and undo', async () => {
  const before = await drawing(tx => {
    for (const id of ['stay','gone','changed']) line(tx,id,[0,0],[1,1])
  })
  const after = KJDocument.open(before.serialize())
  await after.transact('Change', tx => {
    tx.eraseObject('gone')
    tx.updateObject('changed', {payload:{end:[3,4]}})
    line(tx, 'new', [5,0], [6,1])
  })
  assert.deepEqual(diffDrawings(before,after), {added:['new'],removed:['gone'],modified:['changed'],unchanged:['stay']})
  await after.undo()
  assert.deepEqual(diffDrawings(before,after).unchanged.sort(), ['changed','gone','stay'])
})

test('ASCII DXF round trip compares handles, geometry, layers and counts', async () => {
  const doc = await drawing(tx => {
    line(tx,'outline',[0,0],[20,0])
    tx.createEntity('CIRCLE', {center:[2,3],radius:1})
    tx.createEntity('LWPOLYLINE',{vertices:[[1,3],[3,4],[5,3]],closed:true})
    tx.createEntity('TEXT',{position:[0,6],height:1.5,text:'A1'})
  })
  assert.deepEqual(await verifyDrawingDXF(doc), {ok:true,sourceCount:4,reopenedCount:4,issues:[]})
  const invalid = await drawing(tx => tx.createEntity('LEADER',{vertices:[[1,2],[3,4]],annotationId:'nonexistent'}))
  assert.equal((await verifyDrawingDXF(invalid)).ok, false)
})

test('DXF verification counts native dimensions separately from generated pictures', async () => {
  const doc = await drawing(tx => {
    line(tx, 'outline', [0,0], [10,0])
    tx.createEntity('DIMENSION', { definitionPoints:[[0,5],[0,0],[10,0]] })
  })
  assert.deepEqual(await verifyDrawingDXF(doc), {ok:true, sourceCount:2, reopenedCount:2, generatedPictureEntities:6, issues:[]})
})

test('declared grid only exempts orthogonal crossings inside the same table', async () => {
  const grid = { reviewGridId:'table-a' }
  const doc = await drawing(tx => {
    line(tx, 'row', [0,0], [10,0], grid)
    line(tx, 'col', [5,-2], [5,2], grid)
    line(tx, 'duplicate', [5,-2], [5,2], grid)
    line(tx, 'overlap', [8,0], [15,0], grid)
    line(tx, 'other', [2,-2], [2,2], {reviewGridId:'table-b'})
    line(tx, 'outside', [6,-2], [6,2])
  })
  const issues = auditDrawing(doc)
  assert.deepEqual(issues.filter(i => i.code === 'intersection').map(i => i.entityIds.join('-')).sort(),
    ['row-other','row-outside','row-overlap'])
  assert.deepEqual(issues.find(i => i.code === 'duplicate').entityIds, ['col','duplicate'])
  assert.deepEqual(planDrawingRepairs(doc).entityIds, [])
})

test('equal annotations in different spaces never collide', async () => {
  const doc = KJDocument.create()
  const payload = { text:'Example', position:[1,2], height:3 }
  await doc.transact('spaces', tx => {
    tx.createEntity('TEXT', payload)
    tx.createEntity('TEXT', payload, {ownerId:doc.spaces.paperSpaceIds[0]})
  })
  assert.deepEqual(auditDrawing(doc), [])
})

test('a queued edit invalidates an approved plan before any soft deletion', async () => {
  const doc = await drawing(tx => line(tx,'zero',[0,0],[0,0]))
  const plan = planDrawingRepairs(doc)
  const correction = doc.transact('Fix geometry', tx => tx.updateObject('zero',{payload:{end:[1,0]}}))
  const applying = applyDrawingRepairs(doc,plan,{approved:true})
  await correction
  await assert.rejects(applying, /revision conflict/i)
  assert.equal(doc.getObject('zero').payload.end[0],1)
})
