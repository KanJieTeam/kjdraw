import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computePlanarContourApproximation, createKJDrawSDK,
  verifyPlanarContourApproximationFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const origin = 12e6, ulp = 2**-29, tolerance = 1e-7
const single = [[3,-4],[-7,3],[4,-4]], pair = [[4,0],[-4,3],[5,1],[-2,3],[5,2]]
const ring = row => ({ closed:true, vertices:row.map(([x,y]) =>
  ({ point:[origin+x*ulp,origin+y*ulp,0], bulge:0 })) })
const rotate = (row,k) => row.slice(k).concat(row.slice(0,k))
const cycle = row => row.map((_,k) => rotate(row,k).join(';')).sort()[0]
const abs = x => x < 0n ? -x : x
const edges = n => Array.from({length:n}, (_,from) => ({ from, to:from%4 === 3 ? from-3 : from+1 }))
const four = edges(4), eight = edges(8)
const D = 1801800n, scale = D << 29n
const limit = BigInt(tolerance * 2**76) * D >> 47n

// Intersect a tooth with both sides of the strip in units of ulp/D.
function cuts(row,i) {
  const level = ([x,y]) => 2*y-x
  function cut(j,h) {
    const p = row[j], q = row[j+1]
    const n = BigInt(h-level(p))*D, d = BigInt(level(q)-level(p))
    assert.equal(n%d,0n)
    assert.ok(0n < n/d && n/d < D)
    return p.map((x,k) => BigInt(x)*D + BigInt(q[k]-x)*(n/d))
  }
  return [cut(i,1),cut(i,0),cut(i+1,0),cut(i+1,1)]
}

function assignments(source) {
  const valid = [], q = []
  function bracket(x) {
    const lo = x - (x%D+D)%D
    return lo === x ? [lo] : [lo,lo+D]
  }
  function visit(i,cost) {
    if (i === 4) {
      if (checkReplayMotion(source,q,four)) valid.push({ q:q.slice(), cost, key:cycle(q) })
      return
    }
    const [x,y] = source[i]
    for (const u of bracket(x)) for (const v of bracket(y)) {
      // All motions stay in [-2,5] in x. Copies are separated by 20 ulps.
      assert.ok(-2n*D <= u && u <= 5n*D)
      q[i] = [u,v]
      visit(i+1,cost+abs(x-u)+abs(y-v))
    }
  }
  visit(0,0n)
  return valid
}

// Keep both rotations and both ring roles until joint motion has been checked.
function pairPrices() {
  const left = cuts(pair,0), right = cuts(pair,2), source = left.concat(right)
  const first = assignments(left), second = assignments(right), groups = new Map()
  for (const x of first) for (const y of second) {
    if (!checkReplayMotion(source,x.q.concat(y.q),eight)) continue
    const key = [x.key,y.key].sort().join('|'), cost = x.cost+y.cost
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push({ cost, rows:[x.q,y.q] })
  }
  assert.equal(groups.size,132)
  return [...groups.values()].map(group => {
    group.sort((x,y) => Number(x.cost-y.cost))
    const {cost,rows} = group[0]
    assert.equal(cost%100n,0n)
    return { price:cost/100n, rows, gap:group.length > 1 ? group[1].cost-cost : undefined }
  })
}

const singles = assignments(cuts(single,0)).sort((x,y) => Number(x.cost-y.cost))
const pairs = pairPrices()
const prices = [...new Set(pairs.map(p => p.price))].sort((x,y) => Number(x-y))
const gap = D/150n

// A single tooth forces one square with two correspondences. Any total at or
// below limit-gap is ambiguous. Bit k represents a reachable excess of 100*k
// ticks above the cheapest pairs. Ignoring extra pair rotations gives a lower
// bound, which the explicit joint witness must attain with a unique replay.
function lowerBound(s,n) {
  assert.deepEqual(singles.map(x => x.cost), [569n*D/200n,1711n*D/600n])
  assert.equal(singles[0].key,singles[1].key)
  assert.equal(singles[1].cost-singles[0].cost,gap)
  let sums = 1n
  for (let i=0; i<n; i++) {
    let next = 0n
    for (const p of prices) next |= sums << (p-prices[0])
    sums = next
  }
  const base = BigInt(s)*singles[0].cost + 100n*BigInt(n)*prices[0]
  for (let k=(limit-gap-base)/100n+1n; base+100n*k<=limit; k++)
    if ((sums >> k) & 1n) return base+100n*k
  assert.fail('no reachable price in the uniqueness interval')
}

