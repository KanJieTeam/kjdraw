import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'

const units = 'meter'
const unit = 1n << 56n
const ticks = value => BigInt(value * 2 ** 56)

function makeRequest(teeth, reversed, operation = 'intersection', n) {
  const comb = [[1, -1]]
  for (let i = 0; i < teeth; ++i) {
    const left = 1 + i / 4, right = left + 1 / 8
    if (i > 0) comb.push([left, -0.5])
    comb.push([i === 0 ? 1 + 2 ** -52 : left, 15], [right, 15])
    comb.push([right, i === teeth - 1 ? -1 : -0.5])
  }
  const clip = [[0, 0], [2.5, 0], [2.5, 16], [0, 16]]
  if (n !== undefined) clip.splice(1, 0, [1 + 2 ** -n, 0])
  const rows = reversed ? [clip.toReversed(), comb.toReversed()] : [comb, clip]
  const contours = rows.map(points => ({
    closed: true,
    vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
  }))
  return { operation, tolerance: 1e-7, contours }
}

const outer = points => ({ hole: false, points })

function expectedRings(teeth) {
  // At y = 0 the first sloping edge has advanced 1/16 of 2^-52, exactly one tick.
  return Array.from({ length: teeth }, (_, i) => {
    const left = unit + BigInt(i) * unit / 4n, right = left + unit / 8n
    return outer([
      [i === 0 ? left + 1n : left, 0n], [right, 0n],
      [right, 15n * unit], [i === 0 ? left + 16n : left, 15n * unit],
    ])
  })
}

function expectedWithClipVertex(operation, n) {
  const [first, second] = expectedRings(2)
  const [a, b] = first.points, [c, d] = second.points
  const source = [unit + (1n << BigInt(56 - n)), 0n]
  // The original clip vertex is on the intersection and difference boundaries,
  // but inside the union. No construction-only vertex belongs to any output.
  if (operation === 'intersection') {
    first.points.splice(1, 0, source)
    return [first, second]
  }
  const base = [unit, -unit], end = [d[0], -unit]
  const notchLeft = [b[0], -unit / 2n], notchRight = [c[0], -unit / 2n]
  if (operation === 'difference') {
    return [outer([base, end, d, c, notchRight, notchLeft, b, source, a])]
  }
  const right = 5n * unit / 2n, top = 16n * unit
  return [
    outer([[0n, 0n], a, base, end, d, [right, 0n], [right, top], [0n, top]]),
    { hole: true, points: [notchLeft, b, c, notchRight] },
  ]
}

function checkWorld(request, { origin, localContours }, expected, context, requireHoles = true) {
  assert.equal(localContours.length, expected.length, context)
  const ox = ticks(origin[0]), oy = ticks(origin[1])
  const remaining = new Set(expected)
  for (const ring of localContours) {
    assert.equal(ring.closed, true, context)
    const points = ring.vertices.map(({ point: [x, y], bulge }) => {
      assert.equal(bulge, 0, context)
      return [ox + ticks(x), oy + ticks(y)]
    })
    // Each expected ring starts at its lower left vertex. Preserve winding.
    const start = points.reduce((best, [x, y], i) =>
      x < points[best][0] || (x === points[best][0] && y < points[best][1]) ? i : best, 0)
    const [x, y] = points[start]
    const match = expected.find(r => r.points[0][0] === x && r.points[0][1] === y)
    assert.ok(remaining.delete(match), context)
    if (requireHoles || 'hole' in ring) assert.equal(ring.hole, match.hole, context)
    assert.deepEqual(points.slice(start).concat(points.slice(0, start)), match.points, context)
  }

  // Translate only the original vertices, including the supplied collinear one.
  const local = structuredClone(request)
  for (const ring of local.contours) for (const { point } of ring.vertices) {
    for (const axis of [0, 1]) {
      const original = ticks(point[axis])
      point[axis] -= origin[axis]
      assert.equal(ticks(point[axis]) + ticks(origin[axis]), original, context)
    }
  }
  const certificate = certifyPlanarBoolean(local, localContours)
  assert.equal(certificate.status, 'verified_exact', certificate.reason ?? context)
  assert.equal(certificate.symmetricDifferenceAreaBound, 0, context)
}

function checkFrame(request, frame, expected, context) {
  assert.equal(frame.status, 'verified_checked', frame.reason ?? context)
  assert.equal(frame.cumulativeDistanceUpper, 0, context)
  assert.equal(frame.symmetricDifferenceUpper, 0, context)
  checkWorld(request, frame, expected, context)
}

