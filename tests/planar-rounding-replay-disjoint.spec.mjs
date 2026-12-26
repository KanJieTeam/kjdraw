import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicBoolean } from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2**-29, tolerance = 1e-7
const ring = row => ({ closed:true, vertices:row.map(([x,y]) =>
  ({point:[origin+x*ulp,origin+y*ulp,0],bulge:0})) })
const stroke = [], targets = [], starts = []
for (let i=0; i<14; i++) {
  const move = points => points.map(([x,y]) => [x+20*i,y+10*i])
  starts.push(stroke.length)
  if (i<11) {
    stroke.push(...move([[3,-4],[-7,3],[4,-4]]))
    targets.push(move([[-2,-1],[-1,-1],[-1,0],[-2,0]]))
  } else if (i===11) {
    stroke.push(...move([[8,-2],[1,3],[10,-1]]))
    targets.push(move([[3,1],[4,1],[4,2],[3,2]]))
  } else {
    starts.push(stroke.length+2)
    stroke.push(...move([[4,0],[-4,3],[5,1],[-2,3],[5,2]]))
    targets.push(move([[1,1],[2,1],[3,2],[2,2]]),move([[4,1],[5,2],[4,2],[3,1]]))
  }
}
stroke.push([273,116],[11,-20])
const strip = [[-20,-10],[280,140],[281,141],[-19,-9]]
const input = {operation:'intersection',tolerance,contours:[ring(stroke),ring(strip)]}

// Compute the crossings with 2y-x = 0,1 on an integer grid in ulp/D.
const D = 24n*25n*17n*14n*13n*11n*9n
const level = ([x,y]) => 2*y-x
const abs = x => x<0n ? -x : x
function cut(i,h) {
  const p = stroke[i], q = stroke[i+1]
  const n = BigInt(h-level(p)), d = BigInt(level(q)-level(p))
  assert.ok(n*d>0n && abs(n)<abs(d))
  assert.equal(D%d,0n)
  return p.map((x,j) => BigInt(x)*D+BigInt(q[j]-x)*n*(D/d))
}

test('two independent contacts both contribute to the minimum replay price', async () => {
  const source = starts.map(i => [cut(i,0),cut(i+1,0),cut(i+1,1),cut(i,1)])
  const choices = source.map((p,i) => targets.flatMap((row,j) => row.flatMap((_,k) => {
    const q = row.map((_,h) => row[(h+k)%4].map(x => BigInt(x)*D))
    const gaps = p.flatMap((v,h) => v.map((x,axis) => abs(x-q[h][axis])))
    if (gaps.some(x => x>=D)) return []
    assert.equal(i,j)
    return [{q,cost:gaps.reduce((a,b) => a+b)}]
  })))
  assert.deepEqual(choices.map(c => c.length),[...Array(12).fill(2),2,1,2,1])
  // Each cheap rotation crosses its fixed neighbor at t=1/3. Evaluate
  // exact orientations at three times the interpolated coordinates.
  for (const i of [12,14]) {
    const q = choices[i][1].q.concat(choices[i+1][0].q)
    const at = source[i].concat(source[i+1]).map((p,j) => p.map((x,k) => 2n*x+q[j][k]))
    function side(a,b,c) {
      const [x,y] = at[a], [u,v] = at[b], [s,t] = at[c]
      return (u-x)*(t-y)-(v-y)*(s-x)
    }
    assert.ok(choices[i][1].cost < choices[i][0].cost)
    assert.ok(side(0,1,7)*side(0,1,4)<0n && side(7,4,0)*side(7,4,1)<0n)
  }
  const minimum = choices.reduce((s,row) => s+row[0].cost,0n)
  const gap = D/150n
  for (const [i,row] of choices.slice(0,12).entries())
    assert.equal(row[1].cost-row[0].cost,i===11 ? 2n*D/17n : gap)
  const limit = BigInt(tolerance*2**76)*D
  assert.ok((minimum<<47n) < limit && limit < ((minimum+gap)<<47n))

  const graph = await computeAlgebraicBoolean(input)
  assert.equal(graph.points.length,64)
  const replay = (rows,t,budget='cumulative') => checkRoundingReplay(graph,rows.map(ring),t,budget)
  const proof = replay(targets,tolerance)
  assert.equal(proof.status,'verified_checked',proof.reason)
  const {n,d} = proof.cumulativeDistanceUpper
  assert.equal(BigInt(n)*(D<<29n),BigInt(d)*minimum)
  assert.deepEqual(replay(targets.toReversed(),tolerance),proof)
  assert.equal(replay(targets,53.68*ulp).reason,'unverified-replay')
  assert.equal(replay(targets,53.69*ulp).reason,'ambiguous-replay')
  assert.equal(replay(targets,tolerance,'boundary').reason,'ambiguous-replay')
})
