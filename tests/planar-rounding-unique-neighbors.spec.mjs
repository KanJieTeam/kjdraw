import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, createKJDrawSDK,
  exportPlanarContourApproximation, verifyPlanarContourApproximation,
  verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const units = 'meter', sdk = createKJDrawSDK()
const json = contours => JSON.stringify({ schema: 'kjdraw.planar-world-contours.v1', units, contours })
const ring = row => ({
  closed: true,
  vertices: row.map(([x, y]) => ({ point: [origin + x * ulp, origin + y * ulp, 0], bulge: 0 })),
})

function sample(n, wrap = false) {
  const x = 12 + 4 * n
  const a = [[2,-1],[-3,2],[6,-3],[12,-8]]
  for (let i = 0; i <= n; i++) a.push([12 + 4*i, 14 + 2*i + (i % 2 ? -2 : 3)])
  if (n === 37) a.push([x,72])
  a.push([x,-15],[0,-15])
  const b = [[-2,-2],[4,3],[10,-4],[x+2,x/2-8],[x+2,x/2+9],[10,13],[5,4],[-1,-1]]
  if (wrap) {
    a.splice(-1,1,[-24,-15],[-24,-9],[0,-9])
    b.splice(3,0,[12,-3],[12,-12],[-21,-12],[-21,-14],[16,-14],[16,-1])
  }
  const input = { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }

  // Construct the large cycle independently. The strip has y = x/2 - 9
  // and y = x/2 + 8. Each cut on its upper edge is 2/5 or 3/5 along a tooth.
  const saw = [[12,14],[12,-3],[x,x/2-9]]
  if (wrap) saw.splice(2,0,[12,-8],[12,-12],[-21,-12],[-21,-14],[16,-14],[16,-1])
  if (n === 37) saw.push([x,72])
  saw.push([x,x/2 + (n % 2 ? 6 : 8)])
  for (let i = n - 1; i >= 0; i--) {
    saw.push([14 + 4*i, 15 + 2*i])
    if (i % 2) saw.push([12 + 4*i, 12 + 2*i])
  }
  const large = ring(saw)
  return {
    input,
    old: [ring([[0,0],[1,0],[1,1],[0,1]]), large],
    witness: [ring([[0,0],[1,-1],[1,0],[0,1]]), large],
  }
}

const bounds = ['maxDistanceUpper', 'cumulativeDistanceUpper', 'symmetricDifferenceUpper']

// The file may reorder rings or change their first vertex, preserving direction.
function cycles(contours) {
  return contours.map(({ closed, vertices }) => {
    assert.equal(closed, true)
    const points = vertices.map(({ point, bulge }) => [point, bulge])
    return points.map((_, i) => JSON.stringify(points.slice(i).concat(points.slice(0, i)))).sort()[0]
  }).sort()
}

// The triangle (-21,-12),(16,-14),(12,14) of the larger hull contains
// every corner of the small ring. The large ring's actual edges stay at
// x >= 12 or y <= -12, including throughout the rounding motion.
for (const [n,size] of [[6,19],[33,59]]) {
  test(`a concave ${size}-vertex neighbor cannot hide the unique small ring`, async () => {
    const {input,witness,old} = sample(n,true)
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length,size+4)
    const expected = cycles(witness)
    for (const budget of ['cumulative','boundary']) {
      assert.equal(checkRoundingReplay(graph,old,tolerance,budget).reason,'ambiguous-replay')
      const proof = checkRoundingReplay(graph,witness,tolerance,budget)
      assert.equal(proof.status,'verified_checked',proof.reason)
      const result = await computePlanarContourApproximation(input,{budget})
      assert.equal(result.status,'verified_checked',result.reason)
      assert.deepEqual(cycles(result.contours),expected)
      for (const key of bounds) assert.deepEqual(result[key],proof[key])
    }
    const file = await exportPlanarContourApproximation(input,'DXF',units)
    assert.equal(file.status,'verified_checked',file.reason)
    const proof = await verifyPlanarContourApproximationFile(input,file.data,'DXF',units)
    assert.equal(proof.status,'verified_checked',proof.reason)
    assert.deepEqual(cycles(proof.contours),expected)
  })
}

