import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, createKJDrawSDK, exportPlanarContourApproximation as save,
  KJValidationError, verifyPlanarContourApproximationFile as verify,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const sdk = createKJDrawSDK(), units = 'meter', tolerance = 1e-7
const origin = 12e6, U = 2**-29
const ring = row => ({ closed:true, vertices:row.map(([x,y]) =>
  ({ point:[origin+x*U,origin+y*U,0], bulge:0 })) })

// Same two independent contacts as replay-disjoint. Only the last two
// strokes each contribute two rings.
const stroke = [], manual = []
for (let i=0; i<14; i++) {
  const shift = row => row.map(([x,y]) => [x+20*i,y+10*i])
  const add = (source,...rows) => {
    stroke.push(...shift(source))
    manual.push(...rows.map(row => ring(shift(row))))
  }
  if (i<11) add([[3,-4],[-7,3],[4,-4]], [[-2,-1],[-1,-1],[-1,0],[-2,0]])
  else if (i===11) add([[8,-2],[1,3],[10,-1]], [[3,1],[4,1],[4,2],[3,2]])
  else add([[4,0],[-4,3],[5,1],[-2,3],[5,2]],
    [[1,1],[2,1],[3,2],[2,2]], [[4,1],[5,2],[4,2],[3,1]])
}
stroke.push([273,116],[11,-20])
const input = { operation:'intersection', tolerance, contours:[
  ring(stroke), ring([[-20,-10],[280,140],[281,141],[-19,-9]]),
] }

function mix(rows) {
  return rows.map((_,i) => {
    const {closed,vertices} = rows[(5*i+3)%16], k = 1+i%3
    return { closed, vertices:vertices.slice(k).concat(vertices.slice(0,k)) }
  })
}
async function write(contours,format) {
  if (format === 'JSON') return JSON.stringify({ schema:'kjdraw.planar-world-contours.v1', units, contours })
  const doc = sdk.createDocument({units})
  await doc.transact('Write disjoint contours', tx => {
    for (const row of contours) tx.createEntity('LWPOLYLINE',structuredClone(row))
  })
  return sdk.writeDocument(doc,format === 'DXF' ? {format,version:'2018'} : {format})
}
async function read(data,format) {
  if (format === 'JSON') return JSON.parse(data).contours
  const doc = await sdk.readDocument(data,{format})
  return doc.listEntities().map(({type,payload}) => {
    assert.equal(type,'LWPOLYLINE')
    return { closed:payload.closed, vertices:payload.vertices.map(({point,bulge}) => ({point,bulge})) }
  })
}

function price(proof,num,den) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  const {n,d} = proof.cumulativeDistanceUpper
  assert.equal(BigInt(n)*(den<<29n),BigInt(d)*num)
}

test('the 64-point boundary export is ambiguous and emits no file', async () => {
  const file = await save(input,'KJD',units,{budget:'boundary'})
  assert.deepEqual(file,{status:'refused',reason:'ambiguous-replay'})
})

test('KJD → JSON → DXF keeps the selected motion distinct from another unique replay', async () => {
  const graph = await computeAlgebraicBoolean(input)
  assert.equal(graph.points.length,64)
  const replay = rows => checkRoundingReplay(graph,rows,tolerance,'cumulative')
  const manualProof = replay(manual)
  price(manualProof,548091809n,10210200n)
  const file = await save(input,'KJD',units)
  assert.equal(file.status,'verified_checked',file.reason)
  price(file.geometry,126481879n,2356200n)
  let rows
  for (const format of ['KJD','JSON','DXF']) {
    const check = text => verify(input,text,format,units)
    const data = rows ? await write(mix(rows),format) : file.data
    rows = await read(data,format)
    assert.equal(rows.length,16)
    const proof = await check(data)
    assert.equal(proof.status,'verified_checked',proof.reason)
    assert.equal(proof.budget,'cumulative')
    assert.equal(proof.tolerance,tolerance)
    assert.ok(proof.checksPassed.includes('file-readback'))
    const independent = replay(rows)
    assert.equal(independent.status,'verified_checked',independent.reason)
    for (const key of ['maxDistanceUpper','cumulativeDistanceUpper','symmetricDifferenceUpper']) {
      assert.deepEqual(proof[key],file.geometry[key])
      assert.deepEqual(independent[key],proof[key])
    }

    const changed = structuredClone(rows)
    const left = changed.flatMap(r => r.vertices).find(v => v.point[0] === origin-2*U)
    left.point[0] -= U
    const alternative = await write(mix(manual),format)
    assert.deepEqual(replay(await read(alternative,format)),manualProof)
    for (const wrong of [await write(changed,format),alternative]) {
      assert.deepEqual(await check(wrong),{status:'refused',reason:'readback-mismatch'})
    }
    if (format === 'JSON') {
      const forged = JSON.stringify({...JSON.parse(data),proof:file.geometry})
      await assert.rejects(check(forged),KJValidationError)
    }
  }
})
