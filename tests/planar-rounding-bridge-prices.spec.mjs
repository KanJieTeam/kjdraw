import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, verifyPlanarContourApproximation,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, U = 2 ** -29
const rotate = (row,i) => row.slice(i).concat(row.slice(0,i))
const reorder = rows => rows.toReversed().map(({vertices,...rest},i) =>
  ({ ...rest, vertices:rotate(vertices,1+i%3) }))
const small = [[0,0],[1,-1],[1,0],[0,1]]
const square = [[0,0],[1,0],[1,1],[0,1]]
const bridge = [[1,1],[2,1],[6,4],[5,5]]

function sample(n, tolerance) {
  const a = [], rows = []
  const ring = row => ({
    closed:true, vertices:row.map(([x,y]) => ({ point:[origin+x*U,origin+y*U,0], bulge:0 })),
  })
  const shift = (row,i) => row.map(([x,y]) => [x+6*i,y+5*i])
  for (let i=0; i<n; i++) {
    a.push(...shift([[2,-1],[-3,2],[6,-3]],i))
    rows.push(ring(shift(small,i)))
    if (i+1 < n) {
      a.push(...shift([[1,1],[5,5]],i))
      rows.push(ring(shift(bridge,i)))
    }
  }
  // Only the last square can take (1,1) without hitting the next bridge.
  const terminal = rows.with(-1,ring(shift(square,n-1)))
  a.push([6*n,5*n-20],[0,-20])
  const b = [[-2,-2],[6*n-2,5*n-2],[6*n-1,5*n-1],[-1,-1]]
  const input = { operation:'intersection', tolerance, contours:[ring(a),ring(b)] }
  return { input, rows, terminal }
}

// Intersections with 6y-5x = -1, -2 in local ulps, stored as (x,y,denominator).
// The translation (6i,5i) preserves both lines. Enumerate directed starts
// independently of the graph, rejecting offsets outside the open ulp bracket.
const cuts = [[11,2,43],[16,-1,43],[36,5,75],[27,10,75]]
const span = [[59,41,49],[64,37,49],[18,14,3],[41,33,7]]
const D = 43n*75n*49n, scale = D << 29n
function prices(source, row) {
  return row.flatMap((_,i) => {
    const target = rotate(row,i)
    let total = 0n
    for (const [j,[x,y,d]] of source.entries()) {
      const [u,v] = target[j], dx = Math.abs(x-u*d), dy = Math.abs(y-v*d)
      if (dx >= d || dy >= d) return []
      total += BigInt(dx+dy)*(D/BigInt(d))
    }
    return [total]
  }).sort((a,b) => Number(a-b))
}

// Spacing is 2^-76 for the totals and 2^-81 for the largest single move.
function adjacent(price, power = 76) {
  const num = price << BigInt(power), ticks = num/scale
  assert.ok(ticks >= 2n**52n && ticks < 2n**53n && num%scale !== 0n)
  return [Number(ticks)*2**-power,Number(ticks+1n)*2**-power]
}

for (const [n,limit] of [[6,37.875],[8,51.5]]) {
  const tolerance = limit*U
  const {input,rows,terminal} = sample(n,tolerance)
  const label = 'n=' + n + ' at ' + limit + ' ulps'

  test('terminal square has exactly one affordable rotation for ' + label, async () => {
    const unit = D/3225n
    assert.deepEqual(prices(cuts,small),[11998n*unit])
    assert.deepEqual(prices(span,bridge),[458n*(D/147n)])
    const ends = prices(cuts,square)
    assert.deepEqual(ends,[11718n*unit,11926n*unit])
    const prefix = BigInt(n-1)*(11998n*unit + 458n*(D/147n))
    const [low,high] = ends.map(cost => prefix+cost)
    const [below,first] = adjacent(low), [last,above] = adjacent(high)
    assert.ok(first < tolerance && tolerance < last)

    const graph = await computeAlgebraicBoolean(input)
    const replay = (v,t,budget = 'cumulative') => checkRoundingReplay(graph,v,t,budget)
    const denied = { status:'refused', reason:'unverified-replay' }
    const ambiguous = { status:'refused', reason:'ambiguous-replay' }
    assert.deepEqual(replay(rows,tolerance),denied)
    assert.equal(replay(rows,tolerance,'boundary').status,'verified_checked')
    const proof = replay(terminal,tolerance)
    assert.equal(proof.status,'verified_checked',proof.reason)
    const {n:num,d} = proof.cumulativeDistanceUpper
    assert.equal(BigInt(num)*scale,low*BigInt(d))
    assert.deepEqual(proof.maxDistanceUpper,{n:'69',d:String(43n<<29n)})
    // Both terminal assignments fit as soon as the prefix can move (16,-1)/43 to (1,-1).
    const [short,enough] = adjacent(69n*(D/43n),81)
    assert.deepEqual(replay(terminal,short,'boundary'),denied)
    assert.deepEqual(replay(terminal,enough,'boundary'),ambiguous)
    for (const v of [terminal,reorder(terminal)]) {
      assert.deepEqual(replay(v,below),denied)
      for (const t of [first,tolerance,last]) assert.deepEqual(replay(v,t),proof)
      assert.deepEqual(replay(v,above),ambiguous)
      assert.deepEqual(replay(v,tolerance,'boundary'),ambiguous)
    }
  })

  for (const budget of ['cumulative','boundary']) {
    test('public ' + budget + ' solve and reordered readback for ' + label, async () => {
      const selected = await computePlanarContourApproximation(input,{budget})
      assert.equal(selected.status,'verified_checked',selected.reason)
      assert.equal(selected.contours.length,2*n-1)
      const changed = reorder(selected.contours)
      const graph = await computeAlgebraicBoolean(input)
      const replay = checkRoundingReplay(graph,changed,tolerance,budget)
      assert.equal(replay.status,'verified_checked',replay.reason)
      const opened = await verifyPlanarContourApproximation(input,changed,{budget})
      for (const proof of [selected,opened]) {
        assert.equal(proof.status,'verified_checked',proof.reason)
        assert.equal(proof.budget,budget)
        assert.equal(proof.tolerance,tolerance)
        for (const key of ['cumulativeDistanceUpper','maxDistanceUpper','symmetricDifferenceUpper'])
          assert.deepEqual(proof[key],replay[key])
      }
    })
  }
}
