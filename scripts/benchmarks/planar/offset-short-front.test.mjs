import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { extraMixedContacts } from './offset-chain-audit.mjs'

const tolerance = 1e-7

// Six lobes in two rows and one flat-ended leaf. All eight necks have
// width 30 before the integer similarity transform. The outer three
// circles switch the role of the band and add two nesting levels.
function fixture(length, slant, origin, nested, u, v) {
  const point = (x,y) => [origin+x*u-y*v, -origin+x*v+y*u, 0]
  const contour = rows => {
    const vertices = rows.map(([x,y,bulge]) => ({point:point(x,y),bulge}))
    if (!nested) return {closed:true, vertices}
    return {closed:true, vertices:vertices.map(({point},i) =>
      ({point,bulge:-vertices.at(i-1).bulge})).reverse()}
  }
  const half = Math.atan2(3,4)
  const side = Math.tan((Math.PI/2-half)/4)
  const short = Math.tan((Math.PI/2-2*half)/4)
  const corner = Math.tan((3*Math.PI/2-2*half)/8)
  const a = 25/Math.SQRT2
  const hole = x => contour([[x,15,short],[x-5,20,short],[x,25,short],[x+5,20,short]])
  const outer = contour([
    [-15,20,short],[-20,15,side],[-40,25,0],[-40-length,25,0],
    [-40-length-slant,-25,0],[-40,-25,side],[-20,-15,.5],[20,-15,.5],
    [60,-15,corner],[80+a,-a,corner],[95,20,corner],[80+a,40+a,corner],
    [60,55,.5],[20,55,corner],[-a,40+a,corner]
  ])
  const contours = [hole(20),outer,hole(60)]
  if (nested) for (const r of [500,-600,750]) {
    contours.push({closed:true,vertices:[-r,r].map(x => ({point:point(x,0),bulge:Math.sign(r)}))})
  }
  const contacts = [[-20,0],[20,0],[60,0],[0,20],[40,20],[80,20],[20,40],[60,40]]
    .map(([x,y]) => String(point(x,y))).sort()
  return {point, contours, contacts}
}

// Solve in the source frame centered on the leaf. The inset end line
// n.x = z meets either a straight side y = +/-r or the circle of radius r.
function cap(length, slant, d, point) {
  const scale = Math.hypot(50,slant)
  const nx = 50/scale, ny = -slant/scale
  const z = d-length*nx+25*ny
  const r = 25-d
  return [1,-1].map(sign => {
    const y = sign*r
    const x = (z-ny*y)/nx
    if (x <= 0) return point(x-40,y)
    const t = sign*Math.sqrt(r*r-z*z)
    return point(nx*z-ny*t-40,ny*z+nx*t)
  })
}

async function check(length,slant,origin,nested,u,v,steps) {
  const {point, contours, contacts} = fixture(length,slant,origin,nested,u,v)
  assert.deepEqual(extraMixedContacts(contours), [])
  const scale = Math.hypot(u,v)
  let prior = 0, current = contours
  for (const d of steps) {
    const distance = (nested ? d-prior : prior-d)*scale
    const out = await computePlanarContours({operation:'offset',tolerance,distance,contours:current})
    assert.deepEqual(extraMixedContacts(out.contours), [])
    const holes = out.contours.filter(c => c.hole).length
    const expected = d < 15 ? [1,2] : [7,0]
    assert.deepEqual([out.contours.length-holes, holes],
      nested ? [expected[1]+2,expected[0]+1] : expected)
    const seen = new Set(), shared = [], lines = []
    for (const {vertices} of out.contours) for (const [i,{point:p,bulge}] of vertices.entries()) {
      if (seen.has(String(p))) shared.push(String(p))
      seen.add(String(p))
      if (!bulge) lines.push([p,vertices[(i+1)%vertices.length].point])
    }
    assert.deepEqual(shared.sort(), d === 15 ? contacts : [])
    const [a,b] = cap(length,slant,d,point)
    const close = (p,q) => Math.hypot(p[0]-q[0],p[1]-q[1]) <= tolerance
    assert.ok(lines.some(([p,q]) => nested ? close(p,b) && close(q,a) : close(p,a) && close(q,b)),
      `missing oriented cap after offset ${d}`)
    current = out.contours.map(({vertices}) => ({closed:true,vertices}))
    prior = d
  }
}

// The two slanted short ends consume opposite sides. The last case
// keeps both sides and has a convex turn just over 120 degrees.
for (const [length,slant] of [[10,0],[15,0],[15-1e-7,0],[15+1e-7,0],[12,5],[17,-5],[32,30]]) {
  for (const origin of [0,99000000]) for (const nested of [false,true]) {
    const label = `length ${length} slant ${slant} origin ${origin} nested ${nested}`
    for (const d of [15-2**-49,15,15+2**-49]) {
      test(`short front ${label} d ${d}`, () => check(length,slant,origin,nested,1,0,[d]))
    }
    test(`rotated short front ${label} three successive offsets`, () =>
      check(length,slant,origin,nested,3,4,[14.9,15.1,15.25]))
  }
}
