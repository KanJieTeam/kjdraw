import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computePlanarContourApproximation, createKJDrawSDK, exportPlanarContourApproximation,
  verifyPlanarContourApproximation, verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'

const origin = 50_000_000, ulp = 2**-27, units = 'millimeter'
const ring = points => ({
  closed: true, vertices: points.map(([x,y]) => ({
    point: [origin + x*ulp, origin + y*ulp, 0], bulge: 0,
  })),
})
const input = {
  operation: 'intersection', tolerance: 1e-7,
  contours: [
    ring([[-15,-38],[25,62],[18,44],[-6,-16],[13,-26],[37,34],[46,56],[6,-44]]),
    ring([[-46,19],[54,-21],[32,-12],[-28,12],[-18,31],[42,7],[60,0],[-40,40]]),
  ],
}
const relaxed = { ...input, tolerance: 55 * 2**-29 }

// In local ulps the strips meet at u=5x-2y in [1,2]+116i and
// v=2x+5y in [3,4]+116j. Invert this system in units of ulp/29.
const scale = 29n << 27n
const corners = [[0,0],[1,0],[1,1],[0,1]]
const cells = [[0,0],[1,0],[0,1],[1,1]]
const expected = cells.map(([i,j]) => ring(corners.map(([x,y]) => [20*i+8*j+x, -8*i+20*j+y])))
const abs = x => x < 0n ? -x : x
const rotate = (row,k) => row.slice(k).concat(row.slice(0,k))
const reorder = rows => rows.toReversed().map((r,i) => ({ ...r, vertices: rotate(r.vertices,i+1) }))

// Each motion stays inside its own disjoint unit square. Strictly positive
// turns throughout linear interpolation keep each quadrilateral convex.
function convexMotion(p,q) {
  const sub = ([x,y],[a,b]) => [x-a,y-b]
  const det = ([x,y],[a,b]) => x*b-y*a
  const edge = (r,i) => sub(r[(i+1)%4],r[i%4])
  return p.every((_,i) => {
    const a = edge(p,i), b = edge(p,i+1), c = edge(q,i), d = edge(q,i+1)
    const start = det(a,b), end = det(c,d), mixed = det(a,d)+det(c,b)
    return start > 0n && end > 0n && (mixed >= 0n || mixed*mixed < 4n*start*end)
  })
}

test('only one of 256 cyclic assignments meets the original cumulative budget', () => {
  let assignments = [{ cost: 0n, valid: true }]
  for (const [index,[i,j]] of cells.entries()) {
    const p = corners.map(([x,y]) => {
      const u = BigInt(1+116*i+x), v = BigInt(3+116*j+y)
      return [5n*u+2n*v, 5n*v-2n*u]
    })
    const target = expected[index].vertices.map(({point}) =>
      point.slice(0,2).map(x => BigInt((x-origin)/ulp)*29n))
    const choices = corners.map((_,k) => {
      const q = rotate(target,k)
      const distances = p.map(([x,y],v) => {
        const dx = abs(x-q[v][0]), dy = abs(y-q[v][1])
        assert.ok(dx < 29n && dy < 29n)
        return dx+dy
      })
      return { cost: distances.reduce((a,b) => a+b), valid: convexMotion(p,q) }
    })
    assignments = assignments.flatMap(a => choices.map(b =>
      ({ cost: a.cost+b.cost, valid: a.valid && b.valid })))
  }
  assert.equal(assignments.length,256)
  const costs = assignments.map(a => a.cost).sort((a,b) => Number(a-b))
  assert.deepEqual(costs.slice(0,5),[384n,396n,396n,396n,396n])
  // Both binary64 tolerances are exact multiples of 2^-76.
  const fits = t => assignments.filter(a => (a.cost << 76n) <= BigInt(t * 2**76)*scale)
  assert.deepEqual(fits(input.tolerance),[{ cost: 384n, valid: true }])
  assert.equal(fits(relaxed.tolerance).filter(a => a.valid).length,5)
})

// Ignore ring order and start indices only. Reversing any ring changes its key.
const cycles = rows => rows.map(({closed,vertices}) => {
  assert.equal(closed,true)
  assert.equal(vertices.length,4)
  const points = vertices.map(({point,bulge}) => [point,bulge])
  return points.map((_,i) => JSON.stringify(rotate(points,i))).sort()[0]
}).sort()
const expectedCycles = cycles(expected)

function check(proof) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  assert.equal(proof.budget,'cumulative')
  assert.equal(proof.tolerance,input.tolerance)
  assert.deepEqual(cycles(proof.contours),expectedCycles)
  assert.ok(proof.contours.every(r => r.hole === false))
  for (const [bound,cost] of [[proof.cumulativeDistanceUpper,384n],[proof.maxDistanceUpper,24n]]) {
    assert.ok(BigInt(bound.d) > 0n)
    assert.equal(BigInt(bound.n)*scale,cost*BigInt(bound.d))
  }
}

test('permuted rings and rotated starts retain the unique assignment', async () => {
  check(await computePlanarContourApproximation(input))
  check(await verifyPlanarContourApproximation(input,reorder(expected)))
})

const refused = { status: 'refused', reason: 'ambiguous-replay' }
test('a larger budget must still reject multiple admissible assignments', async () => {
  assert.deepEqual(await computePlanarContourApproximation(relaxed),refused)
  assert.deepEqual(await verifyPlanarContourApproximation(relaxed,reorder(expected)),refused)
})

for (const format of ['JSON','KJD','DXF']) {
  test(`${format} preserves the four rings across three reordered writebacks`, async () => {
    const file = await exportPlanarContourApproximation(input,format,units)
    assert.equal(file.status,'verified_checked',file.reason)
    check(file.geometry)
    const sdk = createKJDrawSDK()
    let data = file.data
    for (let pass = 0; pass < 3; pass++) {
      if (format === 'JSON') {
        const parsed = JSON.parse(data)
        assert.deepEqual(cycles(parsed.contours),expectedCycles)
        data = JSON.stringify({ ...parsed, contours: reorder(parsed.contours) })
      } else {
        const doc = await sdk.readDocument(data,{format})
        const rows = doc.listEntities().map(e => e.payload)
        assert.deepEqual(cycles(rows),expectedCycles)
        const next = sdk.createDocument({units})
        await next.transact('Reorder world rings', tx => {
          for (const {closed,vertices} of reorder(rows))
            tx.createEntity('LWPOLYLINE',{closed,vertices:structuredClone(vertices)})
        })
        data = await sdk.writeDocument(next,format === 'DXF' ? {format,version:'2018'} : {format})
      }
      const proof = await verifyPlanarContourApproximationFile(input,data,format,units)
      check(proof)
      assert.ok(proof.checksPassed.includes('file-readback'))
    }
    assert.deepEqual(await verifyPlanarContourApproximationFile(relaxed,data,format,units),refused)
  })
}
