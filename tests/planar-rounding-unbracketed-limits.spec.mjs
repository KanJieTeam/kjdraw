import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicBoolean } from '../packages/kjdraw-sdk/src/index.js'
import { checkRoundingTopology } from '../packages/kjdraw-sdk/src/geometry/rounding-topology.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'
import { checkCells } from '../scripts/benchmarks/planar/algebraic-graph-check.mjs'
import { roundingCases } from './planar-rounding-cases.mjs'

// Minimize total world L1 over binary64 endpoints, keeping the exact vertices
// in correspondence, the directed straight edges and all adjacent turn signs.
// The witnesses also preserve separation throughout linear motion. Nonincident
// supporting lines may pass vertices. No local frame, resampling or SDK bracket
// constraint enters this minimum.
const H = 1n << 28n                 // u = 1/H world units
const F = 1n << (1074n - 28n)      // one u in units of Number.MIN_VALUE
const step = 16n                   // world ulp at either large origin, in u
const abs = x => x < 0n ? -x : x
const det = ([x,y],[a,b],[c,d]) => (a-x)*(d-y) - (b-y)*(c-x)
const cost = (p,q) => p.reduce((sum,[x,y],i) => sum + abs(x-q[i][0]) + abs(y-q[i][1]),0n)

// Decode the bits independently so even one lost subnormal tick is visible.
function ticks(x) {
  assert.ok(Number.isFinite(x))
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0,x)
  const bits = view.getBigUint64(0)
  const exponent = (bits >> 52n) & 2047n
  const fraction = bits & ((1n << 52n)-1n)
  const n = exponent ? ((1n << 52n) + fraction) << (exponent-1n) : fraction
  return x < 0 ? -n : n
}

function asDouble(n) {
  const shift = Math.max(0,abs(n).toString(2).length-53)
  const x = Number(n >> BigInt(shift)) * 2**(shift-1074)
  assert.equal(ticks(x),n,'world coordinate must be exactly representable')
  return x
}

// Undo the fixed translation and quarter turn using integers only. Within
// 32u the translated axis stays in a single binade, so *every* possible
// binary64 destination on that axis is a multiple of 16u after translation.
function sourceLoops(graph, origin, rotated) {
  assert.equal(origin*H % step,0n)
  const points = graph.points.map(p => {
    assert.equal(BigInt(p.u),0n)
    assert.equal(BigInt(p.v),0n)
    const convert = value => {
      const n = BigInt(value)*H << BigInt(Math.max(0,graph.exponent))
      const d = BigInt(p.w) << BigInt(Math.max(0,-graph.exponent))
      assert.equal(n % d,0n)
      return n / d
    }
    const x = convert(rotated ? p.y : p.x)
    const y = rotated ? -convert(p.x) : convert(p.y)
    assert.ok(abs(x)-32n >= H*H && abs(x)+32n < 2n*H*H)
    return [x-origin*H,y]
  })
  const loops = graph.loops.map(loop => loop.map(e => points[graph.edges[e].from]))
  assert.equal(points.length,8)
  assert.equal(loops.flat().length,8)
  assert.equal(new Set(loops.flat()).size,8)
  return loops
}

// For fixed x, both required turns are linear in the final heights.
// With x2=0 the positive turn at P3 requires y3>y2. With x5=16 the
// negative turn at P4 requires (H+8)y3 < 8y4+H*y5. When both apply,
// eliminate y3 by adding positive multiples of the two signed turns.
function verticalFloor(x, y, remaining) {
  assert.equal(x[3],0n)
  assert.equal(x[4],-2n*H)
  assert.ok([0n,step].includes(x[2]) && [0n,step].includes(x[5]))
  const left = x[2] === 0n, right = x[5] === step
  if (!left && !right) return 0n
  function margin(heights) {
    const p = i => [x[i],heights[i]]
    const a = left ? det(p(2),p(3),p(4)) : 0n
    const b = right ? -det(p(3),p(4),p(5)) : 0n
    return (H+8n)*a + H*b
  }
  const deficit = -margin(y)
  assert.ok(deficit >= 0n)
  const coefficients = y.map((_,i) => margin(y.map((_,j) => i === j ? 1n : 0n)))
  const rate = coefficients.map(abs).reduce((a,b) => a > b ? a : b)
  assert.ok(rate > 0n)
  // Only the participating heights can improve this margin. If all stay
  // at |y| >= 4u, their binary64 displacements are multiples of 2^-50 u.
  // Otherwise retain the universal subnormal grid, including near zero.
  const coarse = y.every((v,i) => !coefficients[i] || abs(v)-remaining >= 4n)
  const quantum = coarse ? F >> 50n : 1n
  // The margin increases by at most rate times the participating L1 sum.
  // Strict positivity requires the first grid value ABOVE the quotient.
  return (deficit*F / (rate*quantum) + 1n)*quantum
}

