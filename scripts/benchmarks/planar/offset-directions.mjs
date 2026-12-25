// Synthetic Pythagorean frames with exact integer endpoints and distances.
// Run against the SDK and the checked-in WASM, without an external oracle.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { measuredArea } from './identities.mjs'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'

function adjacent(x, change) {
  const bytes = new DataView(new ArrayBuffer(8))
  bytes.setFloat64(0, x)
  bytes.setBigUint64(0, bytes.getBigUint64(0) + BigInt(change))
  return bytes.getFloat64(0)
}

const frames = [
  [3,4,5], [-4,3,5], [5,-12,13], [12,5,13], [8,15,17], [-15,-8,17],
  [20,21,29], [21,-20,29], [7,24,25], [-24,7,25], [0,5,5], [5,0,5],
]

function* fixtures() {
  for (const [u,v,h] of frames) for (const o of [0,99_000_000]) {
    assert.equal(u*u + v*v, h*h)
    for (const change of [0,-1,1]) {
      const distance = adjacent(h, change)
      function ring([a,b,c,d], hole, k) {
        const p = [[a,b],[c,b],[c,d],[a,d]].map(([x,y]) =>
          ({point:[o+u*x-v*y, -o+v*x+u*y, 0]}))
        if (hole) p.reverse()
        return {closed:true, vertices:p.slice(k).concat(p.slice(0,k))}
      }
      const group = change === 0 ? 'critical' : change < 0 ? 'below' : 'above'
      for (const n of [2,3,4,5]) for (const k of [0,1]) for (const sign of [-1,1]) {
        const contours = Array.from({length:n}, (_,i) => {
          const r = 2*(n-i)
          return ring([-r,-r,r,r], i%2, k)
        })
        // Each collapsed square band leaves four square-minus-quadrant
        // corners. During growth apply the same calculation to the voids.
        let count = n, holes = Math.floor(n/2), area
        if (sign < 0) {
          const pairs = Math.floor(n/2)
          if (change >= 0) {count = 4*pairs + n%2; holes = 0}
          area = pairs*(4-Math.PI) + 4*(n%2)
        } else {
          const pairs = Math.floor((n-1)/2)
          if (change >= 0) {holes = 4*pairs + 1-n%2; count = 1+holes}
          area = 16*n*n + 16*n + Math.PI - pairs*(4-Math.PI) - 4*(1-n%2)
        }
        yield {group, request:{operation:'offset',distance:sign*distance,tolerance:1e-7,contours},
          count, holes, area:area*h*h}
      }
      // The off-center frame has a wider right side. Three strips
      // collapse, leaving two corners, a right column and a center island.
      for (const k of [0,1,2,3]) {
        const contours = [ring([-8,-6,8,6],false,k),ring([-6,-4,5,4],true,k),
          ring([-2,-2,1,1],false,k)]
        yield {group,request:{operation:'offset',distance:-distance,tolerance:1e-7,contours},
          count:change < 0 ? 3 : 4, holes:change < 0 ? 1 : 0, area:(15-Math.PI)*h*h}
      }
    }
  }
}

const wasm = new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url)
const hash = () => createHash('sha256').update(readFileSync(wasm)).digest('hex')
const wasmSha256 = hash()
const rows = [], summary = {}
for (const f of fixtures()) {
  const totals = summary[f.group] ??= {checked:0,refused:0,silent_wrong:0}
  let out
  try { out = await computePlanarContours(f.request) }
  catch(e) {
    if (e.details?.status !== 'refused' && !e.message.startsWith('Contour operation refused:')) throw e
    totals.refused++
    rows.push({...f,status:'refused',reason:e.message})
    continue
  }
  // At the neighboring distance, the critical area is only a numerical
  // reference. A one-ULP change times total boundary length is below 1e-9
  // on these fixtures. The topology expectation above remains strict.
  const actual = out.contours.reduce((a,r) => a+measuredArea(r.vertices),0)
  const error = Math.max(Math.abs(actual-f.area),Math.abs(out.area-f.area))
  const ok = out.contours.length === f.count &&
    out.contours.filter(r=>r.hole).length === f.holes &&
    out.contours.every(r => r.closed && (measuredArea(r.vertices)<0) === r.hole) &&
    error <= 1e-7
  const status = ok ? 'checked' : 'silent_wrong'
  totals[status]++
  rows.push({...f,status,error,...(ok ? {} : {out})})
}
assert.equal(hash(), wasmSha256)
assert.equal(rows.length,1440)
console.table(summary)
if (process.argv[2]) writeFileSync(process.argv[2],
  JSON.stringify({schema:'kjdraw.offset-directions.v1',wasmSha256,summary,rows},null,2)+'\n',{flag:'wx'})
// Refusing a neighboring distance is not a successful computation. Track it
// separately from the mandatory exact-contact results and incorrect outputs.
if (summary.critical.refused || rows.some(r=>r.status==='silent_wrong')) process.exitCode = 1
