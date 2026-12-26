import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, computePlanarContourApproximation,
  exportPlanarContourFrame, readPlanarContourFrame, verifyPlanarContourFrame, verifyPlanarContourFrameFile,
} from '../packages/kjdraw-sdk/src/index.js'
import { checkFrameCoverage } from '../packages/kjdraw-sdk/src/geometry/rounding-coverage.js'
import { linearFrameTrials } from '../packages/kjdraw-sdk/src/geometry/rounding.js'

const scale = 2 ** 16
const tolerance = 1e-7
const units = 'meter'
const transpose = row => row.map(([x, y]) => [y, x])

// The spine lies below y=0. Only the long teeth reach the other comb.
// A staircase on the last tooth lets successive cells share one corner each.
function comb(teeth, across, stepped) {
  const row = []
  for (let i = 0; i < teeth; i++) {
    const x = 4 * i
    const steps = stepped && i === teeth - 1 ? 5 : 0
    row.push([x, i === 0 ? -8 : -4])
    for (let j = 0; j <= steps; j++) {
      const y = 4 * across - (steps ? 2 : 1) + 2 * j
      row.push([x + 2 * j, y], [x + 2 * j + 2, y])
    }
    row.push([x + 2 * steps + 2, -4])
  }
  const short = stepped ? 2 : 8 - teeth
  if (!short) row.at(-1)[1] = -8
  for (let i = 0; i < short; i++) {
    const x = row.at(-1)[0] + 2
    row.push([x, -4], [x, -2], [x + 2, -2], [x + 2, i === short - 1 ? -8 : -4])
  }
  return row
}

function rectangles(stepped, columns = stepped ? 3 : 4) {
  const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
  const cells = []
  for (let x = 0; x < 4 * columns; x += 4) {
    for (const y of [0, 4, 8, 12]) {
      const w = stepped && x === 8 && y < 12 ? 3 : 2
      const h = stepped && y === 12 && x < 8 ? 3 : 2
      cells.push(box(x, y, w, h))
    }
  }
  if (stepped) for (let i = 1; i <= 5; i++) cells.push(box(8 + 2 * i, 12 + 2 * i, 2, 2))
  return cells
}

// Both segment parameters must be strictly interior. Shared endpoints do not count.
function crossings(a, b) {
  const vertical = row => row.flatMap(([x, y], i) => {
    const [u, v] = row[(i + 1) % row.length]
    return x === u ? [[x, Math.min(y, v), Math.max(y, v)]] : []
  })
  const horizontal = vertical(transpose(b))
  return vertical(a).flatMap(([x, bottom, top]) => horizontal
    .filter(([y, left, right]) => left < x && x < right && bottom < y && y < top)
    .map(([y]) => [x, y]))
}

function directedCycles(rows) {
  return rows.map(row => {
    const first = row.findIndex(([x, y]) => row.every(([u, v]) => x < u || (x === u && y <= v)))
    return row.slice(first).concat(row.slice(0, first)).map(p => p.join(',')).join('|')
  }).sort()
}

function checkWorld({ origin, localContours }, shift, expected, label) {
  const ticks = x => BigInt(x * scale)
  const [dx, dy] = shift.map((offset, i) => ticks(origin[i]) - ticks(offset))
  assert.equal(origin[2], 0, label)
  const actual = localContours.map(row => {
    assert.equal(row.closed, true, label)
    if ('hole' in row) assert.equal(row.hole, false, label)
    return row.vertices.map(({ point: [x, y, z], bulge }) => {
      assert.equal(z, 0, label)
      assert.equal(bulge, 0, label)
      return [dx + ticks(x), dy + ticks(y)]
    })
  })
  assert.deepEqual(directedCycles(actual), expected, label)
}

// Add a redundant source point on the first rectangle and take one
// point off a short tooth outside the intersection. Input size stays 64.
function grid(columns, extra, offset) {
  const a = comb(columns,4,false), b = transpose(comb(4,columns,false))
  const cells = rectangles(false,columns)
  if (extra) {
    b.splice(-2,1)
    a.splice(1,0,[0,1])
    cells[0].push([0,1])
  }
  const shift = [offset,-offset]
  const ring = row => ({ closed:true, vertices:row.map(([x,y]) => ({
    point:[offset+x/scale,-offset+y/scale,0], bulge:0,
  })) })
  assert.equal(a.length+b.length,64)
  return {
    input:{ operation:'intersection',tolerance,contours:[ring(a),ring(b)] },
    output:cells.map(ring), shift, expected:directedCycles(cells),
  }
}

