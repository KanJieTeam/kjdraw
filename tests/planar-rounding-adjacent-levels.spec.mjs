import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, exportPlanarContourFrame,
  readPlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'

const tiny = Number.MIN_VALUE, h = 3 * tiny, w = 1 + 2 ** -52
const tolerance = 1e-7, formats = ['JSON', 'KJD', 'DXF']
const ring = points => ({
  closed: true, vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge: 0 })),
})

function sample(u, {
  swap = false, anchor = 0, direction = 1, step = tiny, extent = 2, fixedEnds = false,
} = {}) {
  const a = [[-2, 0], [w, 0], [1 - w, 2 * u], [-.5, extent]]
  const b = [[0, 0], [.5, 3 * step], [w, 0], [1, -extent], [.5, -extent]]
  const orient = points => ring(points.map(([x, y]) => {
    const offset = fixedEnds && Math.abs(y) === extent ? 0 : anchor
    const level = offset + direction * y
    assert.equal(ticks(level), ticks(offset) + BigInt(direction) * ticks(y))
    return swap ? [level, x] : [x, level]
  }))
  const input = { operation: 'intersection', tolerance, contours: [orient(a), orient(b)] }
  const reversed = swap !== (direction < 0)
  const target = orient(reversed ? b.slice(0, 3) : [b[0], b[2], b[1]])
  return { input, target }
}

// Recover the exact world coordinates in units of 2^-1074 before adding the origin.
const view = new DataView(new ArrayBuffer(8))
function ticks(x) {
  assert.ok(Number.isFinite(x))
  view.setFloat64(0, Math.abs(x))
  const bits = view.getBigUint64(0), exponent = bits >> 52n
  const fraction = bits & ((1n << 52n) - 1n)
  const value = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction
  return x < 0 ? -value : value
}

function checkTriangle({ origin, localContours }, { swap = false, anchor = 0, direction = 1, step = tiny } = {}) {
  assert.equal(origin[2], 0)
  assert.equal(localContours.length, 1)
  const [loop] = localContours
  assert.equal(loop.closed, true)
  if ('hole' in loop) assert.equal(loop.hole, false)
  assert.equal(loop.vertices.length, 3)
  const points = loop.vertices.map(({ point: [x, y, z], bulge }) => {
    assert.equal(z, 0)
    assert.equal(bulge, 0)
    const world = [ticks(x) + ticks(origin[0]), ticks(y) + ticks(origin[1])]
    world[swap ? 0 : 1] -= ticks(anchor)
    return world
  })
  const start = points.findIndex(([x, y]) => x === 0n && y === 0n)
  assert.notEqual(start, -1)
  const a = points[(start + 1) % 3], b = points[(start + 2) % 3]
  const width = (1n << 1074n) + (1n << 1022n), half = 1n << 1073n
  const height = 3n * ticks(step)
  assert.equal(a[0] * b[1] - a[1] * b[0], height * width)
  // The adjacent level 2*u belongs only to the input, even at contact.
  const rise = BigInt(direction) * height
  const apex = swap ? [rise, half] : [half, rise]
  const end = swap ? [0n, width] : [width, 0n]
  assert.deepEqual([a, b], swap !== (direction < 0) ? [apex, end] : [end, apex])
}

function checkFrame(frame, options) {
  assert.equal(frame.status, 'verified_checked', frame.reason)
  assert.equal(frame.tolerance, tolerance)
  assert.equal(frame.cumulativeDistanceUpper, 0)
  assert.equal(frame.symmetricDifferenceUpper, 0)
  checkTriangle(frame, options)
}

async function checkSample(u, options) {
  const { input, target } = sample(u, options)
  const proof = certifyPlanarBoolean(input, [target])
  assert.equal(proof.status, 'verified_exact', proof.reason)
  assert.equal(proof.symmetricDifferenceAreaBound, 0)
  checkFrame(await computePlanarContourFrame(input), options)
}

for (const u of [1e-32, 4 * tiny, h]) for (const swap of [false, true]) {
  test(`adjacent levels preserve the directed triangle at U=${u} (${swap ? 'yx' : 'xy'})`, async () => {
    await checkSample(u, { swap })
  })
}

