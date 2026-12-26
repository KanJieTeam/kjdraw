import assert from 'node:assert/strict'
import test from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { auditRingContacts } from './offset-ring-audit.mjs'

// Freeze the binary64 directions. Recomputing sin and cos on another
// platform can move a boundary more than the source gap.
const directions = [
  [0.9323273456060345, 0.361615431964962],
  [0.371659872260533, -0.9283689672491666],
]
function step(point, x, y) {
  const axis = Math.abs(x) >= Math.abs(y) ? 0 : 1
  const a = new Float64Array([point[axis]])
  const direction = Math.sign(axis ? y : x)
  new BigUint64Array(a.buffer)[0] += BigInt(direction * Math.sign(a[0]))
  point[axis] = a[0]
}

for (const [u, v] of directions) for (const shift of [0, 99000000]) {
  for (const layout of ['pair', 'frame', 'rotated-frame', 'detached']) {
    test(`oblique side gap ${u} at ${shift}, ${layout}`, async () => {
      const frame = layout.endsWith('frame')
      const s = frame ? -1 : 1
      const scale = Math.hypot(u, v)
      const t = 0.4142135623730951
      const ring = (points, dir = s, a = u, b = v) => ({
        closed: true,
        vertices: points.map(([x, y, bulge = 0]) => ({
          point: [shift + x*a - dir*y*b, -shift + x*b + dir*y*a, 0],
          bulge: dir * bulge,
        })),
      })
      let crossings = 0
      for (const change of ['none', 'minor', 'major', 'near+', 'near-', 'far+', 'far-', 'side+', 'side-']) {
        const base = ring([[-5,-7],[0,-7,t],[1,-6],[1,6,t],[0,7],[-5,7,t],[-6,6],[-6,-6,t]])
        const k = change === 'minor' ? 1 - 2**-53 : change === 'major' ? 1 + 2**-52 : 1
        const disk = ring([[1,0.25,k],[7,0.25,k]])
        const sign = change.endsWith('+') ? 1 : -1
        if (change.startsWith('near')) step(disk.vertices[0].point, sign*u, sign*v)
        if (change.startsWith('far')) step(disk.vertices[1].point, -sign*v, sign*u)
        if (change.startsWith('side')) step(base.vertices[2].point, sign*u, sign*v)
        const contours = [base, disk]
        if (frame) {
          const box = [[-40,-40],[40,-40],[40,40],[-40,40]]
          contours.unshift(layout === 'frame' ? ring(box, 1, scale, 0) : ring(box, 1))
        }
        if (layout === 'detached') contours.push(ring([[25,-5],[35,-5],[35,5],[25,5]], 1, scale, 0))
        const input = auditRingContacts(contours)
        const request = { operation: 'offset', distance: s * scale / 2, tolerance: 1e-7, contours }
        if (!input.ok) {
          assert.ok(input.violations.some(v => v.kind === 'crossing'), change)
          await assert.rejects(computePlanarContours(request), /intersect|overlap|cross/i)
          crossings++
          continue
        }
        const out = await computePlanarContours(request)
        assert.equal(auditRingContacts(out.contours).ok, true, change)
        assert.equal(out.contours.length, layout === 'pair' ? 1 : 2, change)
        assert.equal(out.contours.filter(c => c.hole).length, Number(frame), change)
        for (const c of out.contours) assert.equal(c.area < 0, c.hole)
        // The ideal unperturbed union loses one circular segment. Allow
        // displacement from the one-ULP changes and world-coordinate grid.
        const cap = 3.5**2 * Math.acos(2.5/3.5) - 2.5 * Math.sqrt(6)
        const pair = 60 + 34*1.5 + Math.PI*(1.5**2 + 3.5**2) - cap
        const remote = layout === 'detached' ? 120 + Math.PI/4 : 0
        const ideal = scale**2 * (frame ? 79**2 - pair : pair + remote)
        assert.ok(Math.abs(out.area - ideal) < (frame ? 400 : 120)*request.tolerance, change)
      }
      assert.ok(crossings >= 2)
    })
  }
}
