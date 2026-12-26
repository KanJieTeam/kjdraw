import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2 ** -29, tolerance = 1e-7
const ring = row => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [origin+x*ulp,origin+y*ulp,0], bulge: 0 })),
})
const rotate = (row,k) => row.slice(k).concat(row.slice(0,k))
const reorder = rows => rows.toReversed().map(({vertices},i) =>
  ({ closed:true, vertices:rotate(vertices,1+i%3) }))

// B cuts each tooth on 6y-5x = -1 and -2. Work in ulp/D throughout.
const D = 43n * 75n * 49n * 13n, scale = D << 29n
const abs = x => x < 0n ? -x : x
function cut(p,q,level) {
  const f = ([x,y]) => 6*y-5*x
  const n = BigInt(level-f(p))*D, d = BigInt(f(q)-f(p))
  assert.equal(n%d,0n)
  assert.ok(n/d > 0n && n/d < D)
  return p.map((x,i) => BigInt(x)*D + BigInt(q[i]-x)*(n/d))
}

const a = [], exact = [], cheap = [], witness = []
const square = [[0,0],[1,0],[1,1],[0,1]], tip = [[0,0],[1,-1],[1,0],[0,1]]
const bridge = [[1,1],[2,1],[6,4],[5,5]]
// Three chains of 3, 3 and 2 teeth, followed by two isolated rings.
// The last square admits a second rotation for only 2/65 ulp extra.
for (const i of [0,1,2,5,6,7,10,11,14,17]) {
  const shift = row => row.map(([x,y]) => [x+6*i,y+5*i])
  const tooth = shift(i === 17 ? [[6,-4],[-1,1],[-5,4],[2,-1]] : [[2,-1],[-3,2],[6,-3]])
  a.push(...tooth)
  const [p,q] = tooth, r = tooth.at(-1)
  exact.push([cut(p,q,-1),cut(p,q,-2),cut(tooth.at(-2),r,-2),cut(tooth.at(-2),r,-1)])
  cheap.push(ring(shift([2,7,11,14,17].includes(i) ? square : tip)))
  witness.push(ring(shift([2,7,17].includes(i) ? square :
    [10,14].includes(i) ? [[0,0],[0,-1],[1,0],[1,1]] : tip)))
  if ([0,1,5,6,10].includes(i)) {
    const [u,v,next] = shift([[1,1],[5,5],[8,4]])
    a.push(u,v)
    exact.push([cut(r,u,-1),cut(r,u,-2),cut(v,next,-2),cut(v,next,-1)])
    cheap.push(ring(shift(bridge)))
    witness.push(ring(shift(i === 10 ? [[2,1],[2,0],[6,4],[5,5]] : bridge)))
  }
}
a.push([110,81],[110,70],[0,-20])
const b = [[-2,-2],[106,88],[107,89],[-1,-1]]
const input = { operation:'intersection', tolerance, contours:[ring(a),ring(b)] }
const source = exact.flat()
const edges = source.map((_,from) => ({ from, to:from%4 === 3 ? from-3 : from+1 }))

// Enumerate directed starts and one-to-one ring assignments against the
// analytic cuts. Only fixed-correspondence motion uses an SDK predicate.
function prices(contours,limit) {
  assert.equal(contours.length,15)
  const rows = contours.map(({closed,vertices}) => {
    assert.equal(closed,true)
    assert.equal(vertices.length,4)
    return vertices.map(({point:[x,y,z],bulge}) => {
      assert.equal(z,0)
      assert.equal(bulge,0)
      return [x,y].map(v => BigInt((v-origin)/ulp)*D)
    })
  })
  const options = exact.map(points => rows.flatMap((row,id) => row.flatMap((_,k) => {
    const target = rotate(row,k)
    const gaps = points.flatMap((p,j) => p.map((v,axis) => abs(v-target[j][axis])))
    if (gaps.some(x => x >= D)) return []
    return [{ bit:1 << id, target, cost:gaps.reduce((x,y) => x+y) }]
  })))
  const matches = []
  function visit(i,used,sum,target) {
    if (sum > limit) return
    if (i === options.length) {
      if (checkReplayMotion(source,target,edges)) matches.push(sum)
      return
    }
    for (const c of options[i]) {
      if (!(used & c.bit)) visit(i+1,used|c.bit,sum+c.cost,target.concat(c.target))
    }
  }
  visit(0,0,0n,[])
  return matches.sort((x,y) => Number(x-y))
}

