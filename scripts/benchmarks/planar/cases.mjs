// Synthetic, deterministic fixtures. All offsets, dimensions and gaps are binary fractions.
import { pathToFileURL } from 'node:url'

const rect = (x,y,w,h) => [[x,y,0],[x+w,y,0],[x+w,y+h,0],[x,y+h,0]]
const disk = (x,y,r) => [[x-r,y,1],[x+r,y,1]]
const diamond = (x,y,r) => [[x-r,y,0],[x,y-r,0],[x+r,y,0],[x,y+r,0]]
export function * booleans() {
  let seed = 5498
  const next = () => (seed = (Math.imul(seed,1664525) + 1013904223) >>> 0)
  for (const origin of [0, 1048576, 99000000]) {
    for (let i=0;i<12;i++) {
      const x=origin+(next()%16)/16, y=-origin+(next()%16)/16, r=2+next()%23
      const gap=2**-16
      const values = [r,2*r,2*r+gap,2*r-gap,3*r,0,r/4,r*1.5,r+gap,r/2,2*r-1/16,2*r+1/16]
      const d=values[i]
      for (const [shape, contours, area, shared] of [
        ['square', [rect(x,y,2*r,2*r),rect(x+d,y,2*r,2*r)], 4*r*r, Math.max(0,2*r-d)*2*r],
        ['diamond',[diamond(x,y,r),diamond(x+d,y,r)],2*r*r,Math.max(0,2*r-d)**2/2],
        ['disk',[disk(x,y,r),disk(x+d,y,r)],Math.PI*r*r,d>=2*r?0:2*r*r*(Math.acos(d/(2*r))-d/(2*r)*Math.sqrt(1-(d/(2*r))**2))],
      ]) {
        for (const operation of ['union','intersection','difference']) {
          const expected = operation==='intersection'?shared:operation==='difference'?area-shared:2*area-shared
          const split = d>2*r || (d===2*r && shape!=='square')
          const exteriors = expected===0?0:operation==='union' && split?2:1
          yield { request:{id:[shape,origin,i,operation].join('-'),operation,contours,tolerance:1e-7},
            expected:{area:expected,exteriors,holes:0},shape,origin,tangent:d===2*r && shape!=='square' && operation==='union' }
        }
      }
      for (const operation of ['union','intersection','difference']) {
        const shape='nested'
        yield { request:{ id:[shape,origin,i,operation].join('-'),operation,contours:[rect(x,y,4*r,4*r),rect(x+r,y+r,r,r)],tolerance:1e-7 },
          expected:{area:r*r*({union:16,intersection:1,difference:15})[operation],exteriors:1,holes:operation==='difference'?1:0},shape,origin }
      }
    }
  }
}
export function * cases() {
  yield * booleans()
  for (const origin of [0,99000000]) {
    for (const r of [1/1024,2,16]) {
      for (const distance of [r/4,-r/4,-r,-2*r]) {
        for (const shape of ['square','disk']) {
          const contour=shape==='disk'?disk(origin,-origin,r):rect(origin-r,-origin-r,2*r,2*r)
          const area=distance<=-r?0:shape==='disk'?Math.PI*(r+distance)**2:
            distance<0?4*(r+distance)**2:4*r*r+8*r*distance+Math.PI*distance**2
          yield {request:{id:[shape,origin,r,'offset',distance].join('-'),operation:'offset',
            contours:[contour],distance,tolerance:1e-7},expected:{area,exteriors:area>0?1:0,holes:0},shape,origin}
        }
      }
    }
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  for (const {request} of cases()) console.log(JSON.stringify(request))
}
