import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computePlanarContourApproximation, computePlanarContourFrame,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrame,
} from '../packages/kjdraw-sdk/src/index.js'

const bothSides = right => right.concat(right.map(([x, y]) => [0 - x, 0 - y]))
const ring = points => ({
  closed: true, vertices: points.map(([x, y]) => ({ point: [3 * x, 3 * y, 0], bulge: 0 })),
})

// Two interleaved chains of chords of x = k(k+1) + 1 - y²/4.
function request({ k, gaps, notch, extra }) {
  const h = 2 * k
  const chain = start => {
    const points = []
    for (let y = start; y <= h; y += 4) points.push([k * (k + 1) + 1 - y * y / 4, y])
    return points
  }
  const a = bothSides([[0, -h - 1], ...chain(2 - h)])
  const b = bothSides(chain(-h))
  for (const y of gaps) {
    const i = b.findIndex(([x, v]) => x > 0 && v === y)
    const [[x]] = b.splice(i, 1)
    if (notch) a.splice(a.findIndex(([u, v]) => u > 0 && v > y), 0, [x - 5, y])
  }
  if (extra) b.push([k + .5, -h], [k + .75, -h])
  return { operation: 'union', tolerance: 1e-7, contours: [ring(a), ring(b)] }
}

// Independent CCW envelope. Even levels are exposed peaks, odd levels
// are chord crossings. The horizontal caps meet the end edges at x = ±k.
function expectedCycle({ k, gaps, notch, extra }) {
  const h = 2 * k, c = k * (k + 1)
  const right = [[0, -h - 1], [k, -h], [k + 1, -h]]
  for (let y = 1 - h; y < h; y++) {
    right.push([c + (y % 2 ? .25 : 1) - y * y / 4, y])
  }
  right.push([k + 1, h], [k, h])
  const cycle = bothSides(right)
  for (const y of gaps) {
    // Joining y-4 to y+4 moves the outer crossings to y±7/2.
    // The inward notch creates two more crossings at y±1/2.
    const chord = d => [c - 3 - y * y / 4 - y * d / 2, y + d]
    const i = cycle.findIndex(([x, v]) => x > 0 && v === y)
    const inner = notch ? [chord(-.5), chord(.5)] : []
    cycle.splice(i - 3, 7, chord(-3.5), cycle[i - 2], ...inner, cycle[i + 2], chord(3.5))
  }
  if (extra) cycle.splice(2, 0, [k + .5, -h], [k + .75, -h])
  return cycle.map(([x, y]) => [3 * x, 3 * y])
}

// TwoSum checks that adding the origin cannot hide any coordinate drift.
function worldCoordinate(local, offset) {
  const sum = local + offset, part = sum - local
  assert.ok((local - (sum - part)) + (offset - part) === 0)
  return sum === 0 ? 0 : sum
}

function checkCycle({ origin, localContours }, expected) {
  assert.equal(origin[2], 0)
  assert.equal(localContours.length, 1)
  const [loop] = localContours
  assert.equal(loop.closed, true)
  if ('hole' in loop) assert.equal(loop.hole, false)
  assert.equal(loop.vertices.length, expected.length)
  const points = loop.vertices.map(({ point: [x, y, z], bulge }) => {
    assert.equal(z, 0)
    assert.equal(bulge, 0)
    return [worldCoordinate(x, origin[0]), worldCoordinate(y, origin[1])]
  })
  const start = points.findIndex(([x, y]) => x === expected[0][0] && y === expected[0][1])
  assert.notEqual(start, -1)
  assert.deepEqual(points.slice(start).concat(points.slice(0, start)), expected)
}

test('an 88-vertex frame retains all 56 half-ulp crossings after clipping', async () => {
  const base = 5e8, dx = 7 * 2 ** -25, dy = 2 ** -21
  const saw = [[0,0],[112,0],[112,3]], clip = [[-2,-1],[114,-1],[114,2],[-2,2]]
  const cycle = [[0,0],[112,0],[112,2]]
  for (let x = 112; x > 0; x -= 4) {
    saw.push([x-2,1],[x-4,3])
    cycle.push([x-1,2],[x-2,1],[x-3,2])
  }
  cycle.push([0,2])
  const contours = [saw,clip].map(row => ({
    closed: true, vertices: row.map(([x,y]) => ({point:[base+x*dx,-base+y*dy,0],bulge:0})),
  }))
  const input = { operation:'intersection', tolerance:1e-7, contours }
  const expected = cycle.map(([x,y]) => [x*dx,y*dy])
  for (const format of ['JSON','KJD','DXF']) {
    const file = await exportPlanarContourFrame(input, format, 'meter')
    assert.equal(file.status, 'verified_checked', file.reason)
    const frame = await readPlanarContourFrame(file.data, format, 'meter')
    const [ox,oy] = frame.origin
    checkCycle({ ...frame, origin:[ox-base,oy+base,0] },expected)
    // A binary64 world-coordinate detour loses exactly the midpoint cuts.
    const changed = structuredClone(frame)
    let count = 0
    for (const {point} of changed.localContours[0].vertices) {
      const flattened = (ox+point[0])-ox
      if (flattened !== point[0]) count++
      point[0] = flattened
    }
    assert.equal(count,56)
    assert.deepEqual(await verifyPlanarContourFrame(input,changed),{status:'refused',reason:'frame-mismatch'})
  }
})

for (const fixture of [
  { size: 65, k: 8, gaps: [-12, -4, 4], extra: true },
  { size: 96, k: 11, gaps: [] },
  { size: 127, k: 15, gaps: [2], notch: true },
  { size: 128, k: 15, gaps: [] },
]) {
  test(`local frame preserves one directed ${fixture.size}-vertex union in JSON, KJD and DXF`, async () => {
    const input = request(fixture), expected = expectedCycle(fixture)
    assert.ok(input.contours.reduce((n, c) => n + c.vertices.length, 0) <= 64)
    assert.equal(expected.length, fixture.size)
    assert.deepEqual(await computePlanarContourApproximation(input), { status: 'refused', reason: 'graph-budget' })
    const frame = await computePlanarContourFrame(input)
    assert.equal(frame.status, 'verified_checked', frame.reason)
    assert.equal(frame.cumulativeDistanceUpper, 0)
    assert.equal(frame.symmetricDifferenceUpper, 0)
    checkCycle(frame, expected)
    for (const format of ['JSON', 'KJD', 'DXF']) {
      const file = await exportPlanarContourFrame(input, format, 'meter')
      assert.equal(file.status, 'verified_checked', file.reason)
      checkCycle(file.frame, expected)
      checkCycle(await readPlanarContourFrame(file.data, format, 'meter'), expected)
    }
  })
}
