import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicBoolean, computeAlgebraicRegion, createKJDrawSDK, exportPlanarContourApproximation,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourApproximation,
  verifyPlanarContourApproximationFile, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkReplayMotion, checkRoundingReplay } from '../packages/kjdraw-sdk/src/geometry/rounding-replay.js'

const sdk = createKJDrawSDK(), units = 'meter'
const base = 500_000_000, ulp = 2 ** -24, tick = ulp / 4, tolerance = 1e-7
const ring = row => ({
  closed: true, vertices: row.map(([x,y]) => ({ point: [base+x,y,0], bulge: 0 })),
})
const teeth = [[-2-ulp,5]]
for (let i=0; i<29; i++) {
  if (i) teeth.push([2*i-2,2])
  teeth.push([2*i-1,1])
}
teeth.push([56+ulp,5])
const input = { operation:'intersection', tolerance, contours:[
  ring([[-4,0],[58,0],[58,2],[-4,2]]), ring(teeth),
] }

// At y=2 the two end cuts lie a quarter of the way up the sloping edges.
// Start each CCW triangle at its lower tip, then visit the right and left cuts.
const ticks = x => BigInt(x / tick)
const exact = Array.from({ length:29 }, (_,i) => [
  ticks(2*i-1), i===28 ? ticks(55.25)+1n : ticks(2*i),
  i===0 ? ticks(-1.25)-1n : ticks(2*i-2),
])
const rounded = exact.map(row => row.slice())
rounded[0][2]++
rounded[28][1]--

function cycles({ origin = [0,0,0], rows }) {
  const [ox,oy,oz] = origin
  assert.equal(oz, 0)
  return rows.map(({closed,vertices}) => {
    assert.equal(closed, true)
    const start = vertices.findIndex(({point}) => point[1]+oy === 1)
    const points = vertices.slice(start).concat(vertices.slice(0,start))
    assert.deepEqual(points.map(({point,bulge}) => [point[1]+oy,point[2],bulge]),
      [[1,0,0],[2,0,0],[2,0,0]])
    return points.map(({point}) => ticks(ox) + ticks(point[0]) - ticks(base))
  }).sort((a,b) => Number(a[0]-b[0]))
}

// Distinct cuts and tips have distinct x values in this fixture. Each cut
// has one destination and contributes once across both incident triangles.
function price(actual) {
  const seen = new Map()
  let distinct = 0n, repeated = 0n
  for (const [i,row] of exact.entries()) for (const [j,x] of row.entries()) {
    const y = actual[i][j], gap = x<y ? y-x : x-y
    repeated += gap
    if (seen.has(x)) assert.equal(seen.get(x), y)
    else { seen.set(x,y); distinct += gap }
  }
  assert.equal(seen.size, 59)
  return [distinct,repeated]
}

// The lower tips stay fixed and the two end cuts move inward. Each
// shortened top edge loses a triangle of height one, with no overlap.
function checkWorldBounds(actual, cost, ...proofs) {
  let largest = 0n, twiceArea = 0n
  for (const [i,[tip,right,left]] of actual.entries()) {
    const [bottom,hi,lo] = exact[i]
    assert.equal(tip, bottom)
    assert.ok(left >= lo && right <= hi)
    for (const gap of [left-lo,hi-right]) if (gap > largest) largest = gap
    twiceArea += (hi-lo) - (right-left)
  }
  assert.deepEqual([cost,largest,twiceArea], [2n,1n,2n])
  for (const proof of proofs) {
    assert.equal(proof.status, 'verified_checked', proof.reason)
    for (const [key,num,den] of [
      ['cumulativeDistanceUpper',cost,ticks(1)],
      ['maxDistanceUpper',largest,ticks(1)],
      ['symmetricDifferenceUpper',twiceArea,2n*ticks(1)],
    ]) {
      const {n,d} = proof[key]
      assert.ok(BigInt(d) > 0n)
      assert.equal(BigInt(n)*den, num*BigInt(d), key)
    }
  }
}

function reorder(rows) {
  return rows.toReversed().map(({vertices}) => ({
    closed: true,
    vertices: vertices.slice(1).concat(vertices[0]).map(({point,bulge}) => ({ point:[...point],bulge })),
  }))
}

