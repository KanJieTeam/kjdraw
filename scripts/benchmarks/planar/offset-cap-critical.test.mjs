import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-7
const h = 2 ** -30
const H = 2 ** -23

function ring(rows) {
  return { closed: true, vertices: rows.map(([x, y, bulge = 0]) => ({ point: [x, y, 0], bulge })) }
}

function source(k, height, hole) {
  const base = height
    ? [
        [-1, 0],
        [1, 0],
      ]
    : []
  if (!hole) return [ring([...base, [1, height, k], [-1, height]])]
  return [
    ring([
      [-4, 0, 1],
      [4, 0, 1],
    ]),
    ring([...base.reverse(), [-1, height, -k], [1, height]]),
  ]
}

function near(actual, expected, label, relative = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= Math.abs(expected) * relative,
    `${label}: ${actual} vs ${expected}`,
  )
}

// Integrate the circular segment in powers of the signed bulge. For |b| <=
// 0.05 the omitted terms contribute less than 2e-13 relative error.
function segment(half, b) {
  assert.ok(Math.abs(b) <= 0.05)
  const z = b * b
  return 4 * half ** 2 * b * (1 / 3 + z * (1 / 15 - z * (1 / 105 - z / 315)))
}

function check(out, hole, k, height, d) {
  // The base advances to y=d and the apex retreats to y=height+k-d.
  // For d >= height the surviving cap lies entirely above the source chord.
  // With R=(k+1/k)/2, halfChord² = rise * (2(R-d)-rise).
  assert.ok(d >= height)
  const rise = height + k - 2 * d
  const caps = out.contours.filter((c) => c.hole === hole)
  const frames = out.contours.filter((c) => c.hole !== hole)
  assert.ok(out.contours.every((c) => c.closed))
  assert.equal(frames.length, Number(hole), 'outer frame count')
  assert.equal(caps.length, Number(rise > 0), `cap count at rise=${rise}`)
  const frameArea = hole ? Math.PI * (4 + d) ** 2 : 0
  const rounding = 16 * Number.EPSILON
  if (hole) near(frames[0].area, frameArea, 'outer frame area', rounding)
  if (rise <= 0) {
    near(out.area, frameArea, 'filled area after extinction', rounding)
    return
  }

  const half = Math.sqrt(rise * (1 / k - height))
  const bulge = (hole ? -rise : rise) / half
  const area = segment(half, bulge)
  assert.ok(Math.abs(area) > tolerance ** 2 && 2 * half > tolerance, 'writable positive cap')
  const [{ vertices, area: reported }] = caps
  assert.equal(vertices.length, 2, 'one arc and one chord')
  const [left, right] = [...vertices].sort((a, b) => a.point[0] - b.point[0])
  const [arc, line] = hole ? [left, right] : [right, left]
  assert.ok(line.bulge === 0)
  near(reported, area, 'signed cap area')
  near(left.point[0], -half, 'left endpoint')
  near(right.point[0], half, 'right endpoint')
  for (const v of vertices)
    assert.ok(Math.abs(v.point[1] - d) <= 8 * Number.EPSILON, 'chord height')
  near(arc.bulge, bulge, 'signed bulge')
  const width = Math.hypot(right.point[0] - left.point[0], right.point[1] - left.point[1])
  near(segment(width / 2, arc.bulge), area, 'integrated cap area')
  near(out.area, frameArea + area, 'filled area', hole ? rounding : 1e-9)
  return (width / 2) * Math.abs(arc.bulge)
}

function register(name, k, height, firstRise, targets) {
  for (const hole of [false, true]) {
    const label = `offset critical ${name} ${hole ? 'dilate complement' : 'erode'}`
    function route(title, rises) {
      test(`${label} ${title}`, async () => {
        let contours = source(k, height, hole)
        let previous = 0
        let sagitta
        for (const rise of rises) {
          const d = (height + k - rise) / 2
          const step = d - previous
          assert.ok(step > 0)
          // At strict inequalities also check the actual returned arc's inradius.
          if (previous && rise !== 0)
            assert.equal(sagitta > 2 * step, rise > 0, 'clearance of the returned cap')
          const out = await computePlanarContours({
            operation: 'offset',
            contours,
            distance: hole ? step : -step,
            tolerance,
          })
          sagitta = check(out, hole, k, height, d)
          contours = out.contours.map(({ closed, vertices }) => ({ closed, vertices }))
          previous = d
        }
      })
    }
    route('first step', [firstRise])
    for (const [title, rise] of targets) {
      route(`direct ${title}`, [rise])
      route(`two steps ${title}`, [firstRise, rise])
    }
    if (k === 1) route('four steps through extinction', [h, (3 * h) / 4, h / 2, -h / 2])
  }
}

// Raising the chord contributes H to the thickness. At the last depth
// using H/k instead would leave a spurious rise of 2^-25 / 3.
// Choose the intermediate rise so its exact bulge is 3/64.
register('raised arc bulge=3/4', 0.75, H, (12 - 9 * H) / 2 ** 12, [
  ['before extinction', 2 ** -25],
  ['at extinction', 0],
  ['beyond extinction', -(2 ** -25)],
])

register('unit semicircle', 1, 0, h, [
  ['advance h/8', (3 * h) / 4],
  ['advance h/4', h / 2],
  ['at extinction', 0],
  ['advance 3h/4', -h / 2],
  ['advance 2^-22', h - 2 * 2 ** -22],
])
