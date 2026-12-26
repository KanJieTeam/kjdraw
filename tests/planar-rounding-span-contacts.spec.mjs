import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrame, verifyPlanarContourFrameFile, createKJDrawSDK,
} from '../packages/kjdraw-sdk/src/index.js'

const tiny = Number.MIN_VALUE, tolerance = 1e-7
const ring = points => ({
  closed: true, vertices: points.map(([x,y]) => ({ point: [x,y,0], bulge: 0 })),
})

function sample(M, n, y, shared = false) {
  const a = [[0,0],[tolerance,y],[2,-M],[M,-M],[4,0],[4,2],[2,2],[0,2]]
  const b = [[tiny,2],[1,2-2**-n],[2,2],[3,2-2**-n],[4-2**-51,2],[2,.5]]
  if (shared) b.splice(5,0,a[4])
  const input = { operation: 'difference', tolerance, contours: [ring(a),ring(b)] }
  // Each directed cycle starts at a point unique to that cycle.
  const expected = [
    shared ? [...a.slice(0,5),b[6],b[0],a[7]] : [...a.slice(0,6),b[4],b[5],b[0],a[7]],
    [b[1],b[2],b[0]], [b[3],b[4],b[2]],
  ]
  // Sharing c = [4,0] separates the thin right triangle from the main ring.
  if (shared) expected.push([a[5],b[4],a[4]])
  return { input, expected }
}

const bytes = Buffer.alloc(8)
function ticks(x) {
  assert.ok(Number.isFinite(x))
  bytes.writeDoubleBE(Math.abs(x))
  const bits = bytes.readBigUInt64BE(), exp = bits >> 52n, frac = bits & ((1n << 52n)-1n)
  const value = exp ? ((1n << 52n)+frac) << (exp-1n) : frac
  return x < 0 ? -value : value
}

function checkCycles({ origin, localContours }, expected) {
  assert.equal(origin[2],0)
  assert.equal(localContours.length,expected.length)
  const loops = localContours.map(loop => {
    assert.equal(loop.closed,true)
    if ('hole' in loop) assert.equal(loop.hole,false)
    return loop.vertices.map(({ point:[x,y,z], bulge }) => {
      assert.equal(z,0)
      assert.equal(bulge,0)
      return [ticks(x)+ticks(origin[0]),ticks(y)+ticks(origin[1])]
    })
  })
  for (const points of expected) {
    const want = points.map(p => p.map(ticks))
    const first = ([x,y]) => x === want[0][0] && y === want[0][1]
    const index = loops.findIndex(loop => loop.some(first))
    assert.notEqual(index,-1)
    const [loop] = loops.splice(index,1)
    const start = loop.findIndex(first)
    assert.deepEqual(loop.slice(start).concat(loop.slice(0,start)),want)
  }
}

for (const M of [1e9,2**27]) for (const n of [48,51,52]) for (const y of [tiny,2**-52]) {
  for (const [shared,count] of [[false,'three'],[true,'four']]) {
    test(`${count} directed contact rings survive all frame formats at M=${M}, n=${n}, P.y=${y}`, async () => {
      const { input, expected } = sample(M,n,y,shared)
      const proof = certifyPlanarBoolean(input,expected.map(ring))
      assert.equal(proof.status,'verified_exact',proof.reason)
      assert.equal(proof.symmetricDifferenceAreaBound,0)
      for (const format of ['JSON','KJD','DXF']) {
        const file = await exportPlanarContourFrame(input,format,'meter')
        assert.equal(file.status,'verified_checked',`${format} ${file.reason}`)
        assert.equal(file.frame.tolerance,tolerance)
        assert.equal(file.frame.cumulativeDistanceUpper,0)
        assert.equal(file.frame.symmetricDifferenceUpper,0)
        checkCycles(file.frame,expected)
        checkCycles(await readPlanarContourFrame(file.data,format,'meter'),expected)
      }
    })
  }
}

