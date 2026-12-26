// A tangent annulus with an independent square or a square island.
// All seed coordinates are integers. The references below are closed-form
// areas, expected components, and independent boundary probes.
import assert from 'node:assert/strict'
import {extraArcContacts} from './offset-chain-audit.mjs'

const pi = Math.PI
const directions = [[10,0],[0,-10],[6,8],[-8,6]]
const frames = [[5,0],[3,4]]
const orders = ['012','120','201','210','102','021']
const disk = (x,y,r,b,axis) => ({closed:true,vertices:[-r,r].map(t=>({
  point:[x+(axis?0:t),y+(axis?t:0),0],bulge:b,
}))})

// The inner circle breaches the outer one after a further erosion.
// Their chord is at x=u in the frame of the centers.
function annulusArea(delta) {
  const R = 20+delta, r = 10-delta
  if (delta >= 0) return pi*(R*R-r*r)
  const u = (R*R-r*r+100)/20, v = Math.sqrt(R*R-u*u)
  const lens = R*R*Math.atan2(v,u)+r*r*Math.atan2(v,10-u)-10*v
  return pi*R*R-lens
}

// Integrate the actual oriented boundary rather than trusting area metadata.
// A common translation keeps the determinants small in the survey frames.
function measure(ring,o,probe) {
  assert.equal(ring.closed,true)
  const points = ring.vertices.map(({point:[x,y,z],bulge})=>{
    assert.equal(z,0)
    return [x-o,y+o,bulge??0]
  })
  let area = 0, length = 0
  for (const [i,[x,y,b]] of points.entries()) {
    const [X,Y] = points[(i+1)%points.length]
    const dx = X-x, dy = Y-y, chord = Math.hypot(dx,dy)
    assert.ok(chord > 0)
    area += (x*Y-X*y)/2
    if (b) {
      const theta = 4*Math.atan(b), r = chord*(1+b*b)/(4*Math.abs(b))
      area += r*r*(theta-Math.sin(theta))/2
      length += r*Math.abs(theta)
    } else length += chord
    probe(x,y)
    probe((x+X+dy*b)/2,(y+Y-dx*b)/2)
  }
  assert.equal(ring.hole,area<0)
  return {area,length}
}

export function* mixedCases() {
  for (const o of [0,99000000]) for (const [dx,dy] of directions) {
    for (const [u,v] of frames) for (const order of orders) {
      for (const island of [false,true]) for (const dd of [-.5,.5]) {
        const a = island ? dx : 40, b = island ? dy : 0
        const corners = [[-1,-1],[1,-1],[1,1],[-1,1]]
        const square = {closed:true,vertices:corners.map(([i,j])=>({
          point:[o+a+i*u-j*v,-o+b+i*v+j*u,0],bulge:0,
        }))}
        const axis = order[0]==='1'
        const seed = [disk(o,-o,21,1,axis),disk(o+dx,-o+dy,9,-1,!axis),square]
        const initial = Array.from(order,i=>seed[Number(i)])
        const input = {initial,steps:[-1,dd].map(distance=>({operation:'offset',distance})),tolerance:1e-7}
        yield {o,dx,dy,u,v,order,island,dd,a,b,input}
      }
    }
  }
}

export function checkMixed(row,geometry) {
  const {o,dx,dy,u,v,island,dd,a,b} = row
  const rectangles = geometry.contours.filter(c=>c.vertices.some(t=>!t.bulge))
  assert.equal(rectangles.length,1)
  const box = rectangles[0]
  const arcs = geometry.contours.filter(c=>c!==box)
  assert.equal(arcs.length,dd>0 ? 2 : 1)
  assert.equal(arcs.filter(c=>c.hole).length,Number(dd>0))
  assert.equal(box.hole,false)
  assert.deepEqual(extraArcContacts(arcs),[])
  // First erosion gives a square of side 8. The following erosion leaves
  // side 7, whereas dilation creates a parallel body with four quarter arcs.
  const boxTarget = dd>0 ? 64 + 32*dd + pi*dd*dd : (8+2*dd)**2
  const circleTarget = annulusArea(dd)
  assert.equal(box.vertices.filter(t=>t.bulge).length,dd>0 ? 4 : 0)
  let maxProbe = 0
  const measured = measure(box,o,(x,y)=>{
    const i = Math.abs(((x-a)*u+(y-b)*v)/5)-4
    const j = Math.abs((-(x-a)*v+(y-b)*u)/5)-4
    const dist = Math.hypot(Math.max(0,i),Math.max(0,j)) + Math.min(Math.max(i,j),0)
    maxProbe = Math.max(maxProbe,Math.abs(dist-dd))
    const radial = Math.hypot(x-dx,y-dy)
    if (island) assert.ok(radial < 10-dd)
    else assert.ok(Math.hypot(x,y)>20+dd)
  })
  let area = 0, length = 0
  for (const arc of arcs) {
    const m = measure(arc,o,(x,y)=>{
      // Inside the large disk and outside the smaller one.
      const outer = Math.hypot(x,y)-(20+dd)
      const inner = (10-dd)-Math.hypot(x-dx,y-dy)
      maxProbe = Math.max(maxProbe,Math.abs(Math.max(outer,inner)))
    })
    area += m.area
    length += m.length
  }
  const residual = Math.max(Math.abs(measured.area-boxTarget)/measured.length,
    Math.abs(area-circleTarget)/length,
    Math.abs(geometry.area-boxTarget-circleTarget)/(measured.length+length))
  assert.ok(maxProbe <= 1e-7, 'boundary probe residual '+maxProbe)
  assert.ok(residual <= 1e-7, 'area residual per unit length '+residual)
  return {maxProbe,residual}
}