// All four transition prices lie strictly between binary64 neighbors
// in [2^-24,2^-23). Compare the requested tolerance on that same grid.
function adjacent(cost) {
  const n = cost << 76n, lo = n/scale
  assert.ok(lo >= 2n**52n && lo+1n < 2n**53n && n%scale !== 0n)
  return [Number(lo)*2**-76, Number(lo+1n)*2**-76]
}
const limit = BigInt(tolerance*2**76)*scale >> 76n
const gap = 2n*D/65n
// Five tips with bridges, four ordinary squares and the final square.
// The witness changes two ordinary squares and the bridge at index 10.
const low = 5n*(11998n*(D/3225n) + 458n*(D/147n)) + 4n*11718n*(D/3225n) + 236n*(D/65n)
const higher = low + 2n*358n*(D/3225n) + 54n*(D/49n)
function checkCost(proof,cost) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  const {n,d} = proof.cumulativeDistanceUpper
  assert.ok(BigInt(d) > 0n)
  assert.equal(BigInt(n)*scale,cost*BigInt(d))
}

for (const [label,rows,cost] of [['cheap',cheap,low],['manual',witness,higher]]) {
  test(`15-ring ${label} correspondence opens and closes at adjacent doubles`, async () => {
    assert.deepEqual(prices(rows,cost+gap),[cost,cost+gap])
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length,60)
    const [below,first] = adjacent(cost), [last,second] = adjacent(cost+gap)
    const replay = (rings,t) => checkRoundingReplay(graph,rings,t,'cumulative')
    const ambiguous = {status:'refused',reason:'ambiguous-replay'}
    for (const rings of [rows,reorder(rows)]) {
      assert.equal(replay(rings,below).status,'refused')
      for (const t of [first,last]) checkCost(replay(rings,t),cost)
      assert.deepEqual(replay(rings,second),ambiguous)
      if (rows === cheap) assert.deepEqual(replay(rings,tolerance),ambiguous)
      else checkCost(replay(rings,tolerance),cost)
    }
    // Reordering keeps orientation. Reversing the last ring changes it.
    const flipped = rows.with(-1,{closed:true,vertices:rows.at(-1).vertices.toReversed()})
    assert.equal(replay(flipped,first).status,'refused')
  })
}

test('the original cumulative budget separates the two manual outputs', async () => {
  // All five square rotations can change independently at 1e-7. Count
  // equal-price correspondences separately when comparing all 32 costs.
  let costs = [low,low+gap]
  for (let i=0; i<4; i++) costs = costs.flatMap(c => [c,c+208n*(D/3225n)])
  assert.deepEqual(prices(cheap,limit),costs.sort((x,y) => Number(x-y)))
  assert.deepEqual(prices(witness,limit),[higher])
  assert.equal((await verifyPlanarContourApproximation(input,reorder(cheap))).status,'refused')
})

for (const swapped of [false,true]) {
  test(`public cumulative solution at 1e-7 with reordered readback (swapped=${swapped})`, async () => {
    const request = swapped ? {...input,contours:reorder(input.contours)} : input
    const options = {budget:'cumulative'}
    const selected = await computePlanarContourApproximation(request,options)
    assert.equal(selected.status,'verified_checked',selected.reason)
    // Different allocations can attain the same optimal price.
    assert.deepEqual(prices(selected.contours,limit),[higher])
    const changed = reorder(selected.contours)
    const opened = await verifyPlanarContourApproximation(request,changed,options)
    for (const proof of [selected,opened]) {
      checkCost(proof,higher)
      assert.equal(proof.budget,'cumulative')
      assert.equal(proof.tolerance,tolerance)
    }
    for (const key of ['maxDistanceUpper','symmetricDifferenceUpper'])
      assert.deepEqual(opened[key],selected[key])
  })
}

