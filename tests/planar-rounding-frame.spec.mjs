import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContours, computePlanarContourFrame,
  createKJDrawSDK, exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const sdk = createKJDrawSDK()
const units = 'meter'
const json = value => JSON.parse(JSON.stringify(value))
const canonical = rings => rings.map(r => r.map((_,i) =>
  r.slice(i).concat(r.slice(0,i)).join('|')).sort()[0]).sort()

// Compare the actual world graph without ever adding the two coordinates
// as doubles. All eighteen analytic outputs lie on this dyadic grid.
const ticks = x => BigInt(x*2**29)
function checkWorld({origin,localContours}, graph) {
  const actual = localContours.map(r => r.vertices.map(({point}) =>
    [0,1].map(i => ticks(origin[i])+ticks(point[i])).join(',')))
  const expected = graph.loops.map(loop => loop.map(e => {
    const p = graph.points[graph.edges[e].from]
    return [p.x,p.y].map(x => {
      const n = BigInt(x) << BigInt(29+graph.exponent)
      assert.equal(n%BigInt(p.w),0n)
      return n/BigInt(p.w)
    }).join(',')
  }))
  assert.deepEqual(canonical(actual),canonical(expected))
}

test('retain all 18 unrounded world graphs through three consecutive frame exchanges', async t => {
  const cases = roundingCases()
  assert.equal(cases.length,18)
  for (const {label,request} of cases) await t.test(label,async () => {
    await assert.rejects(computePlanarContours(request),/World writeback/)
    const graph = await computeAlgebraicBoolean(request)
    const frame = await computePlanarContourFrame(request)
    assert.equal(frame.status,'verified_checked',frame.reason)
    assert.equal(frame.tolerance,1e-7)
    assert.equal(frame.cumulativeDistanceUpper,0)
    assert.equal(frame.symmetricDifferenceUpper,0)
    assert.ok(Object.isFrozen(frame.origin))
    checkWorld(frame,graph)
    const schema = 'kjdraw.planar-local-contours.v1'
    const expected = {origin:frame.origin,localContours:frame.localContours}
    for (const format of ['JSON','KJD','DXF']) {
      const context = format === 'DXF' ? {format,version:'2018'} : {format}
      const exported = await exportPlanarContourFrame(request,format,units)
      assert.equal(exported.status,'verified_checked',exported.reason)
      assert.equal(exported.format,format)
      assert.equal(exported.units,units)
      assert.equal(typeof exported.data,'string')
      assert.deepEqual(exported.frame,frame)
      let data = exported.data
      for (let pass = 0; pass < 3; pass++) {
        const decoded = await readPlanarContourFrame(data,format,units)
        if (format === 'JSON') {
          assert.deepEqual(JSON.parse(data),{schema,units,...expected})
          assert.deepEqual(decoded,expected)
        }
        checkWorld(decoded,graph)
        assert.deepEqual(await verifyPlanarContourFrame(request,decoded),frame)
        if (pass === 2) break
        if (format === 'JSON') {
          const {origin,localContours} = decoded
          data = JSON.stringify({schema,units,origin,localContours})
        } else {
          data = await sdk.writeDocument(await sdk.readDocument(data,{format}),context)
        }
      }
    }
  })
})

test('frame replay binds translation, directed cycle multiplicity and optional hole flags',async () => {
  const {request} = roundingCases()[0]
  const frame = await computePlanarContourFrame(request)
  for (const change of [
    f => { f.origin[0] += 2**-24 },
    f => { f.localContours[0].vertices[0].point[1] += 2**-32 },
    f => { f.localContours[0].hole = true },
    f => f.localContours[0].vertices.reverse(),
    f => f.localContours.pop(),
  ]) {
    const changed = json(frame)
    change(changed)
    assert.equal((await verifyPlanarContourFrame(request,changed)).status,'refused')
  }
  const rotated = json(frame)
  rotated.localContours.reverse()
  for (const {vertices} of rotated.localContours) vertices.push(vertices.shift())
  assert.deepEqual(await verifyPlanarContourFrame(request,rotated),frame)
})

