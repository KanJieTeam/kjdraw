import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, computePlanarContours,
  exportPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

const tolerance = 1e-7
const width = 1 + 2 ** -52
const coefficient = 3n * (2n ** 52n + 1n)
const ring = row => ({ closed: true, vertices: row.map(([x,y]) => ({ point: [x,y,0], bulge: 0 })) })

// The two operands have ordinary edge lengths and area. Only the result
// is thin. Its exact area has 54 significant bits for every exponent.
function panel(n) {
  const top = [.5,3 * 2 ** -n]
  const lower = [[0,0],top,[width,0],[1,-2],[0,-2]]
  const upper = [[-2,0],[2,0],[2,2],[-2,2]]
  const input = { operation: 'intersection', tolerance, contours: [ring(upper),ring(lower)] }
  return { input, expected: [ring([[0,0],[width,0],top])] }
}

function verify(frame, n) {
  assert.equal(frame.status,'verified_checked',frame.reason)
  assert.equal(frame.tolerance,tolerance)
  assert.equal(frame.cumulativeDistanceUpper,0)
  assert.equal(frame.symmetricDifferenceUpper,0)
  const { input, expected } = panel(n)
  const translate = r => ({ ...r, vertices: r.vertices.map(v => ({
    ...v, point: v.point.map((x,i) => x-frame.origin[i]),
  })) })
  const proof = certifyPlanarBoolean({ ...input, contours: input.contours.map(translate) },frame.localContours)
  assert.equal(proof.status,'verified_exact',proof.reason)
  assert.deepEqual(proof.area,{ coefficient: String(coefficient), exponent: -n-53 })
  assert.equal(frame.localContours.length,1)
  const [triangle] = frame.localContours
  assert.equal('area' in triangle,false)
  assert.equal(triangle.hole,false)
  const [a,b,c] = translate(expected[0]).vertices
  const j = triangle.vertices.findIndex(v => v.point[0] === a.point[0] && v.point[1] === a.point[1])
  assert.ok(j >= 0)
  assert.deepEqual(triangle.vertices.slice(j).concat(triangle.vertices.slice(0,j)),[a,b,c])
}

test('a 54-bit area is preserved by its exact boundary at the original tolerance', async () => {
  assert.notEqual(BigInt(Number(coefficient)),coefficient)
  for (const n of [48,49,50,51,75,90,103]) {
    const { input, expected } = panel(n)
    const frame = await computePlanarContourFrame(input)
    verify(frame,n)
    const [,retry] = linearFrameTrials(input.contours,expected,tolerance,false)
    const scale = retry.contours[0].vertices[1].point[0] / 2
    assert.ok(Number.isInteger(Math.log2(scale)))
    assert.equal(retry.tolerance,tolerance)
    // Use integer arithmetic at a common exponent to check minimality.
    const threshold = BigInt(tolerance * 2 ** 76) ** 2n << BigInt(n+53)
    const area = coefficient * BigInt(scale) ** 2n << 152n
    assert.ok(area > threshold && area / 4n <= threshold)
    const raw = await computePlanarContours({ ...input, contours: retry.contours })
    assert.equal(certifyPlanarBoolean(input,retry.undo(raw.contours)).status,'verified_exact')
  }
})

test('a monotone coordinate change keeps very thin outputs within the SDK coordinate limit', async () => {
  for (const n of [103,104,512,1022,1074]) {
    const { input, expected } = panel(n)
    const trials = [...linearFrameTrials(input.contours,expected,tolerance,false)]
    for (const trial of trials) for (const ring of trial.contours) for (const vertex of ring.vertices)
      assert.ok(vertex.point.every(x => Math.abs(x) <= 1e9))
    assert.equal(trials.some(t => t.tolerance !== undefined),n === 103)
    verify(await computePlanarContourFrame(input),n)
  }
})

test('an oblique crossing or an unexpected intermediate height blocks the coordinate change', async () => {
  const { input, expected } = panel(1074)
  const changes = rows => [...linearFrameTrials(rows,expected,tolerance,false)]
    .filter(t => t.undo && t.contours[1].vertices[1].point[1] === 1)
  const [trial] = changes(input.contours)
  const raw = await computePlanarContours({ ...input, contours:trial.contours })
  assert.equal(certifyPlanarBoolean(input,trial.undo(raw.contours)).status,'verified_exact')
  // Multiplying by the old height would hide this one-ulp error.
  const wrong = structuredClone(raw.contours)
  const apex = wrong[0].vertices.find(v => v.point[1] === 1)
  apex.point[1] += Number.EPSILON
  const height = 3*Number.MIN_VALUE
  assert.equal(apex.point[1]*height,height)
  assert.equal(trial.undo(wrong),undefined)
  for (const point of [[.25,.5],[-1,2]]) {
    const tampered = structuredClone(raw.contours)
    tampered[0].vertices.splice(1,0,{ point:[...point,0], bulge:0 })
    assert.equal(trial.undo(tampered),undefined)
  }
  const skew = structuredClone(input.contours)
  skew[0].vertices[3].point[0] = -1.75
  assert.equal(changes(skew).length,0)
  const short = structuredClone(input)
  short.contours[1].vertices[1].point[0] = 2**-26
  assert.deepEqual(await computePlanarContourFrame(short),{status:'refused',reason:'source-edge'})
})

test('small output cycles survive all frame file formats without reporting a rounded area', async () => {
  for (const n of [90,1074]) {
    const { input } = panel(n)
    for (const format of ['JSON','KJD','DXF']) {
      const result = await exportPlanarContourFrame(input,format,'millimeter')
      assert.equal(result.status,'verified_checked',result.reason)
      verify(await verifyPlanarContourFrameFile(input,result.data,format,'millimeter'),n)
    }
  }
})
