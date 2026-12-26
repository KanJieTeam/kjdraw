import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 49e6, ulp = 2 ** -27, tolerance = 1e-7
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin+x*ulp, origin+y*ulp, 0], bulge: 0 })),
})
const tail = [[2,0],[0,3],[7,0]]
const teeth = [
  [[3,0],[-3,1],[4,0]], [[3,0],[-1,2],[5,0]], tail, tail, tail,
].map((row,i) => row.map(([x,y]) => [x+15*i,y+3*i]))
const input = {
  operation: 'intersection', tolerance,
  contours: [
    ring([...teeth.flat(),[75,-7],[3,-10]]),
    ring([[-9,-2],[81,16],[84,17],[-6,-1]]),
  ],
}

// The strip cuts each tooth on 5y-x = +/-1. Work in ulp/D directly
// from these lines, independently of the SDK graph and its search order.
const D = 15708n, scale = D << 27n
const limit = BigInt(tolerance * 2**76) * scale >> 76n
const abs = x => x < 0n ? -x : x
const rotate = (row,i) => row.slice(i).concat(row.slice(0,i))
const cycle = row => row.map((_,i) => rotate(row,i).join(';')).sort()[0]
function cut(p,q,h) {
  const level = ([x,y]) => 5*y-x
  const n = BigInt(h-level(p))*D, d = BigInt(level(q)-level(p))
  assert.ok(n*d > 0n && abs(n) < D*abs(d))
  return p.map((x,i) => {
    const delta = BigInt(q[i]-x)*n
    assert.equal(delta%d,0n)
    return BigInt(x)*D + delta/d
  })
}

// For each turn the homogeneous quadratic is a*s² + b*s*t + c*t².
// Strict convexity throughout the motion also excludes self-contact.
function turns(row) {
  return row.map(([x,y],i) => {
    const [u,v] = row[(i+1)%4], [r,s] = row[(i+2)%4]
    return (u-x)*(s-y) - (v-y)*(r-x)
  })
}
function enumerate([p,q,r], index) {
  const source = [cut(p,q,1),cut(p,q,-1),cut(q,r,-1),cut(q,r,1)]
  const start = turns(source)
  const bracket = x => {
    const lo = x - (x%D+D)%D
    return x === lo ? [x] : [lo,lo+D]
  }
  let rows = [[]]
  for (const [x,y] of source) {
    const corners = bracket(x).flatMap(u => bracket(y).map(v => [u,v]))
    // Disjoint swept x intervals rule out both cross-ring motion
    // conflicts and permutations of the five file cycles.
    const left = BigInt(15*index)*D
    assert.ok(corners.every(([u]) => left <= u && u < left+15n*D))
    rows = rows.flatMap(row => corners.map(point => [...row,point]))
  }
  const cycles = new Map()
  for (const row of rows) {
    const end = turns(row)
    const mid = turns(row.map(([x,y],i) => [x+source[i][0],y+source[i][1]]))
    if (!start.every((a,i) => {
      const c = end[i], b = mid[i]-a-c
      return a > 0n && c > 0n && (b >= 0n || b*b < 4n*a*c)
    })) continue
    const cost = row.reduce((sum,[x,y],i) =>
      sum + abs(x-source[i][0]) + abs(y-source[i][1]), 0n)
    const points = row.map(point => point.map(x => Number(x/D)))
    const key = cycle(points)
    if (!cycles.has(key)) cycles.set(key,{ points, prices:[] })
    cycles.get(key).prices.push(cost)
  }
  const entries = [...cycles.values()]
  for (const e of entries) e.prices.sort((a,b) => Number(a-b))
  return entries.sort((a,b) => Number(a.prices[0]-b.prices[0]))
}

const groups = teeth.map(enumerate)
const cheapest = groups.map(group => group[0])
const tied = groups[1].filter(e => e.prices[0] === cheapest[1].prices[0])
const square = tied.find(e => e.prices.length > 1)
const trapezoid = tied.find(e => e.prices.length === 1)
const minimum = cheapest.with(1,trapezoid)
const ambiguous = cheapest.with(1,square)
const next = cheapest.with(1,groups[1][2])
const boundary = groups.map(group => group.find(e => e.prices.length === 1))
const total = entries => entries.reduce((sum,e) => sum+e.prices[0],0n)
const contours = entries => entries.map(e => ring(e.points))
function gap(entries) {
  return entries.reduce((least,{prices}) => {
    if (prices.length === 1) return least
    const extra = prices[1]-prices[0]
    return extra < least ? extra : least
  },limit+1n)
}

test('equal-cost prefixes admit different second mappings at the original tolerance', async () => {
  assert.deepEqual(groups.map(g => g.length),[17,17,55,55,55])
  assert.deepEqual(cheapest[0].prices,[39032n,61404n])
  assert.equal(tied.length,2)
  assert.deepEqual(square.prices,[43758n,56100n])
  assert.deepEqual(trapezoid.prices,[43758n])
  assert.deepEqual(groups[1][2].prices,[46002n])
  assert.ok(minimum.slice(2).every(e => e.prices.length === 1))
  assert.equal(total(ambiguous),total(minimum))
  assert.equal(total(minimum),190646n)
  assert.equal(gap(ambiguous),12342n)
  assert.equal(gap(minimum),22372n)
  assert.ok(total(ambiguous)+gap(ambiguous) <= limit)
  assert.ok(total(minimum)+gap(minimum) > limit)
  const graph = await computeAlgebraicBoolean(input)
  const replay = (entries,budget='cumulative') => checkRoundingReplay(graph,contours(entries),tolerance,budget)
  assert.deepEqual(replay(ambiguous),{status:'refused',reason:'ambiguous-replay'})
  assert.deepEqual(replay(minimum,'boundary'),{status:'refused',reason:'ambiguous-replay'})
  // Keeping only the first prefix at this price can yield a valid but
  // more expensive geometry. It is a positive replay control.
  assert.equal(total(next),192890n)
  assert.ok(total(next)+gap(next) > limit)
  assert.deepEqual(replay(next).cumulativeDistanceUpper,{n:'96445',d:'1054146035712'})
  assert.deepEqual(replay(minimum).cumulativeDistanceUpper,{n:'95323',d:'1054146035712'})
})

// The cumulative winner attains every ring's individual minimum.
// Under boundary pricing all bracket moves fit, so each ring must have
// exactly one rotation. The cheapest such rotations are again additive.
for (const [budget,expected,bound] of [
  ['cumulative',minimum,{n:'95323',d:'1054146035712'}],
  ['boundary',boundary,{n:'49625',d:'527073017856'}],
]) {
  test(`five separated rings preserve the minimum and reordered replay (${budget})`, async () => {
    assert.ok(2n*D < limit)
    assert.equal(total(expected)*BigInt(bound.d),scale*BigInt(bound.n))
    const result = await computePlanarContourApproximation(input,{budget})
    assert.equal(result.status,'verified_checked',result.reason)
    assert.deepEqual(result.cumulativeDistanceUpper,bound)
    const keys = result.contours.map(({vertices}) => cycle(vertices.map(({point:[x,y]}) =>
      [(x-origin)/ulp,(y-origin)/ulp])))
    assert.deepEqual(keys.sort(),expected.map(e => cycle(e.points)).sort())
    const reordered = result.contours.toReversed().map(({vertices,...rest},i) =>
      ({...rest,vertices:rotate(vertices,1+i%3)}))
    const proof = await verifyPlanarContourApproximation(input,reordered,{budget})
    assert.equal(proof.status,'verified_checked',proof.reason)
    assert.deepEqual(proof.cumulativeDistanceUpper,bound)
  })
}
