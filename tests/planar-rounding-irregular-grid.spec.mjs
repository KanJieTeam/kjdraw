import assert from 'node:assert/strict'
import test from 'node:test'
import { computePlanarContourFrame, exportPlanarContourFrame, verifyPlanarContourFrameFile } from '../packages/kjdraw-sdk/src/index.js'
import { checkFrameCoverage } from '../packages/kjdraw-sdk/src/geometry/rounding-coverage.js'

const tolerance = 1e-7, unit = 1n << 52n
const ticks = x => BigInt(x * 2**52)
function exact(t) {
  const x = Number(t) * 2**-52
  assert.equal(ticks(x), t)
  return x
}
const ring = (row, dx = 0n) => ({
  closed: true,
  vertices: row.map(([x,y]) => ({ point: [exact(dx+x),exact(y),0], bulge: 0 })),
})

for (const n of [20,27]) for (const p of [18,19,23]) {
  test(`${n} unequal notches preserve directed intersections at pitch 4 + 2^-${p}`, async () => {
    const mid = Math.floor(n/2), center = ticks(2*(n-1)), origin = ticks(5e8)+center
    const pitch = 4n*unit + (unit >> BigInt(p)), v = pitch/2n
    const c = i => BigInt(i)*pitch - center + (i < mid ? 0n : unit)
    const h = i => (i < mid ? 1n : 3n) * (unit >> 47n)
    const L = c(0)-v, R = c(n-1)+v
    const a = [[L,-2n*unit],[R,-2n*unit],[R,v-h(n-1)]]
    for (let i=n-1; i>=0; i--) {
      a.push([c(i),-h(i)],[c(i)-v,v-h(i)])
      if (i === mid) a.push([c(i-1)+v,v-h(i-1)])
    }
    const b = [[L-unit,0n],[R+unit,0n],[R+unit,unit],[L-unit,unit]]
    const request = dx => ({ operation: 'intersection', tolerance, contours: [ring(a,dx),ring(b,dx)] })

    // The slopes are ±1 on both sides of each valley. Keep c ± (h+y)
    // in integer ticks until the world origin and local point are combined.
    const expected = Array.from({ length: n+1 }, (_,i) => {
      const left = y => i === 0 ? L : c(i-1)+h(i-1)+y
      const right = y => i === n ? R : c(i)-h(i)-y
      return [[left(0n),0n],[right(0n),0n],[right(unit),unit],[left(unit),unit]]
    })
    assert.equal(checkFrameCoverage(request(0n), expected.map(row => ring(row))), true)

    const frame = await computePlanarContourFrame(request(origin))
    assert.equal(frame.status, 'verified_checked', frame.reason)
    assert.equal(frame.tolerance, tolerance)
    assert.equal(frame.cumulativeDistanceUpper, 0)
    assert.equal(frame.symmetricDifferenceUpper, 0)
    const [ox,oy,oz] = frame.origin
    assert.equal(oz, 0)
    const actual = frame.localContours.map(({closed,hole,vertices}) => {
      assert.equal(closed, true)
      assert.equal(hole ?? false, false)
      assert.equal(vertices.length, 4)
      const row = vertices.map(({point:[x,y,z],bulge}) => {
        assert.equal(z, 0)
        assert.equal(bulge, 0)
        return [ticks(ox)-origin+ticks(x),ticks(oy)+ticks(y)]
      })
      const start = row.findIndex(([,y],i) => y === 0n && row[(i+1)%4][1] === 0n)
      assert.notEqual(start, -1)
      return row.slice(start).concat(row.slice(0,start))
    })
    actual.sort((a,b) => Number(a[0][0]-b[0][0]))
    assert.deepEqual(actual, expected)
  })
}

for (const n of [17,18]) for (const p of [23,24]) {
  test(`alternating gaps 2^-47 and 2^-${p} in ${n} notches retain all DXF components`, async () => {
    const origin = ticks(5e8), half = unit/2n, end = 32n*unit
    const c = i => 3n*BigInt(2*i-n+1)*half + BigInt(i%3-1)*(unit>>20n)
    const h = i => unit >> (i%2 ? BigInt(p) : 47n)
    const a = [[-end,-2n*unit],[end,-2n*unit],[end,unit-h(n-1)]]
    for (let i=n-1; i>=0; i--)
      a.push([c(i)+half,unit-h(i)],[c(i),-h(i)],[c(i)-half,unit-h(i)])
    a.push([-end,unit-h(0)])
    const w = end+unit, b = [[-w,0n],[w,0n],[w,2n*unit],[-w,2n*unit]]
    const request = dx => ({operation:'intersection',tolerance,contours:[ring(a,dx),ring(b,dx)]})
    // Slopes ±2 give two bottom cuts exactly h apart. The connecting
    // shoulders are above the clipping line and must stay in the file.
    const expected = Array.from({length:n+1},(_,i) => [
      [i ? c(i-1)+h(i-1)/2n : -end,0n],
      [i < n ? c(i)-h(i)/2n : end,0n],
      i < n ? [c(i)-half,unit-h(i)] : [end,unit-h(n-1)],
      i ? [c(i-1)+half,unit-h(i-1)] : [-end,unit-h(0)],
    ])
    assert.ok(checkFrameCoverage(request(0n),expected.map(r => ring(r))))
    const file = await exportPlanarContourFrame(request(origin),'DXF','millimeter')
    assert.equal(file.status,'verified_checked',file.reason)
    const frame = await verifyPlanarContourFrameFile(request(origin),file.data,'DXF','millimeter')
    assert.equal(frame.status,'verified_checked',frame.reason)
    assert.equal(frame.cumulativeDistanceUpper,0)
    assert.equal(frame.symmetricDifferenceUpper,0)
    const [ox,oy] = frame.origin
    const actual = frame.localContours.map(({vertices}) => {
      const row = vertices.map(({point:[x,y]}) => [ticks(ox)-origin+ticks(x),ticks(oy)+ticks(y)])
      const start = row.findIndex(([,y],j) => y === 0n && row[(j+1)%row.length][1] === 0n)
      assert.notEqual(start,-1)
      return row.slice(start).concat(row.slice(0,start))
    })
    assert.deepEqual(actual.sort((a,b) => Number(a[0][0]-b[0][0])),expected)
  })
}
