import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { measuredArea } from './identities.mjs'

const first = 2 + 2 ** -51
const tolerance = 1e-9
const ring = (rows) => ({
  closed: true,
  vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })),
})

function source(sign) {
  const box = [
    [-8, -5],
    [8, -5],
    [8, 5],
    [-8, 5],
  ]
  const disk = (a, b, k) =>
    ring([
      [a, 0, k],
      [b, 0, k],
    ])
  const disks = [disk(-4, -2, sign), disk(2, 3, sign)]
  return sign < 0 ? [ring(box), ...disks] : [disk(-16, 16, 1), ring(box.reverse()), ...disks]
}

// Reference from the binary64 first writeback (WASM E42725DD), using
// 90-digit Decimal arithmetic, rounded once here. For a clockwise arc
// A->B of bulge -k, C=(A+B)/2+(1-k²)(dy,-dx)/(4k), R=|A-C|.
// Upper main-face arcs in CCW boundary order have vertices
// (wallX,3-2^-51), (x,y), (5,0) at step 0 and bulges
// -0.4142135504408793, -0.999999990156617. The upper corner arc runs
// from (-6,cornerY) to (cornerX,3-2^-51) with bulge -0.41421354811886407.
// Intersect circles of radii R+step with each other and the shifted walls.
// Subtract R'²*(theta-sin(theta))/2 per arc from each chord polygon.
// Reflection in y=0 supplies the lower junctions and the second corner.
const start = {
  step: 0,
  wallX: -2.999999926999517,
  x: 4.0371746350005693e-17,
  y: 4.921691559819999e-8,
  cornerX: -3.000000073000483,
  cornerY: 7.300048299977713e-8,
  body: 20.227878973909707,
  corner: 1.9314165294229613,
}
const cases = [
  {
    step: 2 ** -51,
    wallX: -2.999999896761727,
    x: 8.07434915592294e-17,
    y: 6.960322955006897e-8,
    cornerX: -3.000000103238273,
    cornerY: 1.0323827291997867e-7,
    body: 20.227878973909682,
    corner: 1.9314165294229566,
  },
  {
    step: 2 ** -31,
    wallX: -2.9999252474697635,
    x: 4.233288466963251e-11,
    y: 5.039814560642571e-5,
    cornerX: -3.0000747525302365,
    cornerY: 7.475253023585473e-5,
    body: 20.227878951030647,
    corner: 1.9314165244347092,
  },
  {
    step: 0.0625,
    wallX: -2.1339745962155585,
    x: 0.005681818181818193,
    y: 0.5871823037619937,
    cornerX: -3.8660254037844415,
    cornerY: 0.8660254037844412,
    body: 17.389515153169665,
    corner: 1.4076677028140334,
  },
]

function near(actual, expected, label, eps = 1e-14) {
  assert.ok(Math.abs(actual - expected) <= eps, `${label} got ${actual}, expected ${expected}`)
}

function checkArea(c, area, eps = 2e-14) {
  assert.ok(c.closed)
  assert.equal(c.hole, area < 0, 'ring role')
  near(c.area, area, 'reported area', eps)
  near(measuredArea(c.vertices), area, 'integrated area', eps)
}

