import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const step = 2 ** -31
const height = 3 - 2 ** -51
const x = 4.0371746350005693e-17
const k = 0.999999990156617

// Seven-vertex face from the unequal axial pair. Vary only the two ordinates ±y.
function face(d, wallX, tipX, y, small, wide) {
  const h = height - d
  return [
    [6 - d, -h, 0],
    [6 - d, h, 0],
    [wallX, h, -small],
    [tipX, y, -wide],
    [5 + d, 0, -wide],
    [tipX, -y, -small],
    [wallX, -h, 0],
  ]
}

// At (5,0) the normals are (u,v) and (u,-v), u > 0. The determinant
// has the sign of -v = 2ky - (1-k²)(5-x), up to a positive factor.
function checkSigns(y, exact, rounded) {
  const s = 1n << 128n
  const lift = (a) => BigInt(a * Number(s))
  const b = lift(k)
  const det = 2n * b * lift(y) * s - (s * s - b * b) * (5n * s - lift(x))
  assert.equal(Math.sign(Number(det)), exact, 'exact seam turn')
  assert.equal(Math.sign(2 * k * y - (1 - k * k) * (5 - x)), rounded, 'binary64 turn')
}

const reverse = (rows) => rows.map(([u, v], i) => [u, v, -rows.at(i - 1)[2]]).reverse()
const ring = (rows) => ({
  closed: true,
  vertices: rows.map(([u, v, bulge]) => ({ point: [u, v, 0], bulge })),
})

function near(actual, expected, label, eps = 4e-15) {
  assert.ok(Math.abs(actual - expected) <= eps, `${label} got ${actual}, expected ${expected}`)
}

// Independent 512-bit fixed-point reference from the binary64 input.
// For bulge -b use C=(A+B)/2+(1-b²)(dy,-dx)/(4b). Intersect the R+d
// circles with each other and y=h-d. Subtract R'²(theta-sin theta)/2
// per clockwise arc from the chord polygon. Reflex seam tips lie within
// 6e-27 of the axis. All three areas round to the same binary64 value.
const area = 20.227878951030647
for (const [y, exact, rounded, tipY] of [
  [4.921691517e-8, -1, -1, 5.0398145606211395e-5],
  [4.921691521250517e-8, -1, 1, 5.039814560623267e-5],
  [4.921691526e-8, 1, 1, 5.0398145606256443e-5],
]) {
  for (const hole of [false, true]) {
    test(`axial seam ${hole ? 'complement' : 'inset'} y=${y} turn=${exact}/${rounded}`, async () => {
      checkSigns(y, exact, rounded)
      const rows = face(0, -2.999999926999517, x, y, 0.4142135504408793, k)
      const frame = ring([
        [-16, 0, 1],
        [16, 0, 1],
      ])
      const out = await computePlanarContours({
        operation: 'offset',
        contours: hole ? [frame, ring(reverse(rows))] : [ring(rows)],
        distance: hole ? step : -step,
        tolerance: 1e-9,
      })
      assert.equal(out.contours.length, hole ? 2 : 1)
      const body = out.contours.find((c) => c.hole === hole)
      assert.ok(body?.closed)
      const raw = body.vertices.map(({ point: [u, v], bulge }) => [u, v, bulge])
      assert.equal(raw.length, 7, 'three walls and four native arcs')
      const ccw = hole ? reverse(raw) : raw
      const start = ccw.findIndex(([u, v]) => u > 5.5 && v < 0)
      assert.ok(start >= 0, 'lower right corner')
      const actual = ccw.slice(start).concat(ccw.slice(0, start))
      near(actual[3][1] - actual[5][1], 2 * tipY, 'circle intersection separation')
      const expected = face(
        step,
        -2.999925247469764,
        4.233288466963253e-11,
        tipY,
        0.4142013438311173,
        0.999989920421679,
      )
      for (const [i, [u, v, b]] of expected.entries()) {
        near(actual[i][0], u, `vertex ${i} x`)
        near(actual[i][1], v, `vertex ${i} y`)
        near(actual[i][2], b, `vertex ${i} bulge`, b ? 4e-15 : 0)
      }
      const signed = hole ? -area : area
      near(body.area, signed, 'reported area', 3e-14)
      near(measuredArea(body.vertices), signed, 'integrated area', 3e-14)
      near(
        out.area,
        hole ? Math.PI * (16 + step) ** 2 - area : area,
        'filled area',
        hole ? 1e-12 : 3e-14,
      )
    })
  }
}