for (const n of [3, 4]) {
  test(`adjacent subnormal levels expand downwards at U=${n} ticks`, async () => {
    await checkSample(n * tiny, { direction: -1 })
  })
  for (const direction of [1, -1]) {
    test(`nonzero anchor preserves U=${n} steps in direction ${direction}`, async () => {
      // One step is an ulp at the anchor. Both distant levels translate exactly.
      const step = 2 ** -104
      await checkSample(n * step, { anchor: 2 ** -52, step, direction, extent: 1 })
    })
    for (const exponent of [102, 103, 104]) {
      test(`adjacent levels at step 2^-${exponent}, U=${n} steps, direction ${direction}`, async () => {
        const step = 2 ** -exponent
        // At |anchor| = 2^-51 the 2^-104 spacing exists only towards zero.
        // Mirror that case so the apex and both distant levels (anchor ± 2) stay exact.
        const anchor = (exponent === 104 ? -direction : 1) * 2 ** -51
        await checkSample(n * step, { anchor, step, direction, extent: 2 })
      })
    }
  }
}

for (const q of [41, 51]) for (const direction of [1, -1]) for (const swap of [false, true]) {
  for (const n of [4, 3]) {
    const branch = n === 4 ? 'eight-tick offset' : 'shared edge'
    test(`fixed ends at ±2, q=${q}, ${branch}, direction ${direction}, ${swap ? 'yx' : 'xy'}`, async () => {
      // Only the three subnormal levels move. At six ticks the apex is the
      // midpoint of A's slanted edge, so B shares half of that edge.
      const anchor = direction * 2 ** q * tiny
      assert.equal(ticks(anchor), BigInt(direction) << BigInt(q))
      await checkSample(n * tiny, { anchor, direction, swap, fixedEnds: true })
    })
  }
}

for (const u of [4 * tiny, h]) for (const format of formats) {
  test(`${format} preserves the three-tick apex at U=${u}`, async () => {
    const { input } = sample(u)
    const file = await exportPlanarContourFrame(input, format, 'meter')
    assert.equal(file.status, 'verified_checked', file.reason)
    checkFrame(file.frame)
    checkTriangle(await readPlanarContourFrame(file.data, format, 'meter'))
  })
}

test('frame replay rejects a one-tick displacement of the apex', async () => {
  const { input } = sample(4 * tiny)
  const frame = await computePlanarContourFrame(input)
  checkFrame(frame)
  const { origin, localContours } = structuredClone(frame)
  const apex = localContours[0].vertices.find(v => ticks(v.point[1]) + ticks(origin[1]) === 3n)
  apex.point[1] -= tiny
  assert.equal(ticks(apex.point[1]) + ticks(origin[1]), 2n)
  assert.deepEqual(await verifyPlanarContourFrame(input, { origin, localContours }),
    { status: 'refused', reason: 'frame-mismatch' })
})

function gcd(a, b) {
  while (b) [a, b] = [b, a % b]
  return a
}

for (const [n, odd] of [[1, (1n << 53n) + 3n], [2, (5n << 51n) + 3n]]) {
  test(`non-dyadic cut at U=${n} ticks refuses every frame export`, async () => {
    const { input, target } = sample(n * tiny)
    // Intersect B's ray t*P with A's edge from (ax, 0) to (cx, cy).
    const [a, b] = input.contours
    const ax = ticks(a.vertices[1].point[0])
    const [cx, cy] = a.vertices[2].point.map(ticks)
    const [px, py] = b.vertices[1].point.map(ticks)
    const num = ax * cy, den = px * cy + py * (ax - cx)
    assert.ok(0n < num && num < den && num * py < den * cy)
    // Even in 2^-1074 ticks, the reduced x denominator is odd and exceeds one.
    assert.equal(den / gcd(px * num, den), odd)
    assert.equal(certifyPlanarBoolean(input, [target]).status, 'unverified')
    const refused = { status: 'refused', reason: 'inexact-frame' }
    assert.deepEqual(await computePlanarContourFrame(input), refused)
    for (const format of formats) {
      assert.deepEqual(await exportPlanarContourFrame(input, format, 'meter'), refused, format)
    }
  })
}
