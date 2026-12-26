import assert from 'node:assert/strict'
import test from 'node:test'
import {
  certifyPlanarBoolean, computePlanarContourFrame, computePlanarContours,
} from '../packages/kjdraw-sdk/src/index.js'

const tolerance = 1e-7
const ring = points => ({
  closed: true, vertices: points.map(([x,y]) => ({ point: [x,y,0], bulge: 0 })),
})
const mapX = (rings, f) => rings.map(r => ring(r.vertices.map(({ point: [x,y] }) => [f(x),y])))

function sample(operation, d) {
  const teeth = ring([[1,-1],[1+d,1],[1+2*d,-1],[1+3*d,1],[1+4*d,-1],[5,-16]])
  const clip = ring([[0,0],[3,0],[1,2]])
  // Each sloping edge reaches y=0 at its midpoint. All four cuts lie on
  // the same horizontal edge, with exactly d between consecutive cuts.
  const [a,b,c,e] = [1,3,5,7].map(k => [1+k*d/2,0])
  const left = [1+d,1], right = [1+3*d,1]
  const difference = operation === 'difference'
  const contours = difference ? [clip,teeth] : [teeth,clip]
  const expected = difference
    ? [ring([[0,0],a,left,b,c,right,e,[3,0],[1,2]])]
    : [ring([a,b,left]), ring([c,e,right])]
  return { input: { operation, tolerance, contours }, expected }
}

// The finest cut is one 2^-52 tick from x=1. Add the origin in integers.
const ticks = x => BigInt(x * 2**52)
function cycles(rings, origin = [0,0,0]) {
  assert.equal(origin[2], 0)
  return rings.map(({ closed, vertices }) => {
    assert.equal(closed, true)
    const points = vertices.map(({ point: [x,y,z], bulge }) => {
      assert.equal(z, 0)
      assert.equal(bulge, 0)
      return [ticks(x) + ticks(origin[0]), ticks(y) + ticks(origin[1])].join(',')
    })
    return points.map((_,i) => points.slice(i).concat(points.slice(0,i)).join(';')).sort()[0]
  }).sort()
}

// Only x moves, so every edge/vertex determinant is linear in time.
function signs(rings) {
  const rows = rings.map(r => r.vertices.map(v => v.point.map(ticks)))
  const points = rows.flat()
  return rows.flatMap(row => row.flatMap(([x,y],i) => {
    const [a,b] = row[(i+1)%row.length]
    return points.map(([u,v]) => {
      const det = (a-x)*(v-y) - (b-y)*(u-x)
      return det < 0n ? -1 : det > 0n ? 1 : 0
    })
  }))
}

for (const operation of ['difference','intersection']) for (const n of [50,51]) {
  const d = 2**-n
  const label = `${operation} with four consecutive cuts at spacing 2^-${n}`

  test(`independent native construction for ${label}`, async () => {
    const { input, expected } = sample(operation, d)
    const expand = x => x >= 1 && x <= 1+4*d ? (x-1)/(32*d) : x-1
    const undo = x => 1 + (x >= 0 && x <= 1/8 ? x*32*d : x)
    const moved = { ...input, contours: mapX(input.contours, expand) }
    const target = mapX(expected, expand)
    assert.deepEqual(mapX(moved.contours, undo), input.contours)
    assert.deepEqual(signs([...moved.contours,...target]), signs([...input.contours,...expected]))
    const { contours } = await computePlanarContours(moved)
    assert.deepEqual(cycles(contours), cycles(target))
    assert.equal(certifyPlanarBoolean(moved, contours).status, 'verified_exact')
    const restored = mapX(contours, undo)
    assert.deepEqual(cycles(restored), cycles(expected))
    assert.equal(certifyPlanarBoolean(input, restored).status, 'verified_exact')
  })

  test(`exact public frame for ${label}`, async () => {
    const { input, expected } = sample(operation, d)
    const frame = await computePlanarContourFrame(input)
    assert.equal(frame.status, 'verified_checked', frame.reason)
    assert.equal(frame.tolerance, tolerance)
    assert.equal(frame.cumulativeDistanceUpper, 0)
    assert.equal(frame.symmetricDifferenceUpper, 0)
    assert.deepEqual(cycles(frame.localContours, frame.origin), cycles(expected))
  })

  test(`a sheared ${label} admits a common Y-first motion`, async () => {
    const { input, expected } = sample(operation,d)
    // This linear transform reverses orientation. Derive every directed
    // output cycle from the four analytic midpoints before any SDK call.
    const shear = r => ring(r.vertices.map(({point:[x,y]}) => [x+y,2*x+y]))
    const request = {...input,contours:input.contours.map(shear)}
    const target = expected.map(shear)
    for (const r of target) r.vertices.reverse()
    assert.equal(certifyPlanarBoolean(request,target).status,'verified_exact')
    const frame = await computePlanarContourFrame(request)
    assert.equal(frame.status,'verified_checked',frame.reason)
    assert.equal(frame.cumulativeDistanceUpper,0)
    assert.equal(frame.symmetricDifferenceUpper,0)
    assert.deepEqual(cycles(frame.localContours,frame.origin),cycles(target))
  })
}
