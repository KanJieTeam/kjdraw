import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicBoolean, computePlanarContourApproximation } from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const D = 43n * 75n * 49n * 13n, scale = D << 29n
// The binary64 tolerance lies on the 2^-76 grid. Round down only after scaling.
const limit = BigInt(tolerance * 2**76) * scale >> 76n
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin+x*ulp, origin+y*ulp, 0], bulge: 0 })),
})
const a = []
for (const i of [0,1,2,5,6,7,10,11,14,17]) {
  const shift = row => row.map(([x,y]) => [x+6*i, y+5*i])
  a.push(...shift(i === 17 ? [[6,-4],[-1,1],[-5,4],[2,-1]] : [[2,-1],[-3,2],[6,-3]]))
  if ([0,1,5,6,10].includes(i)) a.push(...shift([[1,1],[5,5]]))
}
a.push([110,81],[110,70],[0,-20])
const input = { operation: 'intersection', tolerance, contours: [
  ring(a), ring([[-2,-2],[106,88],[107,89],[-1,-1]]),
] }

// The crossings of A alternate between entering and leaving the strip of B.
// Derive all 60 vertices in ulp/D without reading the SDK's graph.
function exactRings() {
  const points = a.map(p => p.map(BigInt)), cuts = []
  const level = ([x,y]) => 6n*y - 5n*x
  for (const [i,p] of points.entries()) {
    const q = points[(i+1) % points.length], u = level(p), v = level(q)
    if ((u < -2n) === (v < -2n)) continue
    const cut = h => {
      const n = (h-u)*D, d = v-u
      assert.equal(n % d, 0n)
      assert.ok(0n < n/d && n/d < D)
      return p.map((x,k) => x*D + (q[k]-x)*(n/d))
    }
    if (u < v) cuts.push([cut(-1n),cut(-2n)])
    else cuts.at(-1).push(cut(-2n),cut(-1n))
  }
  assert.deepEqual(cuts.map(row => row.length), Array(15).fill(4))
  return cuts
}

const abs = x => x < 0n ? -x : x
const edges = n => Array.from({ length:n }, (_,from) => ({ from, to:from%4 === 3 ? from-3 : from+1 }))
const single = edges(4), pair = edges(8)
const cycle = row => row.map((_,i) => row.slice(i).concat(row.slice(0,i)).join(';')).sort()[0]
const geometry = rows => rows.map(cycle).sort().join('|')
function bracket(x) {
  const lo = x - (x%D + D)%D
  return lo === x ? [lo] : [lo,lo+D]
}

function assignments(source) {
  const matches = [], target = []
  function visit(i,cost) {
    if (i === 4) {
      if (checkReplayMotion(source,target,single)) matches.push({ target:target.slice(), cost })
      return
    }
    const [x,y] = source[i]
    for (const u of bracket(x)) for (const v of bracket(y)) {
      target[i] = [u,v]
      visit(i+1,cost+abs(x-u)+abs(y-v))
    }
  }
  visit(0,0n)
  return matches
}

// Whole swept x intervals separate chains and all non-neighbors within a chain.
// Test each adjacent pair before merging rotations of the same directed cycles.
function chainPrices(rows) {
  const choices = rows.map(assignments)
  for (let i=1; i<rows.length; i++) {
    const source = rows[i-1].concat(rows[i])
    for (const x of choices[i-1]) {
      x.next = choices[i].filter(y => checkReplayMotion(source,x.target.concat(y.target),pair))
    }
  }
  const groups = new Map(), path = []
  function visit(options,cost) {
    if (options) {
      for (const x of options) {
        path.push(x.target)
        visit(x.next,cost+x.cost)
        path.pop()
      }
      return
    }
    const key = geometry(path), group = groups.get(key)
    if (!group) groups.set(key,{ cost, rows:path.slice(), prices:[cost] })
    else {
      group.prices.push(cost)
      if (cost < group.cost) {
        group.cost = cost
        group.rows = path.slice()
      }
    }
  }
  visit(choices[0],0n)
  return [...groups.values()].map(({cost,rows,prices}) => {
    prices.sort((x,y) => Number(x-y))
    return { cost, rows, gap:prices.length > 1 ? prices[1]-cost : limit+1n }
  }).sort((x,y) => Number(x.cost-y.cost))
}

function enumerate(source) {
  const spans = source.map(row => row.flatMap(([x]) => bracket(x)))
  const chains = []
  for (const [i,row] of source.entries()) {
    const separated = j => spans[j].every(x => spans[i].every(y => x < y))
    for (let j=0; j<i-1; j++) assert.ok(separated(j))
    if (!i || separated(i-1)) chains.push([])
    chains.at(-1).push(row)
  }
  assert.deepEqual(chains.map(c => c.length), [5,5,3,1,1])
  const parts = chains.map(chainPrices), suffix = [0n]
  for (const part of parts.toReversed()) suffix.unshift(suffix[0]+part[0].cost)
  const unique = [], path = []
  let feasible = 0, highestAmbiguous = 0n
  function combine(i,cost,gap) {
    if (i === parts.length) {
      feasible++
      // A second assignment may change just the chain with the smallest gap.
      if (cost+gap > limit) unique.push({ cost, gap, parts:path.map(x => x.cost), rows:path.flatMap(x => x.rows) })
      else if (cost > highestAmbiguous) highestAmbiguous = cost
      return
    }
    for (const x of parts[i]) {
      if (cost+x.cost+suffix[i+1] > limit) break
      path[i] = x
      combine(i+1,cost+x.cost,x.gap < gap ? x.gap : gap)
    }
  }
  combine(0,0n,limit+1n)
  assert.equal(feasible,1616)
  assert.equal(highestAmbiguous,110224300n)
  return unique
}

test('the 15-ring cumulative minimum has exactly nine distinct directed geometries', async () => {
  const source = exactRings(), winners = enumerate(source)
  assert.equal(winners.length,9)
  // The two increments can independently land on any of the first three chains.
  const expected = []
  for (let i=0; i<3; i++) for (let j=0; j<3; j++) {
    const costs = [35550918n,35550918n,21507642n,7692412n,7458780n]
    costs[i] += 178360n
    costs[j] += 2313636n
    expected.push(costs.join(','))
  }
  assert.deepEqual(winners.map(w => w.parts.join(',')).sort(), expected.sort())
  const keys = new Set(winners.map(w => geometry(w.rows)))
  assert.equal(keys.size,9)
  const minimum = 110252666n
  function checkPrice(proof) {
    assert.equal(proof.status,'verified_checked',proof.reason)
    const {n,d} = proof.cumulativeDistanceUpper
    assert.ok(BigInt(d) > 0n)
    assert.equal(BigInt(n)*scale,minimum*BigInt(d))
  }
  const graph = await computeAlgebraicBoolean(input)
  for (const {cost,gap,rows} of winners) {
    assert.equal(cost,minimum)
    assert.equal(gap,2n*D/65n)
    assert.equal(checkReplayMotion(source.flat(),rows.flat(),edges(60)),true)
    const contours = rows.map(row => ring(row.map(p => p.map(x => Number(x/D)))))
    checkPrice(checkRoundingReplay(graph,contours,tolerance,'cumulative'))
  }
  const selected = await computePlanarContourApproximation(input,{ budget:'cumulative' })
  checkPrice(selected)
  const rows = selected.contours.map(r => r.vertices.map(({point:[x,y]}) =>
    [BigInt((x-origin)/ulp)*D,BigInt((y-origin)/ulp)*D]))
  assert.ok(keys.has(geometry(rows)))
})