for (const [columns,extra] of [[4,true],[8,false]]) for (const offset of [0,9e8,-9e8]) {
  const count = 16*columns + Number(extra)
  test(`a ${count}-vertex local grid at ${offset} retains every event on disk`, async () => {
    const {input,output,shift,expected} = grid(columns,extra,offset)
    assert.equal(output.flatMap(r => r.vertices).length,count)
    assert.equal(checkFrameCoverage(input,output),true)
    assert.equal(certifyPlanarBoolean(input,output).reason,'edge-budget')
    assert.equal((await computePlanarContourApproximation(input)).reason,'graph-budget')
    for (const format of ['JSON','KJD','DXF']) {
      const file = await exportPlanarContourFrame(input,format,units)
      assert.equal(file.status,'verified_checked',file.reason)
      const frame = await verifyPlanarContourFrameFile(input,file.data,format,units)
      assert.equal(frame.status,'verified_checked',frame.reason)
      assert.equal(frame.tolerance,tolerance)
      assert.equal(frame.cumulativeDistanceUpper,0)
      assert.equal(frame.symmetricDifferenceUpper,0)
      checkWorld(await readPlanarContourFrame(file.data,format,units),shift,expected,format)
    }
  })
}

test('a missing source subdivision may be restored only on the exact native line', async () => {
  const {input,output} = grid(4,true,0)
  const trial = linearFrameTrials(input.contours,output,tolerance,false).next().value
  const simplified = structuredClone(output)
  simplified[0].vertices.pop()
  assert.deepEqual(trial.restore(simplified),output)
  assert.equal(checkFrameCoverage(input,simplified),true)
  const {origin} = await computePlanarContourFrame(input)
  assert.deepEqual(origin,[0,0,0])
  assert.deepEqual(await verifyPlanarContourFrame(input,{origin,localContours:simplified}),
    {status:'refused',reason:'frame-mismatch'})
  simplified[0].vertices[0].point[0] = Number.MIN_VALUE
  assert.deepEqual(trial.restore(simplified),simplified)
})

test('the 129th directed edge prevents frame export before a file is produced', async () => {
  const {input,output} = grid(8,true,0)
  assert.equal(output.flatMap(r => r.vertices).length,129)
  for (const format of ['JSON','KJD','DXF'])
    assert.deepEqual(await exportPlanarContourFrame(input,format,units),
      {status:'refused',reason:'graph-budget'})
})

for (const stepped of [false, true]) for (const offset of [0, 9e8, -9e8]) {
  const count = stepped ? 17 : 16
  test(`orthogonal combs retain ${count} directed intersections at offset ${offset}`, async () => {
    const columns = stepped ? 3 : 4
    const a = comb(columns, 4, stepped)
    const b = transpose(comb(4, columns, stepped))
    const cells = rectangles(stepped)
    const corners = new Set(cells.flat().map(p => p.join(',')))
    const cuts = [...crossings(a, b), ...crossings(b, a)]
    assert.equal(a.length + b.length, 64)
    assert.equal(corners.size, stepped ? 63 : 64)
    assert.equal(new Set(cuts.map(p => p.join(','))).size, stepped ? 35 : 64)
    for (const p of cuts) assert.ok(corners.has(p.join(',')))
    assert.equal(a.length + b.length + cells.flat().length, stepped ? 132 : 128)

    const shift = [offset, -offset]
    const ring = row => ({
      closed: true,
      vertices: row.map(([x, y]) => ({ point: [shift[0] + x / scale, shift[1] + y / scale, 0], bulge: 0 })),
    })
    const input = { operation: 'intersection', tolerance, contours: [ring(a), ring(b)] }
    const output = cells.map(ring)
    const general = certifyPlanarBoolean(input, output)
    if (stepped) {
      assert.equal(general.status, 'unverified')
      assert.equal(general.reason, 'edge-budget')
    } else {
      assert.equal(general.status, 'verified_exact', general.reason)
      assert.equal(general.symmetricDifferenceAreaBound, 0)
    }
    assert.equal(checkFrameCoverage(input, output), true)
    const expected = directedCycles(cells)
    function checkFrame(frame, label) {
      assert.equal(frame.status, 'verified_checked', frame.reason ?? label)
      assert.equal(frame.tolerance, tolerance)
      assert.equal(frame.cumulativeDistanceUpper, 0)
      assert.equal(frame.symmetricDifferenceUpper, 0)
      checkWorld(frame, shift, expected, label)
    }
    checkFrame(await computePlanarContourFrame(input), 'compute')
    for (const format of ['JSON', 'KJD', 'DXF']) {
      const file = await exportPlanarContourFrame(input, format, units)
      assert.equal(file.status, 'verified_checked', file.reason ?? format)
      checkFrame(file.frame, `${format} export`)
      checkWorld(await readPlanarContourFrame(file.data, format, units), shift, expected, `${format} read`)
      checkFrame(await verifyPlanarContourFrameFile(input, file.data, format, units), `${format} verify`)
    }
  })
}
