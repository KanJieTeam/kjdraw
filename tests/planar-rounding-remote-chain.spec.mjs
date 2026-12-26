import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, createKJDrawSDK, exportPlanarContourApproximation,
  verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, U = 2 ** -29, tolerance = 1e-7
const sdk = createKJDrawSDK(), units = 'millimeter', options = { budget:'boundary' }
// Quarter-turn the eight linked teeth and the isolated ninth tooth about the origin.
const ring = row => ({
  closed:true, vertices:row.map(([x,y]) => ({ point:[origin-y*U,origin+x*U,0], bulge:0 })),
})
const shift = (row,i) => row.map(([x,y]) => [x+6*i,y+5*i])
const a = []
for (const i of [0,1,2,3,4,5,6,7,10]) {
  a.push(...shift([[2,-1],[-3,2],[6,-3]],i))
  if (i < 7) a.push(...shift([[1,1],[5,5]],i))
}
a.push([66,35],[0,-20])
const input = { operation:'intersection', tolerance, contours:[
  ring(a), ring([[-2,-2],[64,53],[65,54],[-1,-1]]),
] }
const square = ring(shift([[0,0],[1,0],[1,1],[0,1]],10))

async function write(contours,format) {
  if (format === 'JSON') return JSON.stringify({ schema:'kjdraw.planar-world-contours.v1', units, contours })
  const doc = sdk.createDocument({ units })
  await doc.transact('Write remote contours', tx => {
    for (const row of contours) tx.createEntity('LWPOLYLINE',structuredClone(row))
  })
  return sdk.writeDocument(doc,format === 'DXF' ? { format, version:'2018' } : { format })
}

async function read(data,format) {
  if (format === 'JSON') return JSON.parse(data).contours
  const doc = await sdk.readDocument(data,{format})
  return doc.listEntities().map(({type,payload}) => {
    assert.equal(type,'LWPOLYLINE')
    return { closed:payload.closed, vertices:payload.vertices.map(({point,bulge}) => ({point,bulge})) }
  })
}

const rotate = (row,i) => row.slice(i).concat(row.slice(0,i))
function cycles(rows) {
  assert.equal(rows.length,16)
  return rows.map(({closed,vertices}) => {
    assert.equal(closed,true)
    assert.equal(vertices.length,4)
    const p = vertices.map(({point:[x,y,z],bulge}) => {
      assert.equal(z,0)
      assert.equal(bulge,0)
      return [(x-origin)/U,(y-origin)/U]
    })
    assert.ok(p.reduce((sum,[x,y],i) => sum+x*p[(i+1)%4][1]-y*p[(i+1)%4][0],0) > 0)
    return p.map((_,i) => JSON.stringify(rotate(p,i))).sort()[0]
  }).sort()
}

// In U and U² the nine small rings contribute 11998/3225 and 1056/1075 each.
// The seven bridges contribute 458/147 and 276/49 each. Max move is 69/43 U.
function bounds(proof) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  assert.deepEqual(proof.maxDistanceUpper,{ n:'69', d:'23085449216' })
  assert.deepEqual(proof.cumulativeDistanceUpper,{ n:'39007', d:'378745651200' })
  assert.deepEqual(proof.symmetricDifferenceUpper,{ n:'90807', d:'542233395135407718400' })
}

const formats = ['DXF','JSON','KJD']
test('the default cumulative budget refuses the remote chain without producing data', async () => {
  for (const format of formats) {
    const result = await exportPlanarContourApproximation(input,format,units)
    assert.equal(result.status,'refused')
    assert.ok(!('data' in result))
  }
})

test('boundary DXF → JSON → KJD preserves the 64 directed vertices and rejects remote edits', async () => {
  const graph = await computeAlgebraicBoolean(input)
  assert.equal(graph.points.length,64)
  const file = await exportPlanarContourApproximation(input,'DXF',units,options)
  assert.equal(file.status,'verified_checked',file.reason)
  bounds(file.geometry)
  const expected = cycles(file.geometry.contours)
  let rows
  for (const format of formats) {
    const verify = data => verifyPlanarContourApproximationFile(input,data,format,units,options)
    const data = rows ? await write(rows,format) : file.data
    rows = await read(data,format)
    assert.deepEqual(cycles(rows),expected)
    const proof = await verify(data)
    bounds(proof)
    assert.equal(proof.budget,'boundary')
    assert.equal(proof.tolerance,tolerance)
    assert.ok(proof.checksPassed.includes('file-readback'))
    bounds(checkRoundingReplay(graph,rows,tolerance,'boundary'))

    const index = rows.findIndex(r => r.vertices.every(v => v.point[1] > origin+52*U))
    assert.notEqual(index,-1)
    const replaced = rows.with(index,square)
    assert.equal(checkRoundingReplay(graph,replaced,tolerance,'boundary').reason,'ambiguous-replay')
    for (const wrong of [rows.toSpliced(index,1),replaced]) {
      assert.deepEqual(await verify(await write(wrong,format)),{ status:'refused', reason:'readback-mismatch' })
    }
    rows = rows.toReversed().map(({closed,vertices},i) => ({closed,vertices:rotate(vertices,1+i%3)}))
  }
})
