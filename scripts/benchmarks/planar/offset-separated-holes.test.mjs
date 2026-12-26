import assert from 'node:assert/strict'
import { test } from 'node:test'
import { KJValidationError } from '../../../packages/kjdraw-sdk/src/errors.js'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

const tolerance = 1e-9
const d = 0.1
const x0 = 400000
const offset = (contours) =>
  computePlanarContours({ operation: 'offset', distance: -d, tolerance, contours })
const ring = (points, bulge = 0) => ({
  closed: true,
  vertices: points.map(([x, y]) => ({ point: [x, y, 0], bulge })),
})
const box = (x, y, w, h) => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
]
const diamond = [
  [-1, 0],
  [0.1, -1],
  [1, 0],
  [0.1, 1],
]
const island = ring(diamond, -1 / 8)
const shell = ring(box(x0, -8, 16, 16))
const inner = box(x0 + 1, -5, 14, 10)
const hole = ring(inner.toReversed())

const sub = ([x, y], [u, v]) => [x - u, y - v]
const cross = ([x, y], [u, v]) => x * v - y * u
const distance = (p, q) => Math.hypot(...sub(p, q))

// For bulge -1/8 the center is 63/32 chord lengths to the right.
// Insetting expands the four excluded disks. Take the intersection
// nearest the original vertex and verify both finite clockwise sweeps.
function islandReference() {
  const disks = diamond.map(([x, y], i) => {
    const [u, v] = diamond[(i + 1) % 4]
    const center = [(x + u) / 2 + (63 * (v - y)) / 32, (y + v) / 2 - (63 * (u - x)) / 32]
    return { center, r: (65 * Math.hypot(u - x, v - y)) / 32 + d }
  })
  const tips = diamond.map((p, i) => {
    const a = disks.at(i - 1)
    const b = disks[i]
    const length = distance(a.center, b.center)
    const [u, v] = sub(b.center, a.center).map((x) => x / length)
    const t = (length ** 2 + a.r ** 2 - b.r ** 2) / (2 * length)
    const h = Math.sqrt(a.r ** 2 - t ** 2)
    const [x, y] = a.center
    const roots = [h, -h].map((z) => [x + u * t - v * z, y + v * t + u * z])
    return distance(p, roots[0]) < distance(p, roots[1]) ? roots[0] : roots[1]
  })
  let area = 0
  const vertices = tips.map((p, i) => {
    const q = tips[(i + 1) % 4]
    const { center, r } = disks[i]
    const rays = [diamond[i], p, q, diamond[(i + 1) % 4]].map((t) => sub(t, center))
    for (let j = 1; j < rays.length; j++)
      assert.ok(cross(rays[j - 1], rays[j]) < 0, 'finite arc order')
    const angle = 2 * Math.asin(distance(p, q) / (2 * r))
    area += (cross(p, q) - r * r * (angle - Math.sin(angle))) / 2
    return [...p, -Math.tan(angle / 4)]
  })
  return { vertices, area }
}

// A clockwise rectangular hole grows by four strips and four quarter disks.
function holeReference([[l, bottom], [r], [, top]]) {
  const k = -Math.tan(Math.PI / 8)
  const w = r - l
  const h = top - bottom
  const tips = [
    [l, top + d, 0],
    [r, top + d, k],
    [r + d, top, 0],
    [r + d, bottom, k],
    [r, bottom - d, 0],
    [l, bottom - d, k],
    [l - d, bottom, 0],
    [l - d, top, k],
  ]
  return { vertices: tips, area: -(w * h + 2 * (w + h) * d + Math.PI * d * d) }
}

function farReferences(height = 0) {
  const shellTips = box(x0 + d, -8 + d, 16 - 2 * d, 16 - 2 * d).map((p) => [...p, 0])
  const refs = [{ vertices: shellTips, area: (16 - 2 * d) ** 2 }, holeReference(inner)]
  if (height > 2 * d) {
    const width = 6 - 2 * d
    const h = height - 2 * d
    const vertices = box(x0 + 5 + d, -h / 2, width, h).map((p) => [...p, 0])
    refs.push({ vertices, area: width * h })
  }
  return refs
}

// Integrate the actual SDK geometry about a local origin to avoid
// cancellation at x=400000. The sign checks winding independently of hole.
function integral(vertices) {
  const origin = vertices[0].point
  return vertices.reduce((sum, { point: p, bulge: k }, i) => {
    const q = vertices[(i + 1) % vertices.length].point
    const angle = 4 * Math.atan(k)
    const r = k ? (distance(p, q) * (1 + k * k)) / (4 * k) : 0
    return sum + (cross(sub(p, origin), sub(q, origin)) + r * r * (angle - Math.sin(angle))) / 2
  }, 0)
}

