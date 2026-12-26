import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, createKJDrawSDK, exportPlanarContourApproximation,
  verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

// The eight-copy 6y - x example from joint-prices, after division by two.
const sdk = createKJDrawSDK(), units = 'millimeter', tolerance = 1e-7
const origin = 6e6, U = 2 ** -30
const copies = Array.from({length:8}, (_,i) => i)
const shift = (row,i) => row.map(([x,y]) => [x+24*i,y+4*i])
const ring = row => ({
  closed:true, vertices:row.map(([x,y]) => ({ point:[origin+x*U,origin+y*U,0], bulge:0 })),
})
const a = copies.flatMap(i => shift([[4,0],[1,1],[5,0],[-2,3],[7,0]],i))
a.push([177,16],[6,-12])
const input = { operation:'intersection', tolerance, contours:[
  ring(a), ring([[-28,-5],[212,35],[215,36],[-25,-4]]),
] }
const best = [[[2,0],[3,0],[3,1],[2,1]], [[4,1],[4,0],[5,0],[5,1]]]
// Both starts of the left ring remain legal with this particular right ring.
// They cost 3057/450 and 3947/450 ulp for the pair, both within the file budget.
const ambiguous = [[[2,1],[3,0],[4,0],[3,1]], [[4,1],[5,0],[6,0],[5,1]]]
const witness = (bad = -1) => copies.flatMap(i =>
  (i === bad ? ambiguous : best).map(row => ring(shift(row,i))))

const rotate = (row,k) => row.slice(k).concat(row.slice(0,k))
function mix(rows,step) {
  // Odd strides permute all 16 rings, separating neighbors and changing starts.
  return rows.map((_,i) => {
    const {closed,vertices} = rows[(i*step+3)%16]
    return { closed, vertices:rotate(vertices,1+i%3) }
  })
}
function cycles(rows) {
  return rows.map(({closed,vertices}) => {
    assert.equal(closed,true)
    assert.equal(vertices.length,4)
    const points = vertices.map(({point:[x,y,z],bulge}) => {
      assert.equal(z,0)
      assert.equal(bulge,0)
      return [(x-origin)/U,(y-origin)/U]
    })
    return points.map((_,i) => JSON.stringify(rotate(points,i))).sort()[0]
  }).sort()
}
const expected = cycles(witness())

// In units of U/450 the exact cuts on 6y-x = 1,-2 give the two rings
// L1 costs 1775 and 1416. The separated pairs have additive minima.
function checkBounds(proof) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  const {n,d} = proof.cumulativeDistanceUpper
  assert.equal(BigInt(n)*(450n<<30n),8n*(1775n+1416n)*BigInt(d))
  assert.deepEqual(proof.maxDistanceUpper,{n:'3',d:'2147483648'})
  assert.deepEqual(proof.symmetricDifferenceUpper,{n:'143',d:'6485183463413514240'})
}

async function write(contours,format) {
  if (format === 'JSON') return JSON.stringify({ schema:'kjdraw.planar-world-contours.v1', units, contours })
  const doc = sdk.createDocument({ units })
  await doc.transact('Write paired rings', tx => {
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

function misplaced(rows) {
  const changed = structuredClone(rows)
  const vertices = changed.flatMap(row => row.vertices)
  const corner = i => vertices.find(({point:[x,y]}) =>
    x === origin+(3+24*i)*U && y === origin+(1+4*i)*U)
  corner(0).point = [...corner(5).point]
  return changed
}

for (const budget of ['cumulative','boundary']) {
  test('eight minimum-cost pairs survive mixed KJD → DXF → JSON ordering (' + budget + ')', async () => {
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length,64)
    const file = await exportPlanarContourApproximation(input,'KJD',units,{budget})
    assert.equal(file.status,'verified_checked',file.reason)
    checkBounds(file.geometry)
    const replay = rows => checkRoundingReplay(graph,rows,tolerance,budget)
    let rows
    for (const [format,step] of [['KJD',0],['DXF',5],['JSON',7]]) {
      const verify = text => verifyPlanarContourApproximationFile(input,text,format,units,{budget})
      const data = step ? await write(mix(rows,step),format) : file.data
      rows = await read(data,format)
      assert.deepEqual(cycles(rows),expected)
      checkBounds(replay(rows))
      const proof = await verify(data)
      checkBounds(proof)
      assert.equal(proof.budget,budget)
      assert.equal(proof.tolerance,tolerance)
      assert.ok(proof.checksPassed.includes('file-readback'))

      for (const [bad,reason] of [[misplaced(rows),'no-oriented-bracket-match'],
        [mix(witness(3),5),'ambiguous-replay']]) {
        const wrong = await write(bad,format)
        assert.equal(replay(await read(wrong,format)).reason,reason)
        assert.deepEqual(await verify(wrong),{status:'refused',reason:'readback-mismatch'})
      }
    }
  })
}
