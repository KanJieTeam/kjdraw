import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, createKJDrawSDK,
  verifyPlanarContourApproximation, verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 6_000_000, ulp = 2 ** -30, tolerance = 1e-7, units = 'millimeter'
const ring = points => ({
  closed: true,
  vertices: points.map(([x,y]) => ({ point: [origin+x*ulp, origin+y*ulp, 0], bulge: 0 })),
})
const shift = (row, dx, dy) => row.map(([x,y]) => [x+dx, y+dy])
const rotate = (row, n) => row.slice(n).concat(row.slice(0,n))
const reorder = rows => rows.toReversed().map(({closed,vertices}, i) =>
  ({ closed, vertices: rotate(vertices, 1+i%3) }))

function sample(ambiguous = false) {
  const a = [], witness = []
  const b = [[-5,5],[45,-45],[48,-43],[-2,7],[10,15],[60,-35],[63,-33],[13,17],[8,22],[-10,10]]
  // In local ulps u=2x-3y, v=x+y. Each pair of teeth intersects both
  // v strips. Construct the target parallelograms without the SDK search.
  const groups = ambiguous ? 3 : 4
  for (let i=0; i<groups; i++) {
    for (let k=1; k<=4; k++) {
      const u = 30*i+k, hi = 30+3*k%5
      const end = (i === 0 && k === 1) || (i === groups-1 && k === 4)
      const lo = hi-35-(end ? 10 : 0)
      for (const v of k%2 ? [lo,hi] : [hi,lo]) a.push([(u+3*v)/5, (2*v-u)/5])
    }
    for (const j of [0,1]) for (const k of [0,1]) {
      witness.push(ring(shift([[0,0],[1,0],[4,2],[3,2]], 6*i+15*j, 10*j-6*i-k)))
    }
  }
  if (ambiguous) {
    // Four isolated squares replace the last two pairs.
    // Each has exact corners (5,5),(9,6),(10,10),(6,9) in ulp/15
    // relative to its base. Both 0 and 90 degree assignments stay convex.
    for (let i=0; i<4; i++) {
      a.push(...shift([[75,-91],[81,-67],[81,-68],[75,-92]], 4*i, i))
      witness.push(ring(shift([[80,-70],[81,-70],[81,-69],[80,-69]], 4*i, i)))
    }
    a.push([87,-115])
    b.splice(2,0,[75,-71],[95,-66],[94,-66],[78,-70])
  }
  return { input: { operation: 'intersection', tolerance, contours: [ring(a),ring(b)] }, witness }
}

function checkBounds(proof) {
  assert.equal(proof.status, 'verified_checked', proof.reason)
  assert.deepEqual(proof.cumulativeDistanceUpper, { n:'7', d:'167772160' })
  assert.deepEqual(proof.maxDistanceUpper, { n:'1', d:'1073741824' })
  assert.deepEqual(proof.symmetricDifferenceUpper, { n:'7', d:'360287970189639680' })
}

// Within one pair the exact cuts in ulp/5 are P and P+(2,-2), where
// P=[(1,-1),(2,-2),(17,8),(16,9)]. Both assignments fit the brackets.
// Swapping makes the offset at t=2/5 parallel to the common long edge
// (15,10) with length 2/25 of that edge, so the two edges overlap.
test('only one of 256 assignments avoids contact between the 16 moving rings', async () => {
  const { input, witness } = sample()
  const graph = await computeAlgebraicBoolean(input)
  assert.equal(graph.points.length, 64)
  assert.equal(graph.loops.length, 16)
  // Costs per pair are 28 or 44 fifths of an ulp. The fourth swap
  // at 57.6 ulps raises the unpruned candidate count from 93 to 163.
  for (const limit of [57*ulp, 58*ulp, tolerance]) {
    checkBounds(checkRoundingReplay(graph, witness, limit, 'cumulative'))
  }
  for (const budget of ['boundary','cumulative']) {
    checkBounds(checkRoundingReplay(graph, reorder(witness), tolerance, budget))
  }
  assert.equal(checkRoundingReplay(graph, witness, 44*ulp, 'cumulative').status, 'refused')
})

test('the 44.8 ulp minimum separates refusal from success across the replay cutoff', async () => {
  const { input, witness } = sample()
  const expected = cycles(witness)
  assert.deepEqual(await computePlanarContourApproximation({ ...input, tolerance:44*ulp }),
    { status:'refused', reason:'tolerance' })
  for (const limit of [45*ulp, 57*ulp, 58*ulp, tolerance]) {
    const proof = await computePlanarContourApproximation({ ...input, tolerance:limit })
    checkBounds(proof)
    assert.equal(proof.tolerance, limit)
    assert.equal(proof.budget, 'cumulative')
    assert.deepEqual(cycles(proof.contours), expected)
  }
})

test('public verification accepts an independent witness in either ring order', async () => {
  const { input, witness } = sample()
  checkBounds(await verifyPlanarContourApproximation(input, witness))
  checkBounds(await verifyPlanarContourApproximation(input, reorder(witness), { budget:'boundary' }))
})

test('discarding colliding pairs must preserve genuine ambiguity among 64 vertices', async () => {
  const { input, witness } = sample(true)
  const graph = await computeAlgebraicBoolean(input)
  assert.equal(graph.points.length, 64)
  assert.equal(graph.loops.length, 16)
  const refused = { status:'refused', reason:'ambiguous-replay' }
  for (const budget of ['cumulative','boundary']) {
    assert.deepEqual(checkRoundingReplay(graph, witness, tolerance, budget), refused)
    assert.deepEqual(checkRoundingReplay(graph, reorder(witness), tolerance, budget), refused)
    assert.deepEqual(await verifyPlanarContourApproximation(input, reorder(witness), { budget }), refused)
  }
})

const sdk = createKJDrawSDK()
async function write(rows, format) {
  if (format === 'JSON') {
    const contours = rows.map(({closed,vertices}) => ({
      closed, vertices:vertices.map(({point,bulge}) => ({point,bulge})),
    }))
    return JSON.stringify({ schema:'kjdraw.planar-world-contours.v1', units, contours })
  }
  const doc = sdk.createDocument({ units })
  await doc.transact('Write independent witness', tx => {
    for (const {closed,vertices} of rows)
      tx.createEntity('LWPOLYLINE', { closed, vertices:structuredClone(vertices) })
  })
  return sdk.writeDocument(doc, format === 'DXF' ? { format, version:'2018' } : { format })
}

// Canonicalize only the cyclic start and ring order, preserving direction.
const cycles = rows => rows.map(({closed,vertices}) => {
  assert.equal(closed, true)
  const points = vertices.map(({point,bulge}) => [point,bulge])
  return points.map((_,i) => JSON.stringify(rotate(points,i))).sort()[0]
}).sort()

test('KJD to DXF to JSON to KJD preserves the unique witness and all three bounds', async () => {
  const { input, witness } = sample()
  const expected = cycles(witness)
  let rows = witness
  for (const format of ['KJD','DXF','JSON','KJD']) {
    const data = await write(reorder(rows), format)
    if (format === 'JSON') rows = JSON.parse(data).contours
    else {
      const doc = await sdk.readDocument(data, { format })
      rows = doc.listEntities().map(({payload}) => payload)
    }
    assert.deepEqual(cycles(rows), expected, format)
    const proof = await verifyPlanarContourApproximationFile(input, data, format, units)
    checkBounds(proof)
    assert.ok(proof.checksPassed.includes('file-readback'))
  }
})