test('replay rejects a missing right triangle even when the shared corner remains', async () => {
  const { input, expected } = sample(1e9,52,tiny,true)
  const frame = await computePlanarContourFrame(input)
  assert.equal(frame.status,'verified_checked',frame.reason)
  checkCycles(frame,expected)
  const { origin } = frame
  const localContours = frame.localContours.filter(loop => !loop.vertices.some(({ point:[x,y] }) =>
    ticks(x)+ticks(origin[0]) === ticks(4) && ticks(y)+ticks(origin[1]) === ticks(2)))
  checkCycles({ origin,localContours },expected.slice(0,3))
  assert.equal(certifyPlanarBoolean(input,expected.slice(0,3).map(ring)).status,'unverified')
  assert.deepEqual(await verifyPlanarContourFrame(input,{ origin,localContours }),
    { status:'refused', reason:'frame-mismatch' })
})

test('four touching cycles cannot be reconnected as an outer ring and a hole in any format', async () => {
  const { input,expected } = sample(1e9,51,tiny,true)
  const [a,b] = input.contours.map(r => r.vertices.map(v => v.point.slice(0,2)))
  const regrouped = [[...a.slice(0,6),b[4],b[2],b[0],a[7]],b]
  const edges = rows => rows.flatMap(points =>
    points.map((p,i) => JSON.stringify([p,points[(i+1)%points.length]]))).sort()
  assert.equal(edges(expected).length,17)
  assert.deepEqual(edges(regrouped),edges(expected))
  assert.equal(certifyPlanarBoolean(input,regrouped.map(ring)).status,'verified_exact')
  const frame = await computePlanarContourFrame(input)
  checkCycles(frame,expected)
  const units = 'meter', origin = frame.origin
  const localContours = regrouped.map(row => ring(row.map(([x,y]) => {
    const u = x-origin[0], v = y-origin[1]
    assert.equal(ticks(u)+ticks(origin[0]),ticks(x))
    assert.equal(ticks(v)+ticks(origin[1]),ticks(y))
    return [u,v]
  })))
  const sdk = createKJDrawSDK(), doc = sdk.createDocument({units})
  await doc.transact('Reconnect the four contact points',tx => {
    const block = tx.upsertTableRecord('blockRecords',{
      name:'REGROUPED',payload:{basePoint:[0,0,0],entityIds:[]},
    })
    for (const contour of localContours) tx.createEntity('LWPOLYLINE',contour,{ownerId:block.id})
    tx.createEntity('INSERT',{blockRecordId:block.id,position:origin,rotation:0,scale:[1,1,1]})
  })
  for (const format of ['JSON','KJD','DXF']) {
    const data = format === 'JSON'
      ? JSON.stringify({schema:'kjdraw.planar-local-contours.v1',units,origin,localContours})
      : await sdk.writeDocument(doc,format === 'DXF' ? {format,version:'2018'} : {format})
    const read = await readPlanarContourFrame(data,format,units)
    assert.equal(read.localContours.length,2)
    assert.deepEqual(await verifyPlanarContourFrameFile(input,data,format,units),
      {status:'refused',reason:'frame-mismatch'},format)
  }
})

test('replay rejects a one-tick displacement of P.y alone', async () => {
  const { input, expected } = sample(1e9,52,tiny)
  const frame = await computePlanarContourFrame(input)
  assert.equal(frame.status,'verified_checked',frame.reason)
  checkCycles(frame,expected)
  const { origin, localContours } = structuredClone(frame)
  const p = localContours.flatMap(r => r.vertices).find(v => ticks(v.point[0])+ticks(origin[0]) === ticks(tolerance))
  p.point[1] += tiny
  assert.equal(ticks(p.point[1])+ticks(origin[1]),2n)
  assert.deepEqual(await verifyPlanarContourFrame(input,{ origin,localContours }),
    { status:'refused', reason:'frame-mismatch' })
})