function sample(s,allocation) {
  const a = [], witness = []
  let cost = 0n
  for (let i=0; i<s+allocation.length; i++) {
    const move = row => row.map(([x,y]) => [x+20*i,y+10*i])
    a.push(...move(i<s ? single : pair))
    const entry = i<s ? { rows:[singles[0].q], cost:singles[0].cost } :
      pairs.find(p => p.price === allocation[i-s] && (p.gap === undefined || p.gap >= gap))
    assert.ok(entry)
    cost += i<s ? entry.cost : 100n*entry.price
    for (const row of entry.rows) witness.push(ring(move(row.map(p => p.map(x => Number(x/D))))))
  }
  const far = ([x,y]) => [x+4,y-8]
  a.push(far(a.at(-1)),far(a[0]))
  const k = s+allocation.length
  const b = [[-20,-10],[20*k,10*k],[20*k+1,10*k+1],[-19,-9]]
  return { input:{operation:'intersection', tolerance, contours:[ring(a),ring(b)]}, witness, cost }
}

function checkPrice(proof,cost) {
  assert.equal(proof.status,'verified_checked',proof.reason)
  const {n,d} = proof.cumulativeDistanceUpper
  assert.ok(BigInt(d)>0n)
  assert.equal(BigInt(n)*scale,cost*BigInt(d))
}

const units = 'millimeter'
async function reorderedDXF(sdk,contours) {
  const doc = sdk.createDocument({units})
  await doc.transact('Reorder translated rings', tx => {
    for (const [i,{vertices}] of contours.toReversed().entries()) {
      const moved = rotate(vertices,1+i%3)
      tx.createEntity('LWPOLYLINE',{closed:true,vertices:structuredClone(moved)})
    }
  })
  const kjd = await sdk.writeDocument(doc,{format:'KJD'})
  const reopened = await sdk.readDocument(kjd,{format:'KJD'})
  return sdk.writeDocument(reopened,{format:'DXF',version:'2018'})
}

for (const [s,allocation,expected] of [
  [4,[172527n,196551n,196551n,196551n],96722484n],
  [2,[114221n,114221n,139893n,149903n,149903n,196551n],96721442n],
  [2,[114221n,114221n,114221n,114221n,124449n,134459n,148905n],96721942n],
]) {
  const {input,witness,cost} = sample(s,allocation)
  const checkReorderedFile = s === 4 || allocation.length === 6
  const label = `${s} single teeth and ${allocation.length} translated pairs`
  test(`independent cumulative minimum and ambiguity controls for ${label}`, async () => {
    assert.equal(lowerBound(s,allocation.length),expected)
    assert.equal(cost,expected)
    const graph = await computeAlgebraicBoolean(input)
    assert.equal(graph.points.length,4*witness.length)
    const replay = (t,budget='cumulative') => checkRoundingReplay(graph,witness,t,budget)
    const proof = replay(tolerance)
    checkPrice(proof,cost)
    const below = Number((cost << 47n)/D)*2**-76
    assert.deepEqual(replay(below),{ status:'refused', reason:'unverified-replay' })
    assert.deepEqual(replay(tolerance,'boundary'),{ status:'refused', reason:'ambiguous-replay' })
    if (checkReorderedFile) {
      const sdk = createKJDrawSDK()
      const doc = await sdk.readDocument(await reorderedDXF(sdk,witness),{format:'DXF'})
      const rows = doc.listEntities().map(e => e.payload)
      assert.deepEqual(checkRoundingReplay(graph,rows,tolerance,'cumulative'),proof)
    }
  })

  test(`public cumulative solver attains the minimum for ${label}`, async () => {
    const result = await computePlanarContourApproximation(input,{budget:'cumulative'})
    checkPrice(result,cost)
    assert.equal(result.contours.length,witness.length)
    const graph = await computeAlgebraicBoolean(input)
    checkPrice(checkRoundingReplay(graph,result.contours,tolerance,'cumulative'),cost)
    if (checkReorderedFile) {
      const data = await reorderedDXF(createKJDrawSDK(),result.contours)
      const file = await verifyPlanarContourApproximationFile(input,data,'DXF',units)
      checkPrice(file,cost)
      assert.ok(file.checksPassed.includes('file-readback'))
      for (const key of ['maxDistanceUpper','symmetricDifferenceUpper']) assert.deepEqual(file[key],result[key])
    }
  })
}