// Independent of SDK motion and replay. A convex quad stays strictly convex
// iff each turn A*s²+B*s*t+C*t² stays positive for s,t >= 0, s+t = 1.
function localPrices(p) {
  const bracket = x => {
    const lo = x - (x%D+D)%D
    return lo === x ? [lo] : [lo,lo+D]
  }
  const turn = (row,i) => {
    const [x,y] = row[i], [u,v] = row[(i+1)%4], [w,z] = row[(i+2)%4]
    return (u-x)*(z-y)-(v-y)*(w-x)
  }
  let rows = [[]]
  for (const [x,y] of p) rows = rows.flatMap(row =>
    bracket(x).flatMap(u => bracket(y).map(v => [...row,[u,v]])))
  const prices = new Map()
  for (const q of rows) {
    const mid = q.map(([x,y],i) => [x+p[i][0],y+p[i][1]])
    if (!q.every((_,i) => {
      const a = turn(p,i), c = turn(q,i), b = turn(mid,i)-a-c
      return a > 0n && c > 0n && (b >= 0n || b*b < 4n*a*c)
    })) continue
    // Strict convexity and positive winding fix the cycle given its corners.
    const keys = q.map(v => v.join(',')).sort()
    const key = keys.join('|')
    if (!prices.has(key)) prices.set(key,{keys,costs:[]})
    prices.get(key).costs.push(q.reduce((s,[x,y],i) => s+abs(x-p[i][0])+abs(y-p[i][1]),0n))
  }
  return [...prices.values()].map(({keys,costs}) => ({keys,costs:costs.sort((x,y) => Number(x-y))}))
}

test('the next double admitting the far square rotation leaves no unique allocation', async () => {
  // The exact x intervals are strictly ordered. Even their closed brackets
  // can only touch. Thus changing a local rotation cannot collide before
  // t=1, and at t=1 the geometry is unchanged. A unique replay must use
  // the cheapest rotation of every ring.
  for (let i=1; i<exact.length; i++) {
    const hi = exact[i-1].map(p => p[0]).reduce((x,y) => x > y ? x : y)
    const lo = exact[i].map(p => p[0]).reduce((x,y) => x < y ? x : y)
    assert.ok(0n < hi && hi < lo && (hi+D-1n)/D <= lo/D)
  }
  const choices = exact.map(localPrices)
  assert.deepEqual(choices.at(-1).map(c => c.costs),[[236n*(D/65n),238n*(D/65n)]])

  // Relax separation to disjoint neighboring corners. This retains every
  // globally feasible geometry. Combine the five independent sets of costs.
  const pieces = [[0,5],[5,10],[10,13],[13,14],[14,15]].map(([start,end]) => {
    const sums = new Set()
    function extend(i,previous,sum) {
      if (i === end) return sums.add(sum)
      for (const {keys,costs} of choices[i]) {
        if (!keys.some(k => previous.includes(k))) extend(i+1,keys,sum+costs[0])
      }
    }
    extend(start,[],0n)
    return [...sums].sort((x,y) => Number(x-y))
  })
  let totals = new Set([pieces.reduce((sum,row) => sum+row[0],0n)])
  for (const row of pieces) {
    const next = new Set()
    for (const sum of totals) for (const cost of row) {
      const total = sum + cost - row[0]
      if (total > higher+gap) break
      next.add(total)
    }
    totals = next
  }
  // Any price <= limit-gap already admits both rotations at 1e-7.
  // The sole remaining price also admits both at the upper neighbor.
  assert.deepEqual([...totals].filter(c => c > limit-gap),[higher])
  const [last,second] = adjacent(higher+gap)
  assert.equal(BigInt(second*2**76)*scale >> 76n,higher+gap)
  const solve = t => computePlanarContourApproximation({...input,tolerance:t},{budget:'cumulative'})
  checkCost(await solve(last),higher)
  assert.deepEqual(await solve(second),{status:'refused',reason:'ambiguous-replay'})
})
