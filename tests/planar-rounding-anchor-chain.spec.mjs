import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createKJDrawSDK, exportPlanarContourApproximation, verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'

const sdk = createKJDrawSDK(), units = 'millimeter'
const origin = 99e6, ulp = 2 ** -26, tolerance = 1e-7
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin+x*ulp, origin+y*ulp, 0], bulge: 0 })),
})
const input = { operation: 'intersection', tolerance, contours: [
  ring([[6,-4],[-1,1],[-5,4],[2,-1],[12,-8],[12,102],[16,14],
    [20,21],[24,18],[28,25],[32,22],[36,114],[36,-15],[0,-15]]),
  ring([[-2,-2],[4,3],[10,-4],[38,10],[38,27],[10,13],[5,4],[-1,-1]]),
] }
const square = [[0,0],[1,0],[1,1],[0,1]]
const saw = [[12,14],[12,-3],[36,9],[36,26],[32,24],[32,22],[30,23],
  [26,21],[24,18],[22,19],[18,17],[16,14],[16,16]]
const direct = [ring(square), ring(saw)]
const rotate = (row,i) => row.slice(i).concat(row.slice(0,i))
const reorder = rows => rows.toReversed().map(({closed,vertices},i) =>
  ({ closed, vertices: rotate(vertices,i+1) }))

async function write(contours, format) {
  if (format === 'JSON') return JSON.stringify({ schema:'kjdraw.planar-world-contours.v1', units, contours })
  const doc = sdk.createDocument({ units })
  await doc.transact('Reorder world contours', tx => {
    for (const row of contours) tx.createEntity('LWPOLYLINE', structuredClone(row))
  })
  return sdk.writeDocument(doc, format === 'DXF' ? { format, version:'2018' } : { format })
}

async function read(data, format) {
  if (format === 'JSON') return JSON.parse(data).contours
  const doc = await sdk.readDocument(data, { format })
  return doc.listEntities().map(({type,payload}) => {
    assert.equal(type,'LWPOLYLINE')
    return { closed:payload.closed, vertices:payload.vertices.map(({point,bulge}) => ({point,bulge})) }
  })
}

// Keep direction and all coordinates. The two sizes and starts are unique.
function cycles(rows) {
  assert.deepEqual(rows.map(r => r.vertices.length).sort((a,b) => a-b),[4,13])
  return [square,saw].map(shape => {
    const {closed,vertices} = rows.find(r => r.vertices.length === shape.length)
    assert.equal(closed,true)
    const row = vertices.map(({point:[x,y,z],bulge}) => {
      assert.equal(z,0)
      assert.equal(bulge,0)
      return [(x-origin)/ulp,(y-origin)/ulp]
    })
    const start = row.findIndex(([x,y]) => x === shape[0][0] && y === shape[0][1])
    assert.notEqual(start,-1)
    return rotate(row,start)
  })
}

// Exact cuts in ulp/585. The square costs 2124 or 2142 ticks by rotation.
// Intersecting the six sloping teeth with 2y=x+16 gives these offsets
// from the direct saw. Moving either of the two chosen x's costs 117 ticks.
const scale = 585n << 26n
const offsets = {4:[52,26],6:[234,117],7:[-234,-117],9:[234,117],10:[-234,-117],12:[-52,-26]}
const cuts = [[[171,45],[234,0],[288,45],[225,90]],
  saw.map((p,i) => p.map((x,j) => 585*x + (offsets[i]?.[j] ?? 0)))]