// Rotate each CCW walk to its reference start. The optional third field
// gives the x coordinate of the supporting circle for the outgoing arc.
function checkFace(c, area, sites) {
  const rows = c.vertices.map(({ point: [x, y], bulge }, i) => [
    x,
    y,
    c.hole ? -c.vertices.at(i - 1).bulge : bulge,
  ])
  if (c.hole) rows.reverse()
  assert.equal(rows.length, sites.length, 'native boundary spans')
  const distance = ([x, y]) => Math.hypot(x - sites[0][0], y - sites[0][1])
  const startIndex = rows.indexOf(rows.reduce((a, b) => (distance(a) < distance(b) ? a : b)))
  const ordered = rows.slice(startIndex).concat(rows.slice(0, startIndex))
  if (sites.length === 7) {
    near(ordered[3][1] - ordered[5][1], sites[3][1] - sites[5][1], 'circle intersection separation')
  }
  for (const [i, [x, y, cx]] of sites.entries()) {
    const [px, py, k] = ordered[i]
    near(px, x, `junction ${i} x`)
    near(py, y, `junction ${i} y`)
    if (cx === undefined) {
      assert.equal(Math.abs(k), 0, 'straight wall')
    } else {
      const [u, v] = sites[(i + 1) % sites.length]
      const angle = Math.atan2(y * (u - cx) - (x - cx) * v, (x - cx) * (u - cx) + y * v)
      near(k, -Math.tan(angle / 4), `arc ${i} bulge`, 4e-15)
    }
  }
  checkArea(c, area)
  return ordered
}

function check(out, sign, ref) {
  const { step, wallX, x, y, cornerX, cornerY } = ref
  const w = 6 - step
  const h = 3 - 2 ** -51 - step
  const rings = [...out.contours].sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
  assert.equal(out.receipt.backendTolerance, tolerance)
  assert.equal(rings.length, sign > 0 ? 4 : 3, 'one body and two separate corners')
  const frame = sign > 0 ? Math.PI * (16 + first + step) ** 2 : 0
  if (sign > 0) checkArea(rings.shift(), frame, 1e-12)
  const body = checkFace(rings.shift(), -sign * ref.body, [
    [w, -h],
    [w, h],
    [wallX, h, -3],
    [x, y, 2.5],
    [5 + step, 0, 2.5],
    [x, -y, -3],
    [wallX, -h],
  ])
  rings.sort((a, b) => a.vertices[0].point[1] - b.vertices[0].point[1])
  const lower = checkFace(rings[0], -sign * ref.corner, [
    [-w, -h],
    [cornerX, -h, -3],
    [-w, -cornerY],
  ])
  const upper = checkFace(rings[1], -sign * ref.corner, [
    [-w, h],
    [-w, cornerY, -3],
    [cornerX, h],
  ])
  near(body[2][0] - upper[2][0], wallX - cornerX, 'upper wall gap')
  near(body[6][0] - lower[1][0], wallX - cornerX, 'lower wall gap')
  near(upper[1][1] - lower[2][1], 2 * cornerY, 'left wall gap')
  near(out.area, frame - sign * (ref.body + 2 * ref.corner), 'filled area', frame ? 1e-12 : 4e-14)
}

for (const sign of [-1, 1]) {
  for (const ref of cases) {
    const label = sign < 0 ? 'inset' : 'complement'
    test(`axial unequal refeed ${label} step=${ref.step}`, async () => {
      const offset = (contours, d) =>
        computePlanarContours({ operation: 'offset', contours, distance: sign * d, tolerance })
      const out = await offset(source(sign), first)
      check(out, sign, start)
      const feed = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      check(await offset(feed, ref.step), sign, ref)
    })
  }
}