function checkBoundaries(out, refs, areaBudget) {
  const remaining = [...out.contours]
  assert.equal(remaining.length, refs.length)
  const areas = []
  for (const { vertices: tips, area } of refs) {
    const start = (c) => c.vertices.findIndex((v) => distance(v.point, tips[0]) < tolerance)
    const i = remaining.findIndex((c) => start(c) >= 0)
    assert.ok(i >= 0, `missing boundary at ${tips[0]}`)
    const [c] = remaining.splice(i, 1)
    assert.ok(c.closed)
    assert.equal(c.hole, area < 0)
    assert.equal(c.vertices.length, tips.length)
    const first = start(c)
    for (const [j, p] of tips.entries()) {
      const v = c.vertices[(first + j) % tips.length]
      assert.ok(distance(v.point, p) < tolerance, 'offset endpoint')
      assert.ok(
        Math.abs(v.bulge - p[2]) < 1e-12,
        `directed native arc or wall at ${v.point} has bulge ${v.bulge} vs ${p[2]}`,
      )
    }
    const measured = integral(c.vertices)
    assert.ok(measured * area > 0, 'CCW exterior or CW hole')
    const budget = areaBudget(tips)
    assert.ok(Math.abs(measured - area) < budget, `integrated ${measured} vs ${area}`)
    assert.ok(Math.abs(c.area - measured) < 1e-11, 'reported signed ring area')
    areas.push(measured)
  }
  return areas
}

function check(out, refs, farAxis = 0) {
  // Half a ULP on the distant axis times the perimeter. The near
  // island keeps its strict area bound in either orientation.
  checkBoundaries(out, refs, ([tip]) => (tip[farAxis] > x0 ? 64 * 2 ** -35 : 1e-12))
  const net = refs.reduce((sum, ref) => sum + ref.area, 0)
  assert.ok(Math.abs(out.area - net) < (refs.length === 1 ? 1e-12 : 128 * 2 ** -35), 'net area')
}

test('separate insets match the four-arc island and the rectangular frame', async () => {
  check(await offset([island]), [islandReference()])
  check(await offset([shell, hole]), farReferences())
})

// Subtracting a shared bounding-box midpoint would round the island's 0.1.
// The far shell and its hole must stay together in either input order.
const rings = { I: island, S: shell, H: hole }
for (const order of ['ISH', 'IHS', 'SIH', 'SHI', 'HIS', 'HSI']) {
  test(`separated inset retains the far hole, order ${order}`, async () => {
    const out = await offset([...order].map((k) => rings[k]))
    check(out, [islandReference(), ...farReferences()])
    const a = await offset([island])
    const b = await offset([shell, hole])
    assert.ok(Math.abs(out.area - (a.area + b.area)) < 1e-11, 'sum of separate insets')
  })
}

// The depth-two rectangle shrinks with the shell while its parent hole grows.
// A height below 2d leaves no room for an erosion disk.
const grandchild = (height) => box(x0 + 5, -height / 2, 6, height)
for (const height of [4, 1 / 8]) {
  const live = height > 2 * d
  test(`separated inset with a far grandchild that ${live ? 'survives' : 'vanishes'}`, async () => {
    const child = ring(grandchild(height))
    const far = [shell, hole, child]
    const refs = farReferences(height)
    const separate = await offset(far)
    check(separate, refs)
    const near = await offset([island])
    for (const input of [
      [island, ...far],
      [child, hole, shell, island],
      [hole, island, child, shell],
    ]) {
      const out = await offset(input)
      assert.equal(out.contours.filter((c) => !c.hole).length, live ? 3 : 2, 'surviving CCW rings')
      assert.equal(out.contours.filter((c) => c.hole).length, 1, 'parent hole survives')
      check(out, [islandReference(), ...refs])
      assert.ok(Math.abs(out.area - (near.area + separate.area)) < 1e-11, 'sum of separate insets')
    }
  })
}

// Rotate about the world origin. With only the far group rotated, a shared
// y translation is exact on input but can round the near island's output.
const turn = ([x, y, k]) => [-y, x, k]
const rotate = (c) => ({
  closed: true,
  vertices: c.vertices.map(({ point, bulge }) => ({ point: turn(point), bulge })),
})
const rotatedRef = ({ vertices, area }) => ({ vertices: vertices.map(turn), area })
const second = box(x0 + 3, 6, 6, 1)
for (const height of [4, 1 / 8]) {
  const far = [shell, hole, ring(grandchild(height)), ring(second.toReversed())].map(rotate)
  const refs = [...farReferences(height), holeReference(second)].map(rotatedRef)
  for (const both of [false, true]) {
    const near = both ? rotate(island) : island
    const nearRef = both ? rotatedRef(islandReference()) : islandReference()
    const inputs = {
      forward: [near, ...far],
      reverse: [...far.toReversed(), near],
      mixed: [far[3], near, far[2], far[0], far[1]],
    }
    for (const [order, input] of Object.entries(inputs)) {
      test(`90 degrees ${both ? 'both groups' : 'far only'}, two holes, height=${height}, ${order}`, async () => {
        const a = await offset([near])
        const b = await offset(far)
        check(a, [nearRef])
        check(b, refs, 1)
        const out = await offset(input)
        assert.equal(out.contours.filter((c) => c.hole).length, 2, 'both CW holes survive')
        assert.equal(out.contours.filter((c) => !c.hole).length, height > 2 * d ? 3 : 2)
        assert.ok(Math.abs(out.area - (a.area + b.area)) < 1e-11, 'sum of separate insets')
        check(out, [...refs, nearRef], 1)
      })
    }
  }
}