test('a decoded block must be a single translation with the requested units',async () => {
  const {request} = roundingCases()[13]
  const {data} = await exportPlanarContourFrame(request,'DXF',units)
  const reopen = () => sdk.readDocument(data,{format:'DXF'})
  const doc = await reopen()
  await assert.rejects(readPlanarContourFrame(data,'DXF','millimeter'),/units/)
  for (const patch of [{scale:[1,2,1]}, {rotation:1}, {basePoint:[1,0,0]}]) {
    const changed = await reopen()
    const [insert] = changed.listEntities({type:'INSERT'})
    const id = 'basePoint' in patch ? insert.payload.blockRecordId : insert.id
    await changed.transact('Alter frame', tx => tx.updateObject(id,{payload:patch}))
    const modified = await sdk.writeDocument(changed,{format:'KJD'})
    await assert.rejects(readPlanarContourFrame(modified,'KJD',units),/INSERT|zero-base/)
  }
  await doc.transact('Add model entity',tx => tx.createEntity('POINT',{position:[0,0,0]}))
  await assert.rejects(readPlanarContourFrame(await sdk.writeDocument(doc,{format:'KJD'}),'KJD',units),/INSERT/)
})

test('non-dyadic local cuts never acquire a zero-displacement certificate',async () => {
  const ring = points => ({closed:true,vertices:points.map(([x,y]) => ({point:[x,y,0]}))})
  const request = {operation:'intersection',contours:[
    ring([[0,0],[5,0],[5,5],[0,5]]),ring([[1,-1],[2,2],[1,3]]),
  ]}
  const refused = {status:'refused',reason:'inexact-frame'}
  assert.deepEqual(await computePlanarContourFrame(request),refused)
  for (const format of ['JSON','KJD','DXF']) {
    const result = await exportPlanarContourFrame(request,format,units)
    assert.equal('data' in result,false,format)
    assert.deepEqual(result,refused,format)
  }
})

test('a nonzero fallback origin resolves a half-ulp cut even for inputs spanning zero',async () => {
  const contours = [
    [[-1,0],[3,0],[3,4],[-1,4]],
    [[1,-1],[1+2**-52,1],[2,1],[2,-1]],
  ].map(r => ({closed:true,vertices:r.map(([x,y]) => ({point:[x,y,0]}))}))
  const request = {operation:'intersection',tolerance:1e-7,contours}
  for (const format of ['KJD','DXF']) {
    const result = await exportPlanarContourFrame(request,format,units)
    assert.equal(result.status,'verified_checked',result.reason)
    const actual = await readPlanarContourFrame(result.data,format,units)
    assert.deepEqual(actual.origin,[1,0,0])
    assert.ok(actual.localContours[0].vertices.some(({point:[x,y]}) => x === 2**-53 && y === 0))
  }
})

test('use cut coordinates and retry after native local construction loses a cut',async () => {
  const C = 50_000_000, h = 2**-54, u = 2**-27, y = 2**-53, L = -2+2**-51
  const cases = [
    [[[C-0.5,-1],[C+1.5,1],[C-0.5,1]],[[C-2,h],[C+2+u,h],[C+2+u,2],[C-2,2]]],
    [[[-1,-1],[1,1],[-1,1]],[[L,y],[6,y],[6,2],[L,2]]],
  ]
  for (const [index,rows] of cases.entries()) {
    const contours = rows.map(r => ({closed:true,vertices:r.map(([x,y]) => ({point:[x,y,0]}))}))
    const request = {operation:'intersection',tolerance:1e-7,contours}
    const result = await exportPlanarContourFrame(request,'DXF',units)
    assert.equal(result.status,'verified_checked',result.reason)
    const actual = await readPlanarContourFrame(result.data,'DXF',units)
    // Reconstruct the intersection coordinate in units of 2^-54.
    const ticks = x => BigInt(x*2**54)
    const expected = index === 0 ? [ticks(C+0.5)+1n,1n] : [2n,2n]
    const points = actual.localContours[0].vertices.map(({point:[x,y]}) =>
      [ticks(actual.origin[0])+ticks(x),ticks(actual.origin[1])+ticks(y)])
    assert.ok(points.some(([x,y]) => x === expected[0] && y === expected[1]))
    assert.equal(result.frame.cumulativeDistanceUpper,0)
  }
})