async function checkExchange(request, expected) {
  const original = structuredClone(request)
  checkFrame(original, await computePlanarContourFrame(request), expected, 'compute')
  for (const format of ['JSON', 'KJD', 'DXF']) {
    const file = await exportPlanarContourFrame(request, format, units)
    assert.equal(file.status, 'verified_checked', file.reason ?? format)
    checkFrame(original, file.frame, expected, `${format} export`)
    const decoded = await readPlanarContourFrame(file.data, format, units)
    // KJD and DXF encode holes by winding alone.
    checkWorld(original, decoded, expected, `${format} readback`, format === 'JSON')
    const proof = await verifyPlanarContourFrameFile(request, file.data, format, units)
    checkFrame(original, proof, expected, `${format} verification`)
  }
  assert.deepEqual(request, original)
}

for (const teeth of [2, 5]) for (const reversed of [false, true]) {
  const order = reversed ? 'swapped operands and reversed winding' : 'original order'
  test(`one clip edge retains ${2 * teeth} exact cuts and ${teeth} outer rings (${order})`, async () => {
    await checkExchange(makeRequest(teeth, reversed), expectedRings(teeth))
  })
}

for (const n of [24, 52]) for (const operation of ['intersection', 'union', 'difference']) {
  test(`${operation} preserves the exact boundary with a clip vertex at 1 + 2^-${n}`, async () => {
    await checkExchange(makeRequest(2, false, operation, n), expectedWithClipVertex(operation, n))
  })
}

for (const operation of ['intersection','union','difference']) {
  test(`${operation} retains a true turn next to the first cut without leaking the probe divider`,async () => {
    const request = makeRequest(2,false,operation,52)
    const notch = [[1.0625,-0.125],[1.09375,0]]
    request.contours[1].vertices.splice(2,0,...notch.map(([x,y]) => ({point:[x,y,0],bulge:0})))
    const expected = expectedWithClipVertex(operation,52)
    const points = notch.map(row => row.map(ticks))
    if (operation === 'intersection') expected[0].points.splice(2,0,...points)
    if (operation === 'difference') expected[0].points.splice(7,0,...points.reverse())
    await checkExchange(request,expected)
  })
}

test('a collinear source vertex just beyond the last cut belongs only to the union exterior',async () => {
  for (const operation of ['intersection','union']) {
    const request = makeRequest(2,false,operation,52)
    request.contours[1].vertices[1].point[0] = 1.375+2**-52
    const expected = operation === 'intersection' ? expectedRings(2) : expectedWithClipVertex('union',52)
    if (operation === 'union') expected[0].points.splice(5,0,[ticks(1.375)+16n,0n])
    await checkExchange(request,expected)
  }
})

test('a recovered source subdivision is mandatory in the file even when set equality alone would pass',async () => {
  const request = makeRequest(2,false,'intersection',52)
  request.contours[0].vertices[1].point[0] = 1
  const expected = expectedWithClipVertex('intersection',52)
  expected[0].points[0][0] = unit
  expected[0].points.at(-1)[0] = unit
  await checkExchange(request,expected)
  const file = await exportPlanarContourFrame(request,'JSON',units)
  const parsed = JSON.parse(file.data)
  const ring = parsed.localContours.find(c => c.vertices.length === 5)
  const at = ring.vertices.findIndex(({point}) => ticks(point[0])+ticks(parsed.origin[0]) === unit+16n)
  assert.notEqual(at,-1)
  ring.vertices.splice(at,1)
  const local = structuredClone(request)
  for (const c of local.contours) for (const v of c.vertices) {
    v.point[0] -= parsed.origin[0]
    v.point[1] -= parsed.origin[1]
  }
  assert.equal(certifyPlanarBoolean(local,parsed.localContours).status,'verified_exact')
  assert.deepEqual(await verifyPlanarContourFrameFile(request,JSON.stringify(parsed),'JSON',units),
    {status:'refused',reason:'frame-mismatch'})
})

test('an existing input segment below tolerance cannot disappear in a construction trial',async () => {
  for (const n of [25,52]) {
    const request = makeRequest(2,false,'intersection',n)
    request.contours[1].vertices.splice(2,0,{point:[1+2*2**-n,0,0],bulge:0})
    const copy = structuredClone(request)
    const result = await computePlanarContourFrame(request)
    assert.equal(result.status,'refused')
    for (const format of ['JSON','KJD','DXF']) {
      const file = await exportPlanarContourFrame(request,format,units)
      assert.deepEqual(file,result)
      assert.equal('data' in file,false)
    }
    assert.deepEqual(request,copy)
  }
})
