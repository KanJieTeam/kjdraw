import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computeAlgebraicBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { exactLinearFrames, splitLinearFrame } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

const ring = points => ({closed:true,vertices:points.map(([x,y]) => ({point:[x,y,0],bulge:0}))})
const intersection = rows => ({operation:'intersection',tolerance:1e-7,contours:rows.map(ring)})

test('irrelevant clip vertices cannot crowd the recoverable diagonal cut out of sixteen native trials',async () => {
  const h = 2**-53, left = -2+2**-51
  const ticks = x => BigInt(x*2**53)
  // In the old diagonal enumeration, the first lossless choice was 21st
  // on X but 16th on Y. Nothing added here intersects the triangle.
  const triangle = [[-1,-1],[1,1],[-1,1]]
  const clips = [
    [[left,h],[6,h],[6,.125],[6,.25],[6,.375],[6,2],[-.125,2],[-.25,2],[-.5,2],[-.75,2],[left,2]],
    [[left,h],[6,h],[5.875,.125],[5.75,.25],[5.875,.375],[6,2],[-.125,1.875],[-.25,1.75],[-.5,1.8125],[-.75,1.875],[left,2]],
    [[left,h],[6,h],[6,2],...Array.from({length:48},(_,i) => [-(i+1)/64,2]),[left,2]],
  ]
  for (const clip of clips) for (const swap of [false,true]) for (const reverse of [false,true]) {
    const rows = (reverse ? [clip,triangle] : [triangle,clip]).map(r =>
      r.map(([x,y]) => swap ? [y,x] : [x,y]))
    const request = intersection(rows)
    const localized = exactLinearFrames(await computeAlgebraicBoolean(request))
    assert.equal(localized.status,'localized')
    const candidates = Array.from(localized.candidates)
    assert.ok(candidates.length > 0 && candidates.length <= 16)
    const frame = await computePlanarContourFrame(request)
    assert.equal(frame.status,'verified_checked',frame.reason)
    const {origin,localContours} = frame
    const local = intersection(rows.map(r => r.map(([x,y]) => [x-origin[0],y-origin[1]])))
    assert.equal(certifyPlanarBoolean(local,localContours).status,'verified_exact')
    assert.equal(localContours.length,1)
    assert.ok(localContours[0].vertices.some(({point}) => [0,1].every(i =>
      ticks(origin[i])+ticks(point[i]) === 1n)))
    const file = await exportPlanarContourFrame(request,'DXF','meter')
    assert.equal(file.status,'verified_checked',file.reason)
    assert.deepEqual(await verifyPlanarContourFrameFile(request,file.data,'DXF','meter'),frame)
  }
})

test('subdivision inserts only distinct exact interior cuts, in directed order',() => {
  const source = [ring([[4,0],[-4,0],[-4,-4],[4,-4]])]
  const cuts = [
    ring([[2,0],[3,0],[4,0],[5,0],[0,Number.MIN_VALUE],[-2,0]]),
    ring([[-4,-3],[-4,-1],[-4,-4],[-4,-5],[3,0]]),
  ]
  const original = structuredClone(source)
  const result = splitLinearFrame(source,cuts)
  assert.deepEqual(source,original)
  assert.deepEqual(result,[ring([[4,0],[3,0],[2,0],[-2,0],[-4,0],[-4,-1],[-4,-3],[-4,-4],[4,-4]])])
  assert.deepEqual(splitLinearFrame(result,cuts),result)
})

test('non-dyadic cuts next to the lossless sixteenth still refuse all frame formats',async () => {
  const h = 2**-52
  for (const top of [14,16]) {
    // x = 1+h/(top+1) at y=0 has an odd denominator of 15 or 17.
    const request = intersection([
      [[1,-1],[1+h,top],[2,top]],
      [[0,0],[2.5,0],[2.5,18],[0,18]],
    ])
    const refused = {status:'refused',reason:'inexact-frame'}
    assert.deepEqual(await computePlanarContourFrame(request),refused)
    for (const format of ['JSON','KJD','DXF']) {
      const file = await exportPlanarContourFrame(request,format,'meter')
      assert.deepEqual(file,refused)
      assert.equal('data' in file,false)
    }
  }
})
