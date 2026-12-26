import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createKJDrawSDK, exportPlanarContourApproximation, verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK(), units = 'millimeter'
const origin = 12e6, ulp = 2 ** -29
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point:[origin+x*ulp,origin+y*ulp,0], bulge:0 })),
})
const input = { operation:'intersection', tolerance:1e-7, contours:[
  ring([[5,-1],[0,3],[5,1],[3,2],[6,1],[5,3],[13,4],[20,7],[21,5]]),
  ring([[-1,0],[27,8],[28,9],[0,1]]),
] }
const rotate = (row,i) => row.slice(i).concat(row.slice(0,i))
const reorder = rows => rows.toReversed().map(({closed,vertices},i) =>
  ({closed,vertices:rotate(vertices,1+i%3)}))
const contacts = rows => rows.flatMap(r => r.vertices).filter(({point:[x,y]}) =>
  x === origin+13*ulp && y === origin+4*ulp)

function cycles(rows) {
  assert.equal(rows.length,4)
  assert.equal(new Set(rows.flatMap(r => r.vertices.map(v => v.point.join(',')))).size,15)
  assert.equal(contacts(rows).length,2)
  return rows.map(({closed,vertices}) => {
    assert.equal(closed,true)
    assert.equal(vertices.length,4)
    const points = vertices.map(({point,bulge}) => [point,bulge])
    return points.map((_,i) => JSON.stringify(rotate(points,i))).sort()[0]
  }).sort()
}

async function read(data,format) {
  if (format === 'JSON') return JSON.parse(data).contours
  const doc = await sdk.readDocument(data,{format})
  return doc.listEntities().map(({payload:{closed,vertices}}) => ({
    closed, vertices:vertices.map(({point,bulge}) => ({point:[...point],bulge})),
  }))
}

async function write(contours,format) {
  if (format === 'JSON')
    return JSON.stringify({schema:'kjdraw.planar-world-contours.v1',units,contours})
  const doc = sdk.createDocument({units})
  await doc.transact('Write reordered rings', tx => {
    for (const row of contours) tx.createEntity('LWPOLYLINE',structuredClone(row))
  })
  return sdk.writeDocument(doc,format === 'DXF' ? {format,version:'2018'} : {format})
}

for (const budget of ['cumulative','boundary']) {
  test(`four rings keep a single junction through KJD → DXF → JSON (${budget})`, async () => {
    const file = await exportPlanarContourApproximation(input,'KJD',units,{budget})
    assert.equal(file.status,'verified_checked',file.reason)
    const expected = cycles(file.geometry.contours)
    let rows = await read(file.data,'KJD')
    assert.deepEqual(cycles(rows),expected)
    for (const format of ['KJD','DXF','JSON']) {
      const verify = data => verifyPlanarContourApproximationFile(input,data,format,units,{budget})
      const data = await write(reorder(rows),format)
      rows = await read(data,format)
      assert.deepEqual(cycles(rows),expected,format)
      const proof = await verify(data)
      assert.equal(proof.status,'verified_checked',proof.reason)
      assert.equal(proof.budget,budget)
      assert.ok(proof.checksPassed.includes('file-readback'))
      for (const key of ['cumulativeDistanceUpper','maxDistanceUpper','symmetricDifferenceUpper'])
        assert.deepEqual(proof[key],file.geometry[key])

      const split = structuredClone(rows)
      contacts(split)[0].point[0] += ulp
      const edited = await write(split,format)
      assert.equal(contacts(await read(edited,format)).length,1)
      assert.deepEqual(await verify(edited),{status:'refused',reason:'readback-mismatch'})
    }
  })
}
