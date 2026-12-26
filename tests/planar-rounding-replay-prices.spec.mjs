import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, createKJDrawSDK,
  exportPlanarContourApproximation, verifyPlanarContourApproximation, verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { roundLinearBoundary } from '../packages/kjdraw-sdk/src/geometry/rounding.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12_000_000, ulp = 2 ** -29, tolerance = 1e-7
const ring = points => ({
  closed: true,
  vertices: points.map(([x,y]) => ({ point: [origin+x*ulp, origin+y*ulp, 0], bulge: 0 })),
})
const shift = (row, x, y) => row.map(([a,b]) => [a+x,b+y])
const rotate = (row, k) => row.slice(k).concat(row.slice(0,k))
const teeth = [], targets = []
for (let i=0; i<13; i++) {
  const tooth = i<6 ? [[6,-4],[-1,1],[-5,4],[2,-1]]
    : i<12 ? [[2,-1],[-3,2],[6,-3]] : [[1,0],[-2,2],[-1,2],[2,0]]
  teeth.push(shift(tooth, 6*i, 5*i))
  targets.push(shift([[0,0],[1,0],[1,1],[0,1]], 6*i, 5*i))
}
teeth.push([[118,78],[124,82],[126,83],[120,79]], [[119,78],[125,82],[127,83],[115,75]])
for (const y of [80,79]) targets.push(shift([[1,0],[2,0],[5,2],[4,2]], 120, y))
const a = [...teeth.flat(), [120,58], [84,45]]
const b = [[-2,-2],[76,63],[116,81],[128,78],[131,80],[119,83],[77,64],[-1,-1]]

// Local integer grid in ulp/D. Intersect each tooth with the two supporting
// lines of its strip of B, independently of the SDK graph and file order.
const D = 13n * 25n * 27n * 43n * 11n
const scale = D << 29n
function cuts(row, i) {
  const level = i<13 ? ([x,y]) => 6*y-5*x : ([x,y]) => x+4*y
  const [lo,hi] = i<13 ? [-2,-1] : [440,451]
  const cut = (p,q,v) => p.map((x,j) => {
    const n = BigInt(q[j]-x) * BigInt(v-level(p)) * D
    const d = BigInt(level(q)-level(p))
    assert.equal(n % d, 0n)
    return BigInt(x)*D + n/d
  })
  const [p,q] = row, r = row.at(-1), s = row.at(-2)
  return [cut(p,q,lo), cut(r,s,lo), cut(r,s,hi), cut(p,q,hi)]
}

// Exhaust all bracketed oriented matches, charging each target ring once.
// Ignoring motion gives a lower bound. Successful replay must attain it.
function prices() {
  const abs = x => x<0n ? -x : x
  const rows = teeth.map(cuts).map(points => targets.flatMap((row, id) =>
    row.flatMap((_, start) => {
      const q = rotate(row, start)
      const gaps = points.flatMap((p,i) => p.map((x,j) => abs(x - BigInt(q[i][j])*D)))
      return gaps.some(x => x>=D) ? [] : [{ id, cost: gaps.reduce((x,y) => x+y) }]
    })))
  // Independent minima reuse ring 13 and price the pair at 68 instead of 76.
  assert.deepEqual(rows.slice(-2).map(row => row.map(({id,cost}) => [id,cost])),
    [[36n,60n],[32n,40n]].map(row => row.map((x,j) => [13+j,x*(D/11n)])))
  const sums = []
  function visit(i, used, sum) {
    if (i === rows.length) return sums.push(sum)
    for (const {id,cost} of rows[i]) {
      if (!(used & (1 << id))) visit(i+1, used | (1 << id), sum+cost)
    }
  }
  visit(0, 0, 0n)
  return sums.sort((x,y) => Number(x-y))
}

