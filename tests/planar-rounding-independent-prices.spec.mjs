import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, exportPlanarContourApproximation,
  verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2**-29, tolerance = 1e-7
const ring = row => ({closed:true,vertices:row.map(([x,y]) =>
  ({point:[origin+x*ulp,origin+y*ulp,0],bulge:0}))})
const first = [[3,-4],[-7,3],[4,-4]], repeat = [[-3,-7],[-10,-1],[-2,-7]]
const stroke = [...first]
for (let i=1; i<=15; i++) stroke.push(...repeat.map(([x,y]) => [x+20*i,y+10*i]))
stroke.push([306,127],[11,-20])
const strip = [[-20,-10],[320,160],[321,161],[-19,-9]]
const request = {operation:'intersection',tolerance,contours:[ring(stroke),ring(strip)]}

// Intersect with 2y-x = 0,1 in units of ulp/D. Each tooth is separated
// from the others by more than a grid cell, even during interpolation.
const D = 11400n, scale = D << 29n
const abs = x => x<0n ? -x : x
function cut(p,q,h) {
  const level = ([x,y]) => 2*y-x
  const n = BigInt(h-level(p)), d = BigInt(level(q)-level(p))
  assert.equal(D%d,0n)
  return p.map((x,j) => BigInt(x)*D+BigInt(q[j]-x)*n*(D/d))
}
function turn(row,i) {
  const [x,y] = row[i], [u,v] = row[(i+1)%4], [s,t] = row[(i+2)%4]
  return (u-x)*(t-y)-(v-y)*(s-x)
}
function corners(x) {
  const base = x-x%D
  return x===base ? [x] : [base,base+(x<0n ? -D : D)]
}

// Exhaust every corner assignment. A strictly convex quadrilateral
// stays simple if all four turn quadratics stay positive.
function prices([p,q,r]) {
  const src = [cut(p,q,0),cut(q,r,0),cut(q,r,1),cut(p,q,1)]
  const rows = src.map(([x,y]) => corners(x).flatMap(a => corners(y).map(b => [a,b])))
  const byShape = new Map()
  for (const v of rows[0]) for (const w of rows[1]) for (const x of rows[2]) for (const y of rows[3]) {
    const dest = [v,w,x,y]
    const sum = src.map((s,i) => s.map((u,j) => u+dest[i][j]))
    if (src.some((_,i) => {
      const a = turn(src,i), c = turn(dest,i), b = turn(sum,i)-a-c
      return a<=0n || c<=0n || (b<0n && b*b>=4n*a*c)
    })) continue
    const key = dest.map((_,i) => dest.slice(i).concat(dest.slice(0,i)).join(',')).sort()[0]
    const cost = src.flatMap((s,i) => s.map((u,j) => abs(u-dest[i][j]))).reduce((a,b) => a+b)
    if (!byShape.has(key)) byShape.set(key,[])
    byShape.get(key).push(cost)
  }
  return [...byShape.values()].map(row => row.sort((a,b) => Number(a-b))).sort((a,b) => Number(a[0]-b[0]))
}

test('the 16-ring cumulative limit isolates one attainable price among 5**15 combinations', () => {
  const [[low,high]] = prices(first), options = prices(repeat)
  assert.deepEqual(prices(first),[[32433n,32509n]])
  assert.deepEqual(options,[[34380n],[37740n,38700n],[38700n],[44580n],[45540n]])
  const gap = high-low
  assert.ok(options.every(([a,b]) => b===undefined || b-a>gap))
  let sums = new Set([low])
  for (let i=0; i<15; i++) sums = new Set([...sums].flatMap(x => options.map(([y]) => x+y)))
  const valid = t => [...sums].filter(x => x<=t && t<x+gap)
  assert.equal(sums.size,1000)
  assert.deepEqual(valid(BigInt(tolerance*2**76)*D >> 47n),[611973n])
  assert.deepEqual(valid(611972n),[])
  assert.deepEqual(valid(612049n),[])
  assert.deepEqual(valid(612093n),[612093n])
})

test('public search resolves the unique price window and still refuses ambiguous mappings', async () => {
  const graph = await computeAlgebraicBoolean(request)
  assert.equal(graph.points.length,64)
  assert.equal(graph.loops.length,16)
  for (const [ticks,price] of [[611972],[611973,611973],[612048,611973],[612049],[612093,612093]]) {
    const t = (ticks+0.5)/Number(scale)
    const result = await computePlanarContourApproximation({...request,tolerance:t})
    if (!price) {
      assert.deepEqual(result,{status:'refused',reason:'ambiguous-replay'})
      continue
    }
    assert.equal(result.status,'verified_checked',result.reason)
    const proof = checkRoundingReplay(graph,result.contours.toReversed(),t,'cumulative')
    assert.equal(proof.status,'verified_checked',proof.reason)
    const {n,d} = proof.cumulativeDistanceUpper
    assert.equal(BigInt(n)*scale,BigInt(price)*BigInt(d))
  }
  assert.deepEqual(await computePlanarContourApproximation(request,{budget:'boundary'}),
    {status:'refused',reason:'ambiguous-replay'})
})

test('the selected 16 rings have the same certified price in all three formats', async () => {
  for (const format of ['JSON','KJD','DXF']) {
    const file = await exportPlanarContourApproximation(request,format,'millimeter')
    assert.equal(file.status,'verified_checked',file.reason)
    assert.deepEqual(file.geometry.cumulativeDistanceUpper,{n:'203991',d:'2040109465600'})
    const proof = await verifyPlanarContourApproximationFile(request,file.data,format,'millimeter')
    assert.deepEqual(proof,file.geometry)
  }
})
