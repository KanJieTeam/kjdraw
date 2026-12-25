import assert from 'node:assert/strict'
import test from 'node:test'
import {exportCheckedPlanarContours, createKJDrawSDK, comparePlanarContourReadback} from '../packages/kjdraw-sdk/src/index.js'

const o = 99_000_000
const ring = rows => ({closed: true, vertices: rows.map(([x,y,bulge=0])=>({point:[x+o,y-o,0],bulge}))})
const disk = (r,x=0) => ring([[x-r,0,1],[x+r,0,1]])
const near = {operation:'offset', distance:0.24999999906867743, tolerance:2e-7, contours:[
  ring([[-5,0],[5,0,1]]), ring([[.5,6.5],[8.5,.5],[11.5,4.5],[3.5,10.5]])]}

for(const format of ['DXF','KJD']) test(format+' checked export keeps separated arcs, holes and empty results',async()=>{
  for (const [request,count] of [[near,2],
    [{operation:'difference',contours:[disk(5),disk(1)]},2],
    [{operation:'intersection',contours:[disk(5),disk(1,7)]},0]]) {
    const {geometry,data,readback}=await exportCheckedPlanarContours(request,format,'millimeter')
    assert.equal(typeof data,'string')
    assert.equal(readback.status,'verified_checked')
    assert.ok(readback.checksPassed.includes('units'))
    assert.ok(readback.omitted.includes('independent-set-equivalence'))
    assert.equal(geometry.contours.length,count)
    const actual=await createKJDrawSDK().readDocument(data,{format})
    const rings=actual.listEntities().map(({payload})=>({closed:payload.closed,vertices:payload.vertices}))
    assert.equal(comparePlanarContourReadback(geometry.contours,rings).status,'verified_checked')
    if (rings.length) {
      const bad=structuredClone(rings)
      bad[0].vertices[0].point[0]+=2**-26
      assert.equal(comparePlanarContourReadback(geometry.contours,bad).status,'unverified')
    }
  }
})
test('checked export refuses missing units and unsupported formats',async()=>{
  await assert.rejects(exportCheckedPlanarContours(near,'DXF',''),/units/)
  await assert.rejects(exportCheckedPlanarContours(near,'SVG','meter'),/DXF/)
})