const twiceArea = ([x,y],[u,v],[a,b]) => Math.abs((u-x)*(b-y)-(v-y)*(a-x))
function check(proof, expected, price, limit) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  assert.equal(proof.tolerance,limit)
  assert.equal(proof.budget,'cumulative')
  assert.ok(proof.checksPassed.includes('file-readback'))
  assert.deepEqual(cycles(proof.contours),expected)
  assert.deepEqual(expected[0],square)
  let changes = 0
  for (const [i,[x,y]] of saw.entries()) {
    const [u,v] = expected[1][i]
    assert.equal(v,y)
    if (u === x) continue
    assert.equal(Math.abs(offsets[i]?.[0]),234)
    assert.equal(u-x,Math.sign(offsets[i][0]))
    changes++
  }
  assert.equal(3684+117*changes,price)
  const ticks = BigInt(limit*2**76)*scale
  assert.ok((BigInt(price)<<76n) <= ticks && ticks < (BigInt(price+18)<<76n))
  let total = 0, largest = 0, area = 0
  for (const [r,p] of cuts.entries()) {
    const q = expected[r].map(([x,y]) => [585*x,585*y])
    for (const [i,a] of p.entries()) {
      const cost = Math.abs(a[0]-q[i][0]) + Math.abs(a[1]-q[i][1])
      total += cost
      largest = Math.max(largest,cost)
      // Average the two triangulations of the swept edge strip.
      const j = (i+1)%p.length, b = p[j], c = q[j], d = q[i]
      area += twiceArea(a,b,c)+twiceArea(a,c,d)+twiceArea(a,b,d)+twiceArea(b,c,d)
    }
  }
  assert.equal(total,price)
  for (const [key,n,d] of [['cumulativeDistanceUpper',total,scale],['maxDistanceUpper',largest,scale],
    ['symmetricDifferenceUpper',area,4n*scale*scale]]) {
    assert.ok(BigInt(proof[key].d) > 0n)
    assert.equal(BigInt(proof[key].n)*d,BigInt(n)*BigInt(proof[key].d),key)
  }
}

const verify = (data,format,limit = tolerance) =>
  verifyPlanarContourApproximationFile({...input,tolerance:limit},data,format,units)

test('two changed teeth survive reordered KJD → DXF → JSON → KJD at the original tolerance', async () => {
  const file = await exportPlanarContourApproximation(input,'KJD',units)
  assert.equal(file.status,'verified_checked',file.reason)
  let rows = await read(file.data,'KJD')
  const expected = cycles(rows)
  check(file.geometry,expected,3918,tolerance)
  for (const t of [tolerance-2**-76,tolerance+2**-76])
    check(await verify(file.data,'KJD',t),expected,3918,t)
  for (const format of ['DXF','JSON','KJD']) {
    const data = await write(reorder(rows),format)
    rows = await read(data,format)
    assert.deepEqual(cycles(rows),expected)
    check(await verify(data,format),expected,3918,tolerance)

    const altered = structuredClone(rows)
    const corner = altered.find(r => r.vertices.length === 4).vertices
      .find(({point:[x,y]}) => x === origin && y === origin)
    corner.point[0] -= ulp
    for (const wrong of [reorder(direct),altered]) {
      const result = await verify(await write(wrong,format),format)
      assert.deepEqual(result,{ status:'refused', reason:'readback-mismatch' })
    }
  }
})

// In this binade the adjacent doubles bracketing each exact price are 2^-76 apart.
function adjacent(price) {
  const n = BigInt(price) << 76n, tick = n/scale
  assert.ok(tick >= 2n**52n && tick < 2n**53n && n%scale !== 0n)
  return [Number(tick)*2**-76,Number(tick+1n)*2**-76]
}

test('direct, one- and two-tooth files open at the cheaper price and close at the next rotation', async () => {
  for (const price of [3684,3801,3918]) {
    const [below,first] = adjacent(price), [last,ambiguous] = adjacent(price+18)
    const file = await exportPlanarContourApproximation({...input,tolerance:first},'JSON',units)
    assert.equal(file.status,'verified_checked',file.reason)
    const expected = cycles(await read(file.data,'JSON'))
    check(file.geometry,expected,price,first)
    check(await verify(file.data,'JSON',last),expected,price,last)
    for (const t of [below,ambiguous]) assert.equal((await verify(file.data,'JSON',t)).status,'refused')
  }
})
