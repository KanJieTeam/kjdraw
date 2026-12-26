import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContours, computePlanarContourApproximation,
  computePlanarContourFrame, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundLinearBoundary } from '../packages/kjdraw-sdk/src/geometry/rounding.js'
import { roundingCases } from './planar-rounding-cases.mjs'

const ring = rows => ({closed:true, vertices:rows.map(([x,y]) => ({point:[x,y,0],bulge:0}))})
const box = (x,y,s) => ring([[x,y],[x+s,y],[x+s,y+s],[x,y+s]])
const pair = (operation,other) => ({operation,contours:[box(0,0,5),other]})

test('the exact source cell audit catches a missing hole, stale edge or wrong Boolean', async () => {
  const request = pair('difference',box(1,1,1))
  const graph = await computeAlgebraicBoolean(request)
  const ok = roundLinearBoundary(graph,1e-7,'cumulative')
  assert.equal(ok.status,'verified_checked')
  assert.deepEqual(ok.contours.map(c => c.hole).sort(),[false,true])
  for (const change of [
    g => { g.operation = 'union' },
    g => { g.sources[0].vertices[0].point[0] = 0.5 },
    g => { g.holes[0] = !g.holes[0] },
    g => { g.edges[0].to = g.edges[0].from },
    g => { g.loops[0][1] = g.loops[0][0] },
    g => { g.edges = []; g.loops = []; g.holes = []; g.points = [] },
  ]) {
    const bad = structuredClone(graph)
    change(bad)
    assert.deepEqual(roundLinearBoundary(bad,1e-7,'cumulative'),{status:'refused',reason:'source-cells'})
  }
  const wrongHole = structuredClone(ok.contours)
  wrongHole[0].hole = !wrongHole[0].hole
  assert.equal((await verifyPlanarContourApproximation(request,wrongHole)).status,'refused')
})

test('shared exact junctions and empty intersections retain their topology',async () => {
  for (const [request,size] of [[pair('union',box(5,5,1)),2],[pair('intersection',box(8,8,1)),0]]) {
    const result = await computePlanarContourApproximation(request)
    assert.equal(result.status,'verified_checked')
    assert.equal(result.contours.length,size)
    assert.deepEqual(result.cumulativeDistanceUpper,{n:'0',d:'1'})
    assert.deepEqual(result.symmetricDifferenceUpper,{n:'0',d:'1'})
    assert.deepEqual(await verifyPlanarContourApproximation(request,result.contours),result)
  }
})

test('only explicit options select the boundary metric and unsupported inputs fail closed', async () => {
  const {request} = roundingCases()[2]
  await assert.rejects(computePlanarContours(request,{budget:'boundary'}))
  await assert.rejects(computePlanarContourApproximation({...request,budget:'boundary'}))
  await assert.rejects(computePlanarContourApproximation(request,{budget:'other'}))
  await assert.rejects(computePlanarContourApproximation(request,Object.create({budget:'boundary'})))
  await assert.rejects(computePlanarContourApproximation(request,Object.defineProperty({},'budget',{value:'boundary'})))
  let invoked = false
  const accessor = {get budget() { invoked = true; return 'boundary' }}
  await assert.rejects(computePlanarContourApproximation(request,accessor))
  assert.equal(invoked,false)
  await assert.rejects(computePlanarContourApproximation({...request,tolerance:0}))
  const arc = pair('union',box(6,6,1))
  arc.contours[0].vertices[0].bulge = 0.5
  const offset = {operation:'offset',distance:1,contours:[box(0,0,2)]}
  const large = pair('union',ring(Array.from({length:61},(_,i) => [i,i*i])))
  for (const run of [computePlanarContourApproximation,computePlanarContourFrame]) {
    for (const bad of [arc,offset,large]) assert.equal((await run(bad)).status,'refused')
  }
})

test('readback checks the XY plane and recomputes independent bounds from the actual rings',async () => {
  const {request} = roundingCases()[0]
  const proof = await computePlanarContourApproximation(request)
  assert.ok(proof.checksPassed.includes('independent-motion-and-bounds'))
  const actual = structuredClone(proof.contours)
  Object.assign(actual[0],{normal:[0,0,1],elevation:0,thickness:0})
  assert.deepEqual(await verifyPlanarContourApproximation(request,actual),proof)
  for (const patch of [{normal:[0,0,-1]},{normal:[0,1,0]},{elevation:1},{thickness:Number.MIN_VALUE}]) {
    const changed = structuredClone(actual)
    Object.assign(changed[0],patch)
    assert.equal((await verifyPlanarContourApproximation(request,changed)).status,'refused')
  }
})

test('the request and reopened contours are snapshotted before the first await',async () => {
  const {request} = roundingCases()[0]
  const result = await computePlanarContourApproximation(request)
  const snapshot = structuredClone(result.contours)
  const pending = verifyPlanarContourApproximation(request,snapshot)
  request.contours.length = snapshot.length = 0
  assert.deepEqual(await pending,result)
  assert.ok(Object.isFrozen(result.contours[0].vertices[0].point))
})

test('reserve distinct nearest grid positions across a six- or ten-notch comb',async () => {
  // The lower two cuts at c +/- h compete for c on the grid with spacing
  // 8h. They cost at least 8h together, the two upper cuts cost h each.
  const h = 2**-30
  for (const n of [6,10]) {
    const right = 10*n-5
    const a = [[-5,-2],[right,-2],[right,4-h]]
    for (let c=right-5; c>=0; c-=10) a.push([c+4,4-h],[c,-h],[c-4,4-h])
    a.push([-5,4-h])
    const b = [[-6,0],[right+1,0],[right+1,3],[-6,3]]
    const contours = [a,b].map(r => ring(r.map(([x,y]) => [50_000_000+x,y])))
    const request = {operation:'intersection',tolerance:1e-7,contours}
    const result = await computePlanarContourApproximation(request)
    assert.equal(result.status,'verified_checked',result.reason)
    assert.equal(result.contours.length,n+1)
    assert.equal(result.contours.flatMap(c => c.vertices).length,4*n+4)
    assert.deepEqual(result.maxDistanceUpper,{n:'7',d:String(1/h)})
    const sum = result.cumulativeDistanceUpper
    assert.equal(BigInt(sum.n) << 30n,10n*BigInt(n)*BigInt(sum.d))
    const min = 10*n*h
    const below = min-2**(Math.floor(Math.log2(min))-52)
    assert.equal((await computePlanarContourApproximation({...request,tolerance:below})).reason,'tolerance')
  }
})
