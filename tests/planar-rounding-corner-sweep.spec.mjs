import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, computePlanarContours,
} from '../packages/kjdraw-sdk/src/index.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

const ring = points => ({
  closed:true,vertices:points.map(([x,y]) => ({point:[x,y,0],bulge:0})),
})
const t = Number.MIN_VALUE
const p = [t,2], q = [4-2**-51,2], middle = [2,2]
const cut = [p,[1,1.5],middle,[3,1.5],q,[2,.5]]

function sample(d,h) {
  const a = [[0,0],[6,0],[6,h],[d,h],[d,.25],[4,.25],[4,2],[0,2]]
  const expected = [
    [...a.slice(0,-1),q,cut[5],p,a.at(-1)],
    [p,cut[1],middle],[middle,cut[3],q],
  ].map(ring)
  const input = {operation:'difference',tolerance:1e-7,contours:[ring(a),ring(cut)]}
  assert.equal(certifyPlanarBoolean(input,expected).status,'verified_exact')
  return {input,expected}
}

// The altered edge runs from (4,1/4) to (x,2). At d=4.5 and x=5
// its height is 9/8. At equality a new contact would be introduced.
for (const [label,d,h] of [
  ['just clear',4.5,1.125-2**-52],
  ['tangent',4.5,1.125],
  ['one step inside',4.5,1.125+2**-52],
  ['crossing with both endpoints outside',4.5,3],
  ['narrow passage',4.25,3],
]) {
  test('the entire corner sweep avoids a remote edge, '+label,async () => {
    const {input,expected} = sample(d,h)
    const result = await computePlanarContourFrame(input)
    assert.equal(result.status,'verified_checked',result.reason)
    assert.equal(result.cumulativeDistanceUpper,0)
    assert.equal(result.symmetricDifferenceUpper,0)
    assert.deepEqual(result.localContours.map(r => r.vertices.length).sort((a,b) => a-b),[3,3,11])
    let count = 0
    for (const trial of linearFrameTrials(input.contours,expected,input.tolerance,false)) {
      const a = trial.contours[0].vertices.map(v => v.point)
      if (!a.some(([x,y]) => x === -1 && y === 2)) continue
      const [x] = a.find(([x,y]) => x > 4 && y === 2)
      // Strict inequality excludes touching at either end of the sweep.
      assert.ok(x < d || (x-4)*(h-.25) < (d-4)*1.75)
      const request = {...input,contours:trial.contours}
      const raw = await computePlanarContours(request)
      assert.equal(certifyPlanarBoolean(request,raw.contours).status,'verified_exact')
      const back = trial.undo(raw.contours)
      assert.equal(certifyPlanarBoolean(input,back).status,'verified_exact')
      const changed = structuredClone(raw.contours)
      const corner = changed.flatMap(r => r.vertices).find(v => v.point[0] === x && v.point[1] === 2)
      corner.point[0] = (4+x)/2
      assert.equal(trial.undo(changed),undefined)
      count++
    }
    assert.ok(count > 0)
  })
}