// The wall events use the same 90-digit construction as above. On the
// upper right arc the first writeback gives Cy=1.8401608699575775e-16.
// For radius V=R+step and walls y=h, x=w, the horizontal cut spans
// 2*sqrt(V²-(h-Cy)²). The two right tips are 2*(Cy+sqrt(V²-(w-Cx)²))
// apart by reflection. Before contact check the remaining clearance.
// Areas are per component, with body denoting the rightmost component.
const wallCases = [
  {
    step: 0.25 - 2 ** -24,
    corner: 0.4404546804201525,
    body: 9.751995527410497,
    topGap: 1.1920928870063135e-7,
  },
  {
    step: 0.25 + 2 ** -24,
    corner: 0.4404542646738538,
    body: 5.995851548539392,
    middle: 1.8780696974124615,
    topChord: 0.001619445704190321,
  },
  {
    step: 0.25 - 2 ** -31,
    corner: 0.44045447417098477,
    body: 9.751993253166104,
    topGap: 9.313217244655785e-10,
  },
  {
    step: 0.25 + 2 ** -31,
    corner: 0.4404544709229668,
    body: 5.995852769002719,
    middle: 1.8780702241743454,
    topChord: 0.00014314019472125335,
  },
  {
    step: 0.5 - 2 ** -24,
    corner: 0.0012669747543219345,
    body: 1.9882227722839845,
    middle: 0.4786603371190522,
    topChord: 3.316624394982894,
  },
  {
    step: 0.5 + 2 ** -24,
    corner: 0.0012669541961977447,
    body: 0.9941105759412847,
    middle: 0.4786599209809482,
    topChord: 3.316625185727864,
    rightChord: 0.0016914558667668498,
  },
  {
    step: 0.5 - 2 ** -31,
    corner: 0.0012669645555440923,
    body: 1.9882219683462554,
    middle: 0.4786601306755147,
    topChord: 3.316624787266555,
  },
  {
    step: 0.5 + 2 ** -31,
    corner: 0.0012669643949337471,
    body: 0.994110977842956,
    middle: 0.47866012742443576,
    topChord: 3.31662479344425,
    rightChord: 0.00014950498918391163,
  },
]

function checkClearance([x, y, k], [u, v], [a, b], [c, d], expected) {
  const f = (1 - k * k) / (4 * k)
  const cx = (x + u) / 2 - f * (v - y)
  const cy = (y + v) / 2 + f * (u - x)
  const distance = Math.abs((c - a) * (cy - b) - (d - b) * (cx - a)) / Math.hypot(c - a, d - b)
  const gap = distance - Math.hypot(cx - x, cy - y)
  assert.ok(gap > 0, 'open passage')
  near(gap, expected, 'arc to wall clearance')
}

function checkWallEvents(out, sign, ref) {
  const { step, corner, body, middle = 0, topChord, rightChord } = ref
  const w = 6 - step
  const h = 3 - 2 ** -51 - step
  const rings = [...out.contours]
  assert.equal(out.receipt.backendTolerance, tolerance)
  const frame = sign > 0 ? Math.PI * (16 + first + step) ** 2 : 0
  if (frame) {
    const outer = rings.findIndex((c) => !c.hole)
    assert.ok(outer >= 0, 'outer frame')
    checkArea(rings.splice(outer, 1)[0], frame, 1e-12)
  }
  assert.equal(rings.length, rightChord ? 6 : topChord ? 5 : 3, 'components inside frame')
  const min = (c, axis) => Math.min(...c.vertices.map((v) => v.point[axis]))
  rings.sort((a, b) => min(a, 0) - min(b, 0))
  function pair(area, sites) {
    const [lower, upper] = rings.splice(0, 2).sort((a, b) => min(a, 1) - min(b, 1))
    const reflected = sites.map(([u, v], i) => [u, -v, sites.at(i - 1)[2]]).reverse()
    return [
      checkFace(lower, -sign * area, reflected).reverse(),
      checkFace(upper, -sign * area, sites),
    ]
  }

  // Away from tangency the larger disk meets the walls at displacement
  // sqrt((3+t)²-(3-t)²). The radical axis of the two disks is x=t/11.
  const t = 2 ** -51 + step
  const a = Math.sqrt(12 * t)
  const wallX = -3 + a
  const x = t / 11
  const y = Math.sqrt(t * (60 / 11 + (120 / 121) * t))
  pair(corner, [
    [-w, h],
    [-w, a, -3],
    [-3 - a, h],
  ])
  if (!topChord) {
    const main = checkFace(rings[0], -sign * body, [
      [w, -h],
      [w, h],
      [wallX, h, -3],
      [x, y, 2.5],
      [5 + step, 0, 2.5],
      [x, -y, -3],
      [wallX, -h],
    ])
    checkClearance(main[3], main[4], main[1], main[2], ref.topGap)
    checkClearance(main[4], main[5], main[6], main[0], ref.topGap)
  } else {
    const lo = 2.5 - topChord / 2
    const hi = 2.5 + topChord / 2
    const centers = pair(middle, [
      [lo, h],
      [wallX, h, -3],
      [x, y, 2.5],
    ])
    let tips
    if (rightChord) {
      const ends = pair(body, [
        [w, h],
        [hi, h, 2.5],
        [w, rightChord / 2],
      ])
      near(ends[1][2][1] - ends[0][2][1], rightChord, 'right wall chord')
      tips = ends.map((end) => end[1])
    } else {
      const right = checkFace(rings[0], -sign * body, [
        [w, -h],
        [w, h],
        [hi, h, 2.5],
        [5 + step, 0, 2.5],
        [hi, -h],
      ])
      checkClearance(right[2], right[3], right[0], right[1], 1 - 2 * step)
      checkClearance(right[3], right[4], right[0], right[1], 1 - 2 * step)
      tips = [right[4], right[2]]
    }
    for (const [i, center] of centers.entries()) {
      near(tips[i][0] - center[0][0], topChord, 'horizontal wall chord')
    }
  }
  const total = 2 * (corner + middle) + (rightChord ? 2 : 1) * body
  near(out.area, frame - sign * total, 'filled area', frame ? 1e-12 : 4e-14)
}

