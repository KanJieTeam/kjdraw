import assert from 'node:assert/strict'
import test from 'node:test'
import {
  comparePlanarContourReadback, createKJDrawSDK, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile, KJValidationError,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const sdk = createKJDrawSDK()
const units = 'millimeter'
const schema = 'kjdraw.planar-local-contours.v1'
const square = (a,b) => ({
  closed:true, vertices:[[a,a],[b,a],[b,b],[a,b]].map(([x,y]) => ({point:[x,y,0]})),
})

// Simulate a consumer rebuilding a drawing from the JSON geometry alone.
// No request, certificate or world-coordinate addition is available here.
async function fromLocalFile(data) {
  const {origin,localContours} = await readPlanarContourFrame(data,'JSON',units)
  const doc = sdk.createDocument({units})
  await doc.transact('Import translated contours', tx => {
    const block = tx.upsertTableRecord('blockRecords',{
      name:'IMPORTED_CONTOURS',payload:{basePoint:[0,0,0],entityIds:[]},
    })
    for (const {vertices} of localContours.toReversed()) {
      const shifted = vertices.slice(1).concat(vertices[0])
      tx.createEntity('LWPOLYLINE',{closed:true,vertices:shifted},{ownerId:block.id})
    }
    tx.createEntity('INSERT',{blockRecordId:block.id,position:origin,rotation:0,scale:[1,1,1]})
  })
  return sdk.writeDocument(doc,{format:'KJD'})
}

test('preserve the original frame through JSON → KJD → DXF → KJD → JSON',async () => {
  const t = Number.MIN_VALUE, w = 1+2**-52
  function narrow(base, cap, extra = []) {
    return {operation:'intersection',tolerance:1e-7,contours:[
      [[-2,base],[w,base],[1-w,base+2*cap],...extra,[-.5,2]],
      [[0,base],[.5,base+3*t],[w,base],[1,-2],[.5,-2]],
    ].map(row => ({
      closed:true,vertices:row.map(([x,y]) => ({point:[x,y,0],bulge:0})),
    }))}
  }
  const cases = [
    ...roundingCases().map(c => c.request),
    narrow(t,3*t),
    narrow(2**-1023,4*t),
    narrow(0,1e-32,[[-.25,4e-32]]),
    {operation:'intersection',contours:[square(0,1),square(2,3)]},
    {operation:'difference',contours:[square(0,5),square(1,3)]},
    {operation:'union',contours:[square(0,1),square(1,2)]},
  ]
  assert.equal(cases.length,24)
  for (const request of cases) {
    const first = await exportPlanarContourFrame(request,'JSON',units)
    assert.equal(first.status,'verified_checked',first.reason)
    let data = await fromLocalFile(first.data)
    for (const [format,next] of [['KJD','DXF'],['DXF','KJD'],['KJD','JSON']]) {
      const proof = await verifyPlanarContourFrameFile(request,data,format,units)
      assert.deepEqual(proof,first.frame)
      if (next === 'JSON') {
        const {origin,localContours} = await readPlanarContourFrame(data,format,units)
        assert.deepEqual(origin,first.frame.origin)
        assert.equal(comparePlanarContourReadback(first.frame.localContours,localContours).status,'verified_checked')
        data = JSON.stringify({schema,units,origin,localContours})
      } else {
        const doc = await sdk.readDocument(data,{format})
        data = await sdk.writeDocument(doc,next === 'DXF' ? {format:next,version:'2018'} : {format:next})
      }
    }
    assert.deepEqual(await verifyPlanarContourFrameFile(request,data,'JSON',units),first.frame)
  }
})

test('frame file verification snapshots the source and rejects mismatched coordinates or units',async () => {
  for (const format of ['JSON','KJD','DXF']) {
    const {request} = roundingCases()[0]
    const file = await exportPlanarContourFrame(request,format,units)
    const verifying = verifyPlanarContourFrameFile(request,file.data,format,units)
    request.tolerance = 1e-4
    request.contours[0].vertices[0].point[0]++
    assert.deepEqual(await verifying,file.frame)
    await assert.rejects(verifyPlanarContourFrameFile(request,file.data,format,'meter'),KJValidationError)
  }
  const {request} = roundingCases()[0]
  const file = await exportPlanarContourFrame(request,'JSON',units)
  const altered = JSON.parse(file.data)
  const [x] = altered.origin
  const point = altered.localContours[0].vertices[0].point
  const oldX = point[0]
  point[0] += 2**-32
  assert.notEqual(point[0],oldX)
  assert.equal(point[0]+x,oldX+x)
  assert.deepEqual(await verifyPlanarContourFrameFile(request,JSON.stringify(altered),'JSON',units),
    {status:'refused',reason:'frame-mismatch'})
})
