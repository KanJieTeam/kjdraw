import assert from 'node:assert/strict'
import test from 'node:test'
import {
  exportPlanarContourApproximation as save, verifyPlanarContourApproximationFile as replay,
  exportPlanarContourFrame, readPlanarContourFrame, KJValidationError,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const {request} = roundingCases()[0]
const units = 'meter'
const formats = ['JSON','KJD','DXF']

function change(data,before,after) {
  const result = data.replace(before,after)
  assert.notEqual(result,data,String(before))
  return result
}

test('standalone world files bind format, units, geometry and source snapshots',async () => {
  for (const format of formats) {
    const source = structuredClone(request), options = {}
    const writing = save(source,format,units,options)
    source.operation = 'union'
    options.budget = 'boundary'
    const file = await writing
    assert.equal(file.status,'verified_checked',file.reason)
    assert.equal(file.geometry.budget,'cumulative')
    assert.ok(Object.isFrozen(file) && Object.isFrozen(file.geometry.contours))
    const next = structuredClone(request)
    const checking = replay(next,file.data,format,units,options)
    options.budget = 'cumulative'
    next.contours[0].vertices[0].point[0]++
    const result = await checking
    assert.equal(result.budget,'boundary')
    assert.deepEqual(result.contours,file.geometry.contours)
    await assert.rejects(replay(request,file.data,format,'millimeter'),KJValidationError)
    await assert.rejects(replay(request,{},format,units),KJValidationError)
    await assert.rejects(save(request,format,''),KJValidationError)
    for (const opts of [Object.create({budget:'boundary'}),Object.defineProperty({},'budget',{value:'boundary'})]) {
      await assert.rejects(save(request,format,units,opts),KJValidationError)
      await assert.rejects(replay(request,file.data,format,units,opts),KJValidationError)
    }
    for (const wrong of formats.filter(f => f !== format))
      await assert.rejects(replay(request,file.data,wrong,units),KJValidationError)
    if (format === 'JSON') continue
    const frame = await exportPlanarContourFrame(request,format,units)
    assert.equal(frame.status,'verified_checked')
    await assert.rejects(replay(request,frame.data,format,units),KJValidationError)
    await assert.rejects(readPlanarContourFrame(file.data,format,units),KJValidationError)
  }
  await assert.rejects(save(request,'PDF',units),KJValidationError)
})

test('ambiguous assignment never releases world file data under either feasible assignment',async () => {
  const near = rows => ({closed:true,vertices:rows.map(row => ({
    point: [...row.map(x => 500000000+x*2**-24),0],
  }))})
  const source = {operation:'intersection',tolerance:2e-7,contours:[
    near([[-4,9],[4,-7],[5,-8],[-3,8]]),near([[-8,-4],[8,4],[7,4],[-9,-4]]),
  ]}
  for (const format of formats) {
    const unique = await save({...source,tolerance:1.5e-7},format,units)
    assert.equal(unique.status,'verified_checked',unique.reason)
    const refused = {status:'refused',reason:'ambiguous-replay'}
    assert.deepEqual(await save(source,format,units),refused)
    assert.deepEqual(await replay(source,unique.data,format,units),refused)
  }
})

test('world JSON rejects conflicting units, untrusted proof fields and hidden changes to the cycles',async () => {
  const {data} = await save(request,'JSON',units)
  const verify = text => replay(request,text,'JSON',units)
  const bad = [
    change(data,'{','{"units":"inch",'),
    change(data,'{','{"\\u0075nits":"inch",'),
    change(data,'{','{"checksPassed":["file-readback"],'),
    change(data,'"bulge":0','"bulge":1e-400'),
    change(data,'"bulge":0','"width":1,"bulge":0'),
    change(data,'"closed":true','"closed":false'),
  ]
  for (const text of bad) await assert.rejects(verify(text),KJValidationError)
  for (const text of [
    change(data,'"hole":false','"hole":true'),
    change(data,'"bulge":0','"bulge":1'),
    change(data,'499999999.99999994','500000000'),
  ]) assert.deepEqual(await verify(text),{status:'refused',reason:'readback-mismatch'})
  const parsed = JSON.parse(data)
  parsed.contours.reverse()
  for (const ring of parsed.contours) ring.vertices.push(ring.vertices.shift())
  assert.equal((await verify(JSON.stringify(parsed,null,2))).status,'verified_checked')
})

test('native KJD requires the same rings via block membership and registry ownership',async () => {
  for (const framed of [false,true]) {
    const {data} = await (framed ? exportPlanarContourFrame : save)(request,'KJD',units)
    const check = text => framed ? readPlanarContourFrame(text,'KJD',units) : replay(request,text,'KJD',units)
    for (const mutate of [
      (doc,ids) => ids.pop(),
      (doc,ids) => ids.push(ids[0]),
      (doc,ids) => ids[0] = ids[1],
      doc => delete doc.header.units,
      doc => delete doc.schema,
      (doc,ids) => doc.objects[ids[0]].payload.constantWidth = 1,
      (doc,ids) => doc.objects[ids[1]].payload.vertices[2].endWidth = 1,
    ]) {
      const doc = JSON.parse(data)
      const ring = Object.values(doc.objects).find(e => e.type === 'LWPOLYLINE')
      mutate(doc,doc.objects[ring.ownerId].payload.entityIds)
      await assert.rejects(check(JSON.stringify(doc)),KJValidationError)
    }
    await assert.rejects(check(change(data,'"units":"meter"','"units":"inch","units":"meter"')),KJValidationError)
  }
})

test('DXF preflight rejects conflicts that the common importer can normalize away',async () => {
  const file = await save(request,'DXF',units)
  const data = file.data.replaceAll('\r\n','\n')
  const verify = text => replay(request,text,'DXF',units)
  const entity = '100\nAcDbPolyline\n'
  const section = '0\nSECTION\n2\nENTITIES\n'
  const extra = '0\nLINE\n10\n0\n20\n0\n11\n1\n21\n1\n'
  const tail = '0\nEOF'
  const handles = Array.from(data.matchAll(/0\nLWPOLYLINE\n5\n(\w+)\n/g),m => m[1])
  assert.equal(handles.length,2)
  const bad = [
    ['9\n$INSUNITS\n70\n6\n','9\n$INSUNITS\n70\n6\n9\n$INSUNITS\n70\n4\n'],
    ['9\n$INSUNITS\n70\n6\n',''],
    ['0\nENDBLK\n',extra+'0\nENDBLK\n'],
    [section,extra+section],
    [section,section+extra],
    [tail,section+extra+'0\nENDSEC\n'+tail],
    [tail,tail+'\n'+extra],
    ['LWPOLYLINE\n5\n'+handles[1]+'\n','LWPOLYLINE\n5\n'+handles[0]+'\n'],
    [/LWPOLYLINE\n5\n\w+\n330\n\w+\n/,'LWPOLYLINE\n5\nFFFA\n330\nFFFF\n'],
    ['10\n500000005\n20\n0\n','10\n500000005\n'],
    ['10\n500000005\n20\n0\n','10\n500000005\n40\n0\n20\n0\n'],
    ['10\n500000005\n20\n0\n','10\n500000005\n20\n1e-400\n'],
    ...['43\n2','40\n2\n40\n0','41\n1e-400','42\n1','38\n0','67\n1','410\nLayout1','230\n-1']
      .map(tag => [entity,entity+tag+'\n']),
  ]
  for (const [from,to] of bad) await assert.rejects(verify(change(data,from,to)),KJValidationError,String(to))
  assert.equal((await verify(data)).status,'verified_checked')
  assert.equal((await verify(change(data,'499999999.99999994','500000000'))).status,'refused')
})