// XOR is an exact region operation only. At y=0 the sloping edge cuts
// x=O+1/2+U/2. Both directed differences below choose the lower bracket.
const O = 800_000_000, U = 2**-23, half = U/2
const polygon = points => ({
  closed: true, vertices: points.map(([x,y]) => ({ point:[O+x,y,0], bulge:0 })),
})
const left = polygon([[-4,0],[0,-4],[4,0]])
const right = polygon([[0,-1],[1+U,-1],[0,1]])
const witness = [
  polygon([[0,0],[-4,0],[0,-4],[4,0],[0.5,0],[1+U,-1],[0,-1]]),
  polygon([[0,0],[0.5,0],[0,1]]),
]

test('the XOR region has one displaced graph ID with two half-ulp occurrences', async () => {
  const graph = await computeAlgebraicRegion({
    operation:'xor', operands:[left,right].map(row => ({ fillRule:'evenodd', contours:[row] })),
  })
  // Work in half-ulps. Adding half to O+0.5 in binary64 loses the cut.
  const source = graph.points.map(({x,y,w}) => [x,y].map(value => {
    const n = BigInt(value) << 24n, d = BigInt(w) << BigInt(-graph.exponent)
    assert.equal(n%d, 0n)
    return n/d
  }))
  const anchor = BigInt(O/half), cut = anchor + BigInt(0.5/half) + 1n
  assert.equal(source.length, 8)
  assert.equal(graph.loops.length, 2)
  assert.equal(checkReplayMotion(source, source, graph.edges), true)
  for (const rows of [witness, reorder(witness)]) {
    const assigned = new Map()
    let distinct = 0n, occurrences = 0n
    for (const loop of graph.loops) {
      const ids = loop.map(e => graph.edges[e].from)
      const {vertices} = rows.find(r => r.vertices.length === ids.length)
      const start = ids.findIndex(id => source[id][0] === anchor && source[id][1] === 0n)
      const first = vertices.findIndex(({point:[x,y]}) => x === O && y === 0)
      assert.ok(start >= 0 && first >= 0)
      for (let i=0; i<ids.length; i++) {
        const id = ids[(start+i)%ids.length]
        const xy = vertices[(first+i)%ids.length].point.slice(0,2).map(v => BigInt(v/half))
        const [x,y] = source[id]
        const cost = x > xy[0] ? x-xy[0] : xy[0]-x
        assert.equal(xy[1], y)
        if (cost) assert.deepEqual([x,y,xy[0]], [cut,0n,cut-1n])
        occurrences += cost
        if (assigned.has(id)) assert.deepEqual(assigned.get(id), xy)
        else { assigned.set(id,xy); distinct += cost }
      }
    }
    assert.equal(assigned.size, 8)
    assert.deepEqual([distinct,occurrences], [1n,2n])
    assert.ok(Number(distinct)*half < tolerance && Number(occurrences)*half > tolerance)
    // Moving the crossing kinks the through edge. Separate difference
    // certificates do not certify the motion of the combined XOR graph.
    assert.equal(checkReplayMotion(source, source.map((_,i) => assigned.get(i)), graph.edges), false)
  }
})

test('each directed difference replays the shared half-ulp cut at the exact threshold', async () => {
  const bound = { n:'1', d:'16777216' }
  for (const [i,contours] of [[left,right],[right,left]].entries()) {
    const request = { operation:'difference', tolerance, contours }
    const graph = await computeAlgebraicBoolean(request)
    for (const budget of ['cumulative','boundary']) {
      const check = proof => {
        assert.equal(proof.status, 'verified_checked', proof.reason)
        assert.deepEqual(proof.cumulativeDistanceUpper, bound)
        assert.deepEqual(proof.maxDistanceUpper, bound)
        // Only the sloped edge sweeps area, with base U/2 and height one.
        assert.deepEqual(proof.symmetricDifferenceUpper, { n:'1', d:'33554432' })
      }
      check(await verifyPlanarContourApproximation(request, [witness[i]], {budget}))
      for (const row of [witness[i],reorder(witness)[1-i]]) {
        const replay = limit => checkRoundingReplay(graph, [row], limit, budget)
        check(replay(tolerance))
        check(replay(half))
        assert.deepEqual(replay(half-2**-77), { status:'refused', reason:'unverified-replay' })
      }
    }
  }
})