function proveTurn(p,k) {
  assert.deepEqual(p,[
    [-5n*H,-6n*H],[-3n*H/2n+k,-6n*H],[k,0n],[0n,-k],
    [-2n*H,-4n*H],[2n*k,4n*k],[H+k,4n*H],[-5n*H,4n*H],
  ])
  assert.ok(det(p[2],p[3],p[4]) > 0n && det(p[3],p[4],p[5]) < 0n)
  const minimum = k === 5n ? 30n*F+1n : 28n*F-(F >> 22n)+(F >> 47n)
  const radius = k === 5n ? 31n : 28n
  assert.ok(minimum < radius*F)
  const y = p.map(v => v[1])
  let best = radius*F, assignments = 0
  // Enumerate the entire horizontal budget, including moves of exact x's.
  // Outside this radius the horizontal cost alone exceeds the witness.
  function visit(x,spent) {
    const remaining = radius-spent
    if (x.length === p.length) {
      ++assignments
      const bound = spent*F + verticalFloor(x,y,remaining)
      if (bound < best) best = bound
      return
    }
    const center = p[x.length][0]
    const first = (center-remaining+step-1n) & -step
    for (let v=first; v<=center+remaining; v+=step)
      visit([...x,v],spent+abs(v-center))
  }
  visit([],0n)
  // Starting at 21u, k=5 permits subsets of {4,6,6,6} costing <=10u.
  // Starting at 22u, k=6 permits subsets of {8,4,4,4} costing <=6u.
  assert.equal(assignments,k === 5n ? 8 : 4)
  assert.equal(best,minimum)
  return minimum
}

function witness(p,k) {
  if (k === 4n) {
    // Four exact half-ulp cuts, each independently costs at least 8u.
    const residues = p.map(([x]) => abs(x)%step).sort()
    assert.deepEqual(residues,[0n,0n,0n,0n,8n,8n,8n,8n])
    const q = p.map(([x,y]) => [(x+x%step)*F,y*F])
    return {q,minimum:32n*F}
  }
  const minimum = proveTurn(p,k)
  const q = p.map(([x,y]) => [((x+8n) & -step)*F,y*F])
  if (k === 5n) {
    q[2] = [0n,-1n]
    q[3][1] = 0n
    q[5][0] = 0n
  } else {
    q[2][0] = step*F
    q[3][1] = -8n*F+(F >> 22n)-(F >> 47n)
  }
  return {q,minimum}
}

function checkControls(source,q,edges,k,minimum) {
  const bad = structuredClone(q)
  if (k === 4n) {
    // Rounding both bottom tips to zero costs the same but merges rings.
    for (const point of bad) if (!point[1] && abs(point[0]) === step*F) point[0] = 0n
    assert.equal(cost(source,bad),minimum)
  } else if (k === 5n) {
    bad[2][1] = 0n
    assert.equal(cost(source,bad),minimum-1n)
    assert.deepEqual(bad[2],bad[3])
  } else {
    bad[3][1] += F >> 50n
    asDouble(bad[3][1])
    assert.equal(cost(source,bad),minimum-(F >> 50n))
    assert.ok(det(bad[3],bad[4],bad[5]) > 0n)
    // A smaller saving is geometrically possible with a non-binary64 y.
    const finer = structuredClone(q)
    finer[3][1] += F >> 73n
    assert.ok(cost(source,finer) < minimum)
    assert.ok(checkReplayMotion(source,finer,edges))
    assert.throws(() => asDouble(finer[3][1]), /exactly representable/)
  }
  assert.equal(checkRoundingTopology(source,bad,edges),k === 6n ? 'turn' : 'vertex-collision')
  assert.equal(checkReplayMotion(source,bad,edges),false)
}

const samples = roundingCases().filter(({label}) =>
  /^(cross\/-?500000000\/4\/(true|false)|turn\/-?500000000\/[56])$/.test(label))
assert.equal(new Set(samples.map(s => s.label)).size,8)
for (const {label,request} of samples) {
  test(`${label} attains its exact world L1 minimum without a bracket restriction`, async () => {
    const [,shift,h,rotation] = label.split('/')
    const origin = BigInt(shift), k = BigInt(h), rotated = rotation === 'true'
    const graph = await computeAlgebraicBoolean(request)
    const contours = request.contours.map(r => r.vertices.map(({point:[x,y],bulge}) => [x,y,bulge]))
    checkCells({operation:request.operation,contours},graph)
    const loops = sourceLoops(graph,origin,rotated)
    assert.deepEqual(loops.map(r => r.length),k === 4n ? [4,4] : [8])
    if (k !== 4n) {
      const start = loops[0].findIndex(([x,y]) => x === -5n*H && y === -6n*H)
      assert.ok(start >= 0)
      loops[0].push(...loops[0].splice(0,start))
    }
    const p = loops.flat(), source = p.map(([x,y]) => [x*F,y*F])
    const edges = loops.flatMap(loop => loop.map((v,i) =>
      ({from:p.indexOf(v),to:p.indexOf(loop[(i+1)%loop.length])})))
    const {q,minimum} = witness(p,k)
    assert.equal(request.tolerance,1e-7)
    assert.ok(minimum > ticks(request.tolerance))
    assert.equal(cost(source,q),minimum)
    assert.equal(checkRoundingTopology(source,q,edges),undefined)
    assert.ok(checkReplayMotion(source,q,edges))
    checkControls(source,q,edges,k,minimum)

    const world = loops.map(loop => ({closed:true,vertices:loop.map(v => {
      const [x,y] = q[p.indexOf(v)]
      const a = asDouble(origin*H*F+x), b = asDouble(y)
      return {point:rotated ? [-b,a,0] : [a,b,0],bulge:0}
    })}))
    // Isolate the SDK bracket rule with the unchanged boundary budget.
    // Every individual displacement fits, but both turn witnesses move
    // an originally exact y and cannot be replayed as bracket assignments.
    assert.ok(source.every((v,i) => cost([v],[q[i]]) <= ticks(request.tolerance)))
    const replay = checkRoundingReplay(graph,world,request.tolerance,'boundary')
    if (k === 4n) assert.equal(replay.status,'verified_checked',replay.reason)
    else assert.deepEqual(replay,{status:'refused',reason:'no-oriented-bracket-match'})
  })
}