test('a large cycle retains its corrected turns while the ambiguous square changes', async () => {
  const a = [[0,-22],[20,-19],[35,-12],[42,-3],[39,8],[28,16],[10,21],
    [-10,21],[-28,16],[-39,8],[-42,-3],[-35,-12],[-20,-19]]
  const b = a.map(([x,y]) => [-x,-y])
  a.splice(1,0,[0,-32],[199,-32],[199,-2],[201,1],[198,-1],[198,-31],[3,-31],[3,-22])
  b.splice(1,0,[0,31],[198,31],[198,3],[201,-1],[200,3],[200,32],[-3,32],[-3,22])
  const input = {operation:'intersection',tolerance,contours:[ring(a),ring(b)]}
  const result = await computePlanarContourApproximation(input)
  assert.equal(result.status,'verified_checked',result.reason)
  assert.deepEqual(result.contours.map(r => r.vertices.length).sort((x,y) => x-y),[4,26])
  const large = result.contours.find(r => r.vertices.length === 26)
  const xy = large.vertices.map(({point}) => point.slice(0,2).map(x => (x-origin)/ulp))
  // The exact first three cuts are (26/3,-21), (382/31,-631/31)
  // and (410/17,-871/51). Rounding every coordinate to nearest takes
  // their positive turn to -3. The opposite three cuts have the same issue.
  const turn = ([x,y],[u,v],[s,t]) => (u-x)*(t-y)-(v-y)*(s-x)
  assert.equal(turn([9,-21],[12,-20],[24,-17]),-3)
  for (const sign of [1,-1]) {
    const i = xy.findIndex(([x,y]) => x === sign*9 && y === -sign*21)
    assert.notEqual(i,-1)
    assert.ok(turn(xy[i],xy[(i+1)%26],xy[(i+2)%26]) > 0)
  }
  const graph = await computeAlgebraicBoolean(input)
  const replay = checkRoundingReplay(graph,result.contours.toReversed(),tolerance,'cumulative')
  assert.equal(replay.status,'verified_checked',replay.reason)
  for (const key of bounds) assert.deepEqual(replay[key],result[key])
})

for (const [n, size] of [[6, 13], [37, 60]]) for (const budget of ['cumulative', 'boundary']) {
  const label = `4+${size} vertices, ${budget}`
  const { input, old, witness } = sample(n)
  const options = { budget }

  test(`independent replay distinguishes the old square from a unique neighbor (${label})`, async () => {
    const graph = await computeAlgebraicBoolean(input)
    assert.deepEqual(graph.loops.map(loop => loop.length).sort((a,b) => a-b), [4, size])
    assert.deepEqual(checkRoundingReplay(graph, old, tolerance, budget),
      { status: 'refused', reason: 'ambiguous-replay' })
    const proof = checkRoundingReplay(graph, witness, tolerance, budget)
    assert.equal(proof.status, 'verified_checked', proof.reason)
    // The small ring costs 11998/3225 ulp and each tooth cut costs 3/5 ulp.
    const { n: num, d } = proof.cumulativeDistanceUpper
    assert.equal(BigInt(num) * (3225n << 29n), BigInt(d) * (11998n + 1935n * BigInt(n)))
    for (const result of [
      await verifyPlanarContourApproximation(input, old, options),
      await verifyPlanarContourApproximationFile(input, json(old), 'JSON', units, options),
    ]) {
      assert.equal(result.status, 'refused')
      assert.match(result.reason, /^(ambiguous-replay|readback-mismatch)$/)
    }
  })

  test(`unique world geometry survives KJD to DXF to JSON (${label})`, async () => {
    const graph = await computeAlgebraicBoolean(input)
    const selected = await computePlanarContourApproximation(input, options)
    assert.equal(selected.status, 'verified_checked', selected.reason)
    const expected = cycles(selected.contours)
    function check(proof, contours) {
      assert.equal(proof.status, 'verified_checked', proof.reason)
      assert.equal(proof.budget, budget)
      assert.equal(proof.tolerance, tolerance)
      assert.deepEqual(cycles(contours), expected)
      const replay = checkRoundingReplay(graph, contours, tolerance, budget)
      assert.equal(replay.status, 'verified_checked', replay.reason)
      for (const key of bounds) {
        assert.deepEqual(proof[key], selected[key])
        assert.deepEqual(replay[key], selected[key])
      }
    }
    check(selected, selected.contours)
    const file = await exportPlanarContourApproximation(input, 'KJD', units, options)
    assert.equal(file.status, 'verified_checked', file.reason)
    let data = file.data
    for (const format of ['KJD', 'DXF', 'JSON']) {
      const proof = format === 'KJD' ? file.geometry
        : await verifyPlanarContourApproximationFile(input, data, format, units, options)
      assert.equal(proof.status, 'verified_checked', proof.reason)
      assert.ok(proof.checksPassed.includes('file-readback'), format)
      if (format === 'JSON') {
        check(proof, JSON.parse(data).contours)
        continue
      }
      const doc = await sdk.readDocument(data, { format })
      const rows = doc.listEntities().map(e => e.payload)
      check(proof, rows)
      if (format === 'KJD') data = await sdk.writeDocument(doc, { format: 'DXF', version: '2018' })
      else data = json(rows.toReversed().map(({ closed, vertices }) => ({
        closed, vertices: vertices.map(({ point, bulge }) => ({ point, bulge })),
      })))
    }
  })
}