for (const sign of [-1, 1]) {
  for (const ref of wallCases) {
    const label = sign < 0 ? 'inset' : 'complement'
    test(`axial unequal wall refeed ${label} step=${ref.step}`, async () => {
      const offset = (contours, d) =>
        computePlanarContours({ operation: 'offset', contours, distance: sign * d, tolerance })
      const out = await offset(source(sign), first)
      check(out, sign, start)
      const feed = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      checkWallEvents(await offset(feed, ref.step), sign, ref)
    })
  }
}

// Same 90-digit intersections and segment integrals as above. The two
// passages have clearance 3.802851974061439e-17 and 9.262069394407396e-16
// respectively, so subtracting a rounded radius can lose the sign.
const openCases = [
  {
    step: 0.25 - 2 ** -51,
    wallX: -1.2679491924311228,
    x: 0.022727272727272676,
    y: 1.1939932305966998,
    cornerX: -4.732050807568878,
    cornerY: 1.7320508075688767,
    body: 9.751993235258684,
    corner: 0.44045447254697734,
  },
  {
    step: 0.25 - 2 ** -50,
    wallX: -1.2679491924311244,
    x: 0.022727272727272638,
    y: 1.1939932305966987,
    cornerX: -4.732050807568876,
    cornerY: 1.7320508075688752,
    body: 9.751993235258702,
    corner: 0.4404544725469789,
  },
]

