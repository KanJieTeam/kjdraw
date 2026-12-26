import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, computePlanarContours,
  exportPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

const h = 3*Number.MIN_VALUE, width = 1 + 2**-52
const limit = 2e-14, ulp = 2**-98, tolerance = 1e-7
const ring = points => ({
  closed:true, vertices:points.map(([x,y]) => ({point:[x,y,0],bulge:0})),
})
const triangle = y => [ring([[0,0],[width,0],[.5,y]])]
function sample(high, y=h) {
  return {
    operation:'intersection', tolerance,
    contours:[
      ring([[-2,0],[width,0],[1-width,2*high],[-.5,2]]),
      ring([[0,0],[.5,y],[width,0],[1,-2],[.5,-2]]),
    ],
  }
}

function ticks(value) {
  const bytes = Buffer.alloc(8)
  bytes.writeDoubleBE(Math.abs(value))
  const word = bytes.readBigUInt64BE(), exponent = word >> 52n
  const mantissa = word & ((1n << 52n)-1n)
  const v = exponent ? ((1n << 52n) + mantissa) << (exponent-1n) : mantissa
  return value < 0 ? -v : v
}

// Compare all cross-ring edge/point orientations, including every zero.
// Use absolute coordinate products, independently of the step selector.
function signs(rings) {
  const rows = rings.map(r => r.vertices.map(v => v.point.map(ticks)))
  const all = rows.flat()
  return rows.flatMap(row => row.flatMap(([x,y],i) => {
    const [a,b] = row[(i+1)%row.length]
    return all.map(([u,v]) => {
      const value = x*b + a*v + u*y - y*a - b*u - v*x
      return value > 0n ? 1 : value < 0n ? -1 : 0
    })
  }))
}

test('the last representable height before a new contact is a valid construction', async () => {
  const request = sample(limit)
  const original = signs([...request.contours,...triangle(h)])
  const safe = limit-ulp
  assert.equal(ticks(limit)-ticks(safe),ticks(ulp))
  assert.deepEqual(signs([...sample(limit,safe).contours,...triangle(safe)]),original)
  // At equality the apex lies on the other operand's slanted edge.
  // Certifying just the two filled sets would miss this new incidence.
  const touching = sample(limit,limit)
  assert.equal(certifyPlanarBoolean(touching,triangle(limit)).status,'verified_exact')
  assert.notDeepEqual(signs([...touching.contours,...triangle(limit)]),original)
  const attempts = [...linearFrameTrials(request.contours,triangle(h),tolerance,false)]
  const direct = attempts.filter(t => t.undo && t.tolerance === undefined &&
    t.contours[0].vertices[2].point[1] === 2*limit)
  assert.equal(direct.length,1)
  const [trial] = direct
  assert.equal(trial.contours[1].vertices[1].point[1],safe)
  const raw = await computePlanarContours({...request,contours:trial.contours})
  assert.equal(certifyPlanarBoolean(request,trial.undo(raw.contours)).status,'verified_exact')
  const altered = structuredClone(raw.contours)
  altered[0].vertices.find(v => v.point[1] === safe).point[1] = limit
  assert.equal(trial.undo(altered),undefined)
})

test('an unrepresentable slanted cut never becomes an approximate extra vertex', async () => {
  for (const high of [limit-ulp,limit,limit+ulp,1e-15,1e-20]) {
    const request = sample(high)
    const initial = signs([...request.contours,...triangle(h)])
    const trials = [...linearFrameTrials(request.contours,triangle(h),tolerance,false)]
    let horizontal = false
    for (const trial of trials) {
      const [a,b] = trial.contours
      if (a.vertices.length === 5) {
        // The exact output event (0,0) may be inserted on A's horizontal
        // edge. Every slanted segment must retain both original endpoints.
        assert.deepEqual(a.vertices[1].point,[0,0,0])
        assert.deepEqual(a.vertices.toSpliced(1,1),request.contours[0].vertices)
        assert.deepEqual(b.vertices,request.contours[1].vertices)
        horizontal = true
        continue
      }
      const x = trial.contours[1].vertices[1].point[0]
      const scale = 2*x
      const height = trial.contours[1].vertices[1].point[1]/scale
      const currentHigh = trial.contours[0].vertices[2].point[1]/(2*scale)
      assert.ok(height > 0 && height < currentHigh)
      assert.deepEqual(trial.contours.map(r => r.vertices.length),[4,5])
      assert.deepEqual(signs([...trial.contours,...triangle(height).map(r => ({
        ...r,vertices:r.vertices.map(v => ({point:v.point.map(z => z*scale)})),
      }))]),initial)
    }
    assert.ok(horizontal)
    const result = await computePlanarContourFrame(request)
    assert.equal(result.status,'verified_checked',result.reason)
    assert.equal(result.tolerance,tolerance)
    assert.equal(result.cumulativeDistanceUpper,0)
    assert.equal(result.symmetricDifferenceUpper,0)
    const world = result.localContours[0].vertices.map(v =>
      v.point.map((x,i) => ticks(x)+ticks(result.origin[i])))
    const first = world.findIndex(([x,y]) => !x && !y)
    assert.ok(first >= 0)
    assert.deepEqual(world.slice(first).concat(world.slice(0,first)),triangle(h)[0].vertices.map(v => v.point.map(ticks)))
  }
})