function arcIsland(x, turned) {
  const ref = turned ? rotatedRef(islandReference()) : islandReference()
  const shift = ([u, v, k]) => [x + u, v, k]
  return {
    input: [ring((turned ? diamond.map(turn) : diamond).map(shift), -1 / 8)],
    refs: [{ vertices: ref.vertices.map(shift), area: ref.area }],
  }
}

// Both spacings leave a real gap. At 2.125 the boxes padded by the
// maximum arc sagitta overlap, although the finite arcs do not.
const farPair = [shell, hole, ring(grandchild(4)), ring(second.toReversed())].map(rotate)
const farPairRefs = [...farReferences(4), holeReference(second)].map(rotatedRef)
for (const spacing of [2.125, 2.28125]) {
  for (const turned of [false, true]) {
    const pair = [arcIsland(0, turned), arcIsland(spacing, turned)]
    const near = pair.flatMap((g) => g.input)
    const refs = pair.flatMap((g) => g.refs)
    const label = `two arc islands spacing=${spacing}, turned=${turned}`
    test(`${label}, isolated`, async () => {
      for (const g of pair) check(await offset(g.input), g.refs)
      const out = await offset(near)
      check(out, refs)
      assert.ok(Math.abs(out.area - (refs[0].area + refs[1].area)) < 1e-12)
    })
    for (const reverse of [false, true]) {
      test(`${label}, far holes, reverse=${reverse}`, async () => {
        const a = await offset(near)
        const b = await offset(farPair)
        check(a, refs)
        check(b, farPairRefs, 1)
        const input = [...near, ...farPair]
        const out = await offset(reverse ? input.toReversed() : input)
        check(out, [...refs, ...farPairRefs], 1)
        assert.ok(Math.abs(out.area - (a.area + b.area)) < 1e-11, 'sum of separate insets')
      })
    }
  }
}

// Quarter turns preserve winding at every depth. Turn the arc islands
// before translating in x so the input's 0.1 stays on the local y axis.
const east = { input: [shell, hole, ring(grandchild(4))], refs: farReferences(4) }
const turnTree = ({ input, refs }) => ({ input: input.map(rotate), refs: refs.map(rotatedRef) })
const north = turnTree(east)
const west = turnTree(north)
const flanks = [arcIsland(-x0 - 24, true), arcIsland(x0 + 24, true)]

// Compare each signed integral to its own world-space control. At |x|=400000
// even an isolated island rounds its tips on a 2^-34 grid.
function checkSpread(out, refs) {
  const areas = checkBoundaries(out, refs, (tips) => {
    const [x, y] = tips[0]
    if (Math.max(Math.abs(x), Math.abs(y)) < x0 / 2) return 1e-12
    const perimeterBound = tips.every(([, , k]) => k < 0) ? 8 : 64
    return perimeterBound * 2 ** -35
  })
  assert.ok(Math.abs(out.area - areas.reduce((a, b) => a + b, 0)) < 1e-11, 'signed net area')
  return areas
}

for (const [label, groups] of [
  ['islands on either side of one far tree', [arcIsland(x0 - 8, true), east, flanks[1]]],
  ['opposite trees', [...flanks, east, west]],
  ['three dispersed trees', [...flanks, east, west, north]],
  [
    'three trees around local islands',
    [arcIsland(-4, true), arcIsland(4, true), east, west, north],
  ],
]) {
  const input = groups.flatMap((g) => g.input)
  const refs = groups.flatMap((g) => g.refs)
  for (const reverse of [false, true]) {
    test(`separate insets, ${label}, reverse=${reverse}`, async () => {
      const separate = []
      let net = 0
      for (const g of groups) {
        const solo = await offset(g.input)
        separate.push(...checkSpread(solo, g.refs))
        net += solo.area
      }
      const out = await offset(reverse ? input.toReversed() : input)
      const areas = checkSpread(out, refs)
      for (const [i, area] of areas.entries()) {
        assert.ok(
          Math.abs(area - separate[i]) < 1e-11,
          `signed area at ${refs[i].vertices[0]} is ${area} vs isolated ${separate[i]}`,
        )
      }
      assert.ok(Math.abs(out.area - net) < 1e-11, 'sum of isolated trees and islands')
    })
  }
}