function checkOpenings(out, step) {
  const main = out.contours.filter((c) => c.vertices.length === 7)
  assert.equal(main.length, 1, 'one connected main face with both passages')
  const [{ vertices, hole }] = main
  const seam = vertices.findIndex(({ point: [x, y] }) => x > 4 && Math.abs(y) < 1)
  assert.ok(seam >= 0, 'right arc junction')
  // Exact power-of-two scaling of all binary64 inputs in these cases.
  const unit = 2n ** 256n
  const fixed = (v) => BigInt(v * Number(unit))
  for (const side of [-1, 1]) {
    // Reflect the lower passage. Walk from the seam towards the wall
    // so both minor arcs A -> B run clockwise from left to right.
    const dir = hole ? side : -side
    const at = (i) => vertices.at((seam + i * dir) % vertices.length)
    const point = (i) => {
      const [x, y] = at(i).point
      return [fixed(x), fixed(side * y)]
    }
    const [x, y] = point(1)
    const [u, v] = point(0)
    const [a, b] = point(2)
    const [c, d] = point(3)
    const k = fixed(side * (dir > 0 ? at(0).bulge : -at(1).bulge))
    assert.ok(k > 0n && k < unit, 'clockwise minor arc')
    // C = (cx,cy)/q in scaled coordinates, without rounding the center.
    const q = 4n * k * unit
    const f = unit * unit - k * k
    const cx = (q * (x + u)) / 2n + f * (v - y)
    const cy = (q * (y + v)) / 2n - f * (u - x)
    const dx = c - a
    const dy = d - b
    const along = (px, py) => (q * px - cx) * dx + (q * py - cy) * dy
    assert.ok(along(a, b) < 0n && along(c, d) > 0n, 'normal meets finite wall')
    assert.ok(along(x, y) < 0n && along(u, v) > 0n, 'normal meets finite arc')

    // Distance to the wall must exceed R + 2*step. Keep both sign
    // checks before squaring, including for the actual writeback (step 0).
    const height = (q * b - cy) * dx - (q * a - cx) * dy
    const length2 = dx * dx + dy * dy
    const radius2 = (q * x - cx) ** 2n + (q * y - cy) ** 2n
    const shift = 2n * fixed(step) * q
    const margin = height ** 2n - length2 * (radius2 + shift ** 2n)
    assert.ok(
      height > 0n && margin > 0n && margin ** 2n > 4n * length2 ** 2n * radius2 * shift ** 2n,
      `${side > 0 ? 'upper' : 'lower'} passage must stay strictly open at step=${step}`,
    )
  }
}

for (const sign of [-1, 1]) {
  for (const ref of openCases) {
    const label = sign < 0 ? 'inset' : 'complement'
    test(`axial unequal open passages ${label} step=${ref.step}`, async () => {
      const offset = (contours, d) =>
        computePlanarContours({ operation: 'offset', contours, distance: sign * d, tolerance })
      const out = await offset(source(sign), first)
      check(out, sign, start)
      checkOpenings(out, ref.step)
      const feed = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      const next = await offset(feed, ref.step)
      check(next, sign, ref)
      checkOpenings(next, 0)
    })
  }
}

// Use the two supports from the actual first writeback. At s = 1/2
// the right extremum is on the shifted wall, but the upper center is
// 1.8401608699575774e-16 above the axis. Its outer wall hit, not the
// extremum, ends the visible span. Reference separation is twice
// Cy + sqrt((R+s)^2 - (6-s-Cx)^2), evaluated with 90 decimal digits.
const finalCuts = [
  [0.5 - 2 ** -54, null],
  [0.5, 7.711912211571538e-16],
  [0.5 + 2 ** -53, 7.300048336780932e-8],
]

for (const sign of [-1, 1]) {
  for (const [step, separation] of finalCuts) {
    test(`axial unequal seam sign=${sign} step=${step}`, async () => {
      const offset = (contours, d) =>
        computePlanarContours({ operation: 'offset', contours, distance: sign * d, tolerance })
      const out = await offset(source(sign), first)
      check(out, sign, start)
      const feed = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
      const next = await offset(feed, step)
      const regions = next.contours.filter((c) => c.hole === sign > 0)
      assert.equal(next.contours.length, regions.length + Number(sign > 0))
      assert.equal(regions.length, separation === null ? 5 : 6)
      const right = regions.flatMap((c) => c.vertices).filter((v) => v.point[0] > 5)
      const tips = right.filter((v) => Math.abs(v.point[1]) < 1e-6)
      if (separation === null) {
        assert.equal(tips.length, 1)
        const wall = right.filter((v) => Math.abs(v.point[1]) > 1)
        assert.equal(wall.length, 2)
        assert.ok(
          wall.every((v) => v.point[0] > tips[0].point[0]),
          'strictly open right passage',
        )
      } else {
        assert.equal(tips.length, 2)
        const [lo, hi] = tips.map((v) => v.point[1]).sort((a, b) => a - b)
        assert.ok(lo < 0 && hi > 0)
        near(hi - lo, separation, 'separation of the two tips', separation * 2e-14)
      }
    })
  }
}
