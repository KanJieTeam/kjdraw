import assert from 'node:assert/strict'
import test from 'node:test'
import { certifyPlanarBoolean, computePlanarContourFrame, computePlanarContours } from '../packages/kjdraw-sdk/src/index.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'
import { checkFrameCoverage } from '../packages/kjdraw-sdk/src/geometry/rounding-coverage.js'

const tolerance = 1e-7
const ring = row => ({closed:true,vertices:row.map(([x,y]) => ({point:[x,y,0],bulge:0}))})
const difference = contours => ({operation:'difference',tolerance,contours})
const points = r => r.vertices.map(v => v.point.join(','))
const cycle = r => {
  const keys = points(r)
  const i = keys.indexOf([...keys].sort()[0])
  return keys.slice(i).concat(keys.slice(0,i))
}

for (const n of [20,27]) {
  test(`${n} notches preserve all source corners within the 192-edge coverage limit`, async () => {
    const h = 2**-48, high = 1-h, shift = 2**29
    const row = [[-31,-2],[31,-2],[31,high]]
    for (let x=n-1; x>=1-n; x-=2) row.push([x+1,high],[x,-h])
    row.push([-n,high],[-31,high])
    const clip = [[-32,0],[32,0],[32,2],[-32,2]]
    const request = offset => ({operation:'intersection',tolerance,
      contours:[row,clip].map(r => ring(r.map(([x,y]) => [x+offset,y])))})
    // Each central tooth gives a triangle. The two outside components
    // also contain the tall sides of the original polygon.
    const expected = Array.from({length:n+1},(_,i) => {
      const x = 2*i-n
      const vertices = [[i ? x-1+h : -31,0],[i === n ? 31 : x+1-h,0]]
      if (i === n) vertices.push([31,high])
      vertices.push([x,high])
      if (!i) vertices.push([-31,high])
      return ring(vertices)
    })
    const local = request(0)
    assert.ok(checkFrameCoverage(local,expected))
    const trial = [...linearFrameTrials(local.contours,expected,tolerance,false)]
      .find(t => t.undo && t.contours[0].vertices.length === row.length)
    assert.ok(trial)
    assert.deepEqual(trial.contours.map(c => c.vertices.length),[row.length,clip.length])
    const moved = {...local,contours:trial.contours}
    const {contours} = await computePlanarContours(moved)
    assert.ok(checkFrameCoverage(moved,contours))
    assert.equal(checkFrameCoverage(moved,contours.slice(1)),false)
    const canonical = rings => rings.map(cycle).sort((a,b) => a[0].localeCompare(b[0]))
    assert.deepEqual(canonical(trial.undo(contours)),canonical(expected))
    const frame = await computePlanarContourFrame(request(shift))
    assert.equal(frame.status,'verified_checked',frame.reason)
    assert.equal(frame.cumulativeDistanceUpper,0)
    assert.equal(frame.symmetricDifferenceUpper,0)
    assert.deepEqual(frame.origin,[shift,0,0])
    assert.deepEqual(canonical(frame.localContours),canonical(expected))
  })
}

test('two end probes on a short support share one actual divider', async () => {
  const w = 2**-21, a = 2**-28
  const contours = [ring([[0,-2],[w,-2],[w,0],[0,0]]),ring([[a,-1],[w-a,-1],[w-a,1],[a,2]])]
  const output = [ring([[a,-1],[w-a,-1],[w-a,0],[a,0]])]
  const trial = [...linearFrameTrials(contours,output,tolerance,false)]
    .find(t => !t.undo && t.contours[0].vertices.length === 5)
  assert.ok(trial)
  const request = {operation:'intersection',tolerance,contours}
  const native = await computePlanarContours({...request,contours:trial.contours})
  assert.equal(native.contours.length,1)
  assert.equal(native.contours[0].vertices.length,5)
  assert.deepEqual(cycle(native.contours[0]),cycle(trial.expected[0]))
  assert.equal(certifyPlanarBoolean(request,native.contours).status,'verified_exact')
})

test('a divider skipped on input cannot appear in the expected native cycle', async () => {
  const h = 2**-48
  const contours = [ring([[0,-2],[128,0],[-128,0]]),ring([[0,-h],[1,0.5-h],[2,-h],[1,2-h]])]
  const output = [ring([[0,-2],[128,0],[2-h/2,0],[2,-h],[2-2*h,0],[2*h,0],[0,-h],[h/2,0],[-128,0]])]
  // The proposals at 1 ± 2h cannot be inserted together. Exercise
  // the divider solve even when a different construction wins first.
  const trial = [...linearFrameTrials(contours,output,tolerance,false)]
    .find(t => !t.undo && t.contours[0].vertices.length === 6)
  assert.ok(trial)
  const middle = trial.contours[0].vertices.filter(v => Math.abs(v.point[0]-1) < tolerance)
  assert.equal(middle.length,1)
  const result = await computePlanarContours(difference(trial.contours))
  assert.equal(result.contours.length,1)
  assert.equal(result.contours[0].vertices.length,12)
  assert.deepEqual(cycle(result.contours[0]),cycle(trial.expected[0]))
  assert.equal(certifyPlanarBoolean(difference(contours),result.contours).status,'verified_exact')
})

for (const tight of [false,true]) {
  test(`four cuts keep a remote tip below x+y=7 with clearance 2^-${tight ? 32 : 12}`, async () => {
    const d = 2**-50, x = 1+4*d, y = 6-2**(tight ? -32 : -12)
    const tail = [[3,0],[4,3],[0,7],[0,5],[x,y],[0,3]]
    const contours = [ring([[0,0],...tail]),ring([[1,-1],[1+d,1],[1+2*d,-1],[1+3*d,1],[x,-1],[5,-16]])]
    const output = [ring([[0,0],[1+d/2,0],[1+d,1],[1+3*d/2,0],[1+5*d/2,0],
      [1+3*d,1],[1+7*d/2,0],...tail])]
    assert.equal(certifyPlanarBoolean(difference(contours),output).status,'verified_exact')
    // Moving the rightmost cut to the right would cross the diagonal
    // in the tight case. The reverse sweep must keep that level fixed.
    const trial = [...linearFrameTrials(contours,output,tolerance,false)]
      .find(t => t.undo && t.contours[0].vertices.length === 11)
    assert.ok(trial)
    const tip = trial.contours[0].vertices.find(v => v.point[1] === y).point
    assert.ok(tip[0]+y < 7)
    if (tight) assert.equal(tip[0],x)
    else assert.ok(tip[0] > x)
    const native = await computePlanarContours(difference(trial.contours))
    assert.deepEqual(cycle(trial.undo(native.contours)[0]),cycle(output[0]))
    const changed = structuredClone(native.contours)
    changed[0].vertices.find(v => v.point[1] === y).point[0] += 2**-40
    assert.equal(trial.undo(changed),undefined)
    const frame = await computePlanarContourFrame(difference(contours))
    assert.equal(frame.status,'verified_checked',frame.reason)
    assert.equal(frame.cumulativeDistanceUpper,0)
    assert.equal(frame.localContours.length,1)
    const [ox,oy] = frame.origin
    const world = ring(frame.localContours[0].vertices.map(({point:[x,y]}) => [ox+x,oy+y]))
    assert.deepEqual(cycle(world),cycle(output[0]))
  })
}