const sums = prices()
const [minimum, second] = sums
// Both prices are strictly between adjacent binary64 values in [2^-24,2^-23).
function adjacent(cost) {
  const ticks = (cost << 76n) / scale
  assert.ok(ticks >= 2n**52n && ticks < 2n**53n)
  assert.ok((cost << 76n) % scale > 0n)
  return [Number(ticks) * 2**-76, Number(ticks+1n) * 2**-76]
}
const [below, firstFit] = adjacent(minimum)
const [lastUnique, ambiguous] = adjacent(second)

test('the original cumulative tolerance admits exactly one of 8192 bracketed assignments', () => {
  assert.equal(sums.length, 8192)
  assert.equal(minimum * 1114161492787200n, 111401063n * scale)
  assert.equal(second-minimum, 2n * (D/65n))
  assert.ok(firstFit < tolerance && tolerance < lastUnique)
})

for (const start of [0,46]) {
  test(`15-ring replay retains the same price thresholds with A starting at vertex ${start}`, async () => {
    const graph = await computeAlgebraicBoolean({
      operation: 'intersection', tolerance, contours: [ring(rotate(a,start)), ring(b)],
    })
    assert.equal(graph.points.length, 60)
    assert.equal(graph.loops.length, 15)
    const reordered = targets.toReversed().map((row,i) => rotate(row, 1+i%3))
    for (const rows of [targets,reordered]) {
      const witness = rows.map(ring)
      const replay = (limit, budget='cumulative') => checkRoundingReplay(graph, witness, limit, budget)
      for (const limit of [tolerance, firstFit, lastUnique]) {
        const proof = replay(limit)
        assert.equal(proof.status, 'verified_checked', proof.reason)
        const {n,d} = proof.cumulativeDistanceUpper
        assert.equal(BigInt(n)*scale, minimum*BigInt(d))
      }
      assert.deepEqual(replay(below), { status:'refused', reason:'unverified-replay' })
      const refusal = { status:'refused', reason:'ambiguous-replay' }
      assert.deepEqual(replay(ambiguous), refusal)
      assert.deepEqual(replay(tolerance,'boundary'), refusal)
    }
  })
}

const request = { operation:'intersection', tolerance, contours:[ring(a),ring(b)] }
const units = 'millimeter', schema = 'kjdraw.planar-world-contours.v1'
const bounds = ['cumulativeDistanceUpper','maxDistanceUpper','symmetricDifferenceUpper']

test('the original unfiltered 15-ring candidate remains ambiguous at 1e-7', async () => {
  const graph = await computeAlgebraicBoolean(request)
  const raw = roundLinearBoundary(graph, tolerance, 'cumulative')
  assert.equal(raw.status, 'verified_checked', raw.reason)
  assert.equal(findMatches(raw.contours).length, 2)
  assert.deepEqual(checkRoundingReplay(graph, raw.contours, tolerance, 'cumulative'),
    { status:'refused', reason:'ambiguous-replay' })
  const data = JSON.stringify({ schema, units, contours:raw.contours })
  for (const result of [
    await verifyPlanarContourApproximation(request, raw.contours),
    await verifyPlanarContourApproximationFile(request, data, 'JSON', units),
  ]) {
    assert.equal(result.status, 'refused')
    assert.match(result.reason, /^(ambiguous-replay|readback-mismatch)$/)
  }
})

const abs = x => x < 0n ? -x : x
const sub = ([x,y],[u,v]) => [x-u,y-v]
const exact = teeth.map(cuts)
const p = exact.flat()
const edges = p.map((_,from) => ({ from, to:from%4 === 3 ? from-3 : from+1 }))