for (const [label, contours] of [
  ['isolated CW arc ring', [ring(diamond.toReversed(), -1 / 8), shell, hole]],
  ['orphan CW rectangle', [island, hole]],
  ['CCW ring nested inside the far shell', [island, shell, ring(inner)]],
  ['CW grandchild inside the far hole', [island, shell, hole, ring(grandchild(4).toReversed())]],
]) {
  test(`separated inset rejects ${label}`, async () => {
    await assert.rejects(offset(contours), (e) => {
      assert.ok(e instanceof KJValidationError)
      assert.equal(e.details?.status, 'refused')
      assert.equal(e.details.code, 'invalid_input')
      assert.match(e.message, /require CCW outer boundaries and CW holes/)
      return true
    })
  })
}

// The full input has midpoint (0, 0). Removing the west square changes
// the midpoint of the remaining disks and can round the first disk's x.
const centers = [0.1, x0]
const radius = 1 - d
const disks = centers.map((x) =>
  ring(
    [
      [x, -1],
      [x, 1],
    ],
    1,
  ),
)
const square = ring(box(-x0 - 1, -1, 2, 2))
const threeRefs = [
  ...centers.map((x) => ({
    vertices: [
      [x, -radius, 1],
      [x, radius, 1],
    ],
    area: Math.PI * radius ** 2,
  })),
  {
    vertices: box(-x0 - radius, -radius, 2 * radius, 2 * radius).map((p) => [...p, 0]),
    area: (2 * radius) ** 2,
  },
]
for (const [label, input] of [
  ['square last', [...disks, square]],
  ['square first', [square, ...disks.toReversed()]],
  ['square between disks', [disks[1], square, disks[0]]],
]) {
  test(`separated inset preserves the two disks at x=0.1 and x=400000, ${label}`, async () => {
    const separate = []
    for (const [i, c] of [...disks, square].entries()) {
      const solo = await offset([c])
      checkSpread(solo, [threeRefs[i]])
      separate.push(solo.area)
    }
    const out = await offset(input)
    const areas = checkSpread(out, threeRefs)
    for (const [i, area] of areas.entries()) {
      assert.ok(Math.abs(area - separate[i]) < 1e-11, 'isolated island area')
    }
    assert.ok(Math.abs(out.area - (2 * Math.PI + 4) * radius ** 2) < 8 * 2 ** -35, 'net area')
  })
}

// Exercise bit 63 with every nesting depth and with an independent arc
// island. Interleave tree members so their source indices are not contiguous.
const islands = Array.from({ length: 61 }, (_, i) => arcIsland(4 * i, false))
const nearRings = islands.flatMap((g) => g.input)
const limitRefs = [...islands.flatMap((g) => g.refs), ...east.refs]
const child = east.input[2]
const full = [...nearRings, ...east.input]
for (const [label, input] of [
  ['grandchild last', full],
  ['reversed', full.toReversed()],
  ['arc island last', [...east.input, ...nearRings]],
  ['hole last', [shell, ...nearRings, child, hole]],
  ['shell last', [hole, ...nearRings, child, shell]],
]) {
  test(`64 input rings retain 63 exteriors and one hole, ${label}`, async () => {
    assert.equal(input.length, 64)
    const out = await offset(input)
    checkSpread(out, limitRefs)
    assert.equal(out.contours.filter((c) => c.hole).length, 1)
    const net = limitRefs.reduce((sum, ref) => sum + ref.area, 0)
    assert.ok(Math.abs(out.area - net) < 128 * 2 ** -35, 'analytic net area')
  })
}

for (const [label, tail] of [
  ['CCW parent hole', [shell, child, ring(inner)]],
  ['CW grandchild', [shell, hole, ring(grandchild(4).toReversed())]],
  ['orphan CW rectangle', [shell, hole, ring(box(-16, -1, 2, 2).toReversed())]],
]) {
  test(`64 input rings reject invalid winding at index 63, ${label}`, async () => {
    const input = [...nearRings, ...tail]
    assert.equal(input.length, 64)
    await assert.rejects(offset(input), (e) => {
      assert.ok(e instanceof KJValidationError)
      assert.equal(e.details?.status, 'refused')
      assert.equal(e.details.code, 'invalid_input')
      assert.match(e.message, /require CCW outer boundaries and CW holes/)
      return true
    })
  })
}

test('65 otherwise disjoint or correctly nested rings exceed the SDK input limit', async () => {
  const input = [...full, ...arcIsland(-8, false).input]
  assert.equal(input.length, 65)
  await assert.rejects(offset(input), (e) => {
    assert.ok(e instanceof KJValidationError)
    assert.match(e.message, /Offset requires 1-64 contours/)
    return true
  })
})