test('moving a subnormal anchor keeps zero signs and never decodes a source-only height', async () => {
  const step = Number.MIN_VALUE
  const request = sample(h)
  for (const r of request.contours) for (const {point} of r.vertices)
    if (Math.abs(point[1]) < 1) point[1] += step
  const target = [ring([[0,step],[width,step],[.5,h+step]])]
  const original = signs([...request.contours,...target])
  // Moving only the three close levels back to zero creates an unrelated
  // collinearity with a remote vertex. The filled region still certifies.
  assert.equal(certifyPlanarBoolean(sample(h),triangle(h)).status,'verified_exact')
  assert.notDeepEqual(signs([...sample(h).contours,...triangle(h)]),original)
  let checked = 0
  for (const trial of linearFrameTrials(request.contours,target,tolerance,false)) {
    if (!trial.undo) continue
    const [a,b] = trial.contours
    const scale = 2*b.vertices[1].point[0]
    const base = b.vertices[0].point[1], apex = b.vertices[1].point[1]
    const upper = a.vertices[2].point[1]
    assert.ok(base > 0 && base < apex && apex < upper)
    assert.equal(2n*ticks(apex),ticks(upper)+ticks(base))
    const mapped = [ring([[0,base],[scale*width,base],[.5*scale,apex]])]
    assert.deepEqual(signs([...trial.contours,...mapped]),original)
    assert.deepEqual(trial.undo(mapped)[0].vertices,target[0].vertices)
    const extra = structuredClone(mapped)
    extra[0].vertices.push({point:[0,upper,0],bulge:0})
    assert.equal(trial.undo(extra),undefined)
    const wrong = structuredClone(mapped)
    wrong[0].vertices[2].point[1] = apex - base/2
    assert.equal(trial.undo(wrong),undefined)
    checked++
  }
  assert.ok(checked > 0)
  const frame = await computePlanarContourFrame(request)
  assert.equal(frame.status,'verified_checked',frame.reason)
  assert.equal(frame.cumulativeDistanceUpper,0)
  assert.equal(frame.symmetricDifferenceUpper,0)
  assert.equal(certifyPlanarBoolean(request,target).status,'verified_exact')
})

test('a stationary zero prevents translating three negative subnormal levels across it', async () => {
  const step = Number.MIN_VALUE
  function shifted(base) {
    const request = sample(4*step)
    for (const ring of request.contours) for (const {point} of ring.vertices)
      if (Math.abs(point[1]) < 1) point[1] += base
    request.contours[0].vertices.push({point:[-1.5,0,0],bulge:0})
    const target = [ring([[0,base],[width,base],[.5,base+h]])]
    assert.equal(certifyPlanarBoolean(request,target).status,'verified_exact')
    return {request,target,orientations:signs([...request.contours,...target])}
  }
  const {request,target,orientations} = shifted(-(2**-1023))
  // Both alternate placements pass the set certificate. The first crosses
  // zero and the second changes incidences even without crossing zero.
  for (const base of [-step,-9*step])
    assert.notDeepEqual(shifted(base).orientations,orientations)
  let count = 0
  for (const trial of linearFrameTrials(request.contours,target,tolerance,false)) {
    if (!trial.undo) continue
    const [a,b] = trial.contours
    const base = b.vertices[0].point[1], [mid,height] = b.vertices[1].point
    const upper = a.vertices[2].point[1]
    assert.ok(base < height && height < upper && upper < 0)
    assert.equal(a.vertices.at(-1).point[1],0)
    const mapped = [ring([[0,base],[2*mid*width,base],[mid,height]])]
    assert.deepEqual(signs([...trial.contours,...mapped]),orientations)
    assert.deepEqual(trial.undo(mapped)[0].vertices,target[0].vertices)
    count++
  }
  assert.ok(count > 0)
  const frame = await computePlanarContourFrame(request)
  assert.equal(frame.status,'verified_checked',frame.reason)
  assert.equal(frame.cumulativeDistanceUpper,0)
})

for (const format of ['JSON','KJD','DXF']) {
  test('a second construction scale preserves the subnormal apex in '+format, async () => {
    const request = sample(1e-20)
    const file = await exportPlanarContourFrame(request,format,'meter')
    assert.equal(file.status,'verified_checked',file.reason)
    const result = await verifyPlanarContourFrameFile(request,file.data,format,'meter')
    assert.equal(result.status,'verified_checked',result.reason)
    assert.equal(result.localContours[0].vertices.length,3)
    assert.ok(result.localContours[0].vertices.some(v => ticks(v.point[1])+ticks(result.origin[1]) === 3n))
  })
}