// Match the actual output to analytic cuts until a second legal assignment
// proves ambiguity. Only fixed-correspondence motion uses the SDK predicate.
function findMatches(contours) {
  assert.equal(contours.length, exact.length)
  const output = contours.map(row => row.vertices.map(({point}) =>
    point.slice(0,2).map(x => BigInt((x-origin)/ulp)*D)))
  const rows = exact.map(points => output.flatMap((row,id) => row.flatMap((_,k) => {
    const q = rotate(row,k)
    const deltas = points.map((v,j) => sub(q[j],v))
    if (deltas.some(([x,y]) => abs(x) >= D || abs(y) >= D)) return []
    const cost = deltas.reduce((sum,[x,y]) => sum+abs(x)+abs(y), 0n)
    return [{ id, q, cost }]
  })))
  const limit = BigInt(tolerance * 2**76) * scale
  const matches = []
  function visit(i, used, sum, q) {
    if (matches.length === 2 || (sum << 76n) > limit) return
    if (i === rows.length) {
      if (checkReplayMotion(p,q,edges)) matches.push({ sum,q })
      return
    }
    for (const option of rows[i]) {
      const bit = 1 << option.id
      if (!(used & bit)) visit(i+1, used|bit, sum+option.cost, q.concat(option.q))
    }
  }
  visit(0,0,0n,[])
  return matches
}

function checkUniqueBounds(proof) {
  const det = ([x,y],[u,v]) => x*v-y*u
  const matches = findMatches(proof.contours)
  assert.equal(matches.length, 1)
  const [{ sum,q }] = matches
  const delta = q.map((v,i) => sub(v,p[i]))
  const max = delta.map(([x,y]) => abs(x)+abs(y)).reduce((x,y) => x > y ? x : y)
  let area = 0n
  for (const {from,to} of edges) for (const row of [p,q]) {
    const edge = sub(row[to],row[from])
    area += abs(det(edge,delta[from])) + abs(det(edge,delta[to]))
  }
  for (const [i,[n,d]] of [[sum,scale],[max,scale],[area,4n*scale*scale]].entries()) {
    const bound = proof[bounds[i]]
    assert.ok(BigInt(bound.d) > 0n)
    assert.equal(BigInt(bound.n)*d, n*BigInt(bound.d), bounds[i])
  }
}

function cycles(rows) {
  assert.equal(rows.length, 15)
  return rows.map(({closed,vertices}) => {
    assert.equal(closed, true)
    assert.equal(vertices.length, 4)
    const points = vertices.map(({point,bulge}) => [point,bulge])
    return points.map((_,i) => JSON.stringify(rotate(points,i))).sort()[0]
  }).sort()
}

test('public 15-ring selection stays unique at 1e-7 through KJD, DXF and JSON', async () => {
  const selected = await computePlanarContourApproximation(request)
  assert.equal(selected.status, 'verified_checked', selected.reason)
  const expected = cycles(selected.contours)
  checkUniqueBounds(selected)
  function check(proof) {
    assert.equal(proof.status, 'verified_checked', proof.reason)
    assert.equal(proof.tolerance, 1e-7)
    assert.equal(proof.budget, 'cumulative')
    assert.deepEqual(cycles(proof.contours), expected)
    for (const key of bounds) assert.deepEqual(proof[key], selected[key])
  }
  check(selected)
  const sdk = createKJDrawSDK()
  const file = await exportPlanarContourApproximation(request, 'KJD', units)
  assert.equal(file.status, 'verified_checked', file.reason)
  check(file.geometry)
  let data = file.data
  for (const format of ['KJD','DXF','JSON']) {
    const proof = await verifyPlanarContourApproximationFile(request, data, format, units)
    check(proof)
    assert.ok(proof.checksPassed.includes('file-readback'))
    if (format === 'JSON') {
      assert.deepEqual(cycles(JSON.parse(data).contours), expected)
      continue
    }
    const doc = await sdk.readDocument(data, { format })
    const rows = doc.listEntities().map(e => e.payload)
    assert.deepEqual(cycles(rows), expected)
    if (format === 'KJD') data = await sdk.writeDocument(doc, { format:'DXF', version:'2018' })
    else {
      const contours = rows.toReversed().map(({closed,vertices}) => ({
        closed, vertices:rotate(vertices,1).map(({point,bulge}) => ({point,bulge})),
      }))
      data = JSON.stringify({ schema, units, contours })
    }
  }
})