async function dxf({origin,rows}) {
  const doc = sdk.createDocument({units})
  await doc.transact('Reorder shared triangles', tx => {
    const block = origin && tx.upsertTableRecord('blockRecords', {
      name:'TRIANGLES', payload:{ basePoint:[0,0,0], entityIds:[] },
    })
    for (const row of reorder(rows)) tx.createEntity('LWPOLYLINE', row, block ? {ownerId:block.id} : {})
    if (block) tx.createEntity('INSERT', {
      blockRecordId:block.id, position:[...origin], scale:[1,1,1], rotation:0,
    })
  })
  return sdk.writeDocument(doc, { format:'DXF', version:'2018' })
}

async function read(data, format, local) {
  if (local) {
    const {origin,localContours} = await readPlanarContourFrame(data, format, units)
    return {origin,rows:localContours}
  }
  if (format === 'JSON') return { rows:JSON.parse(data).contours }
  const doc = await sdk.readDocument(data, {format})
  return { rows:doc.listEntities().map(e => e.payload) }
}

function json({origin,rows}) {
  return JSON.stringify(origin
    ? { schema:'kjdraw.planar-local-contours.v1', units, origin, localContours:reorder(rows) }
    : { schema:'kjdraw.planar-world-contours.v1', units, contours:reorder(rows) })
}

for (const local of [false,true]) {
  test(`59 graph vertices survive 87 reordered occurrences in KJD → DXF → JSON (${local?'frame':'world'})`, async () => {
    const graph = await computeAlgebraicBoolean(input)
    const ids = graph.loops.flatMap(loop => loop.map(e => graph.edges[e].from))
    assert.equal(ids.length, 87)
    assert.equal(new Set(ids).size, 59)
    assert.equal(graph.points.length, 59)
    const save = local ? exportPlanarContourFrame : exportPlanarContourApproximation
    const verify = local ? verifyPlanarContourFrameFile : verifyPlanarContourApproximationFile
    const file = await save(input, 'KJD', units)
    assert.equal(file.status, 'verified_checked', file.reason)
    let data = file.data, decoded
    for (const format of ['KJD','DXF','JSON']) {
      decoded = await read(data, format, local)
      const actual = cycles(decoded)
      assert.deepEqual(actual, local ? exact : rounded)
      const [cost] = price(actual)
      const proof = await verify(input, data, format, units)
      assert.equal(proof.status, 'verified_checked', proof.reason)
      assert.equal(proof.tolerance, tolerance)
      if (local) {
        assert.equal(cost, 0n)
        assert.equal(proof.cumulativeDistanceUpper, 0)
      } else {
        const replay = checkRoundingReplay(graph, decoded.rows, ulp/2, 'cumulative')
        checkWorldBounds(actual, cost, file.geometry, proof, replay)
        assert.deepEqual(checkRoundingReplay(graph, decoded.rows, ulp/2 - 2**-78, 'cumulative'),
          { status:'refused', reason:'unverified-replay' })
      }
      if (format === 'KJD') data = await dxf(decoded)
      if (format === 'DXF') data = json(decoded)
    }

    async function reject(value) {
      const invalid = { status:'refused', reason:local ? 'frame-mismatch' : 'readback-mismatch' }
      const text = await dxf(value)
      const reopened = await read(text, 'DXF', local)
      assert.deepEqual(reopened.origin, value.origin)
      assert.deepEqual(cycles(reopened), cycles(value))
      assert.deepEqual(await verify(input, text, 'DXF', units), invalid)
      assert.deepEqual(await verify(input, json(reopened), 'JSON', units), invalid)
    }
    for (const count of [1,2]) {
      const edited = structuredClone(decoded)
      const ox = edited.origin?.[0] ?? 0
      const copies = edited.rows.flatMap(r => r.vertices).filter(({point}) =>
        ticks(point[0])+ticks(ox) === ticks(base))
      assert.equal(copies.length, 2)
      for (const {point} of copies.slice(0,count)) {
        point[0] += local ? tick : ulp
        if (local) assert.equal(ox+point[0], base) // Flattening hides this edit.
      }
      if (count === 2) {
        assert.deepEqual(price(cycles(edited)), local ? [1n,2n] : [6n,10n])
        // The synchronized world edit still fits the distinct-vertex budget.
        // Its exactly representable source junction forbids any displacement.
        if (!local) assert.ok(6*tick < tolerance && tolerance < 10*tick)
      }
      await reject(edited)
    }
    if (local) {
      const rebased = structuredClone(decoded)
      rebased.origin[0] += ulp
      await reject(rebased)
      for (const {vertices} of rebased.rows) for (const {point} of vertices) point[0] -= ulp
      assert.deepEqual(cycles(rebased), exact)
      await reject(rebased)
    }
  })
}
