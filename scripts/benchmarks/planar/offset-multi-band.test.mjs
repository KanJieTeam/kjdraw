import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { extraArcContacts, extraMixedContacts } from './offset-chain-audit.mjs'

const full = process.env.KJDRAW_MULTI_BAND_FULL === '1'
const bits = new DataView(new ArrayBuffer(8))
function next(x, delta) {
  bits.setFloat64(0, x)
  bits.setBigUint64(0, bits.getBigUint64(0) + BigInt(delta))
  return bits.getFloat64(0)
}
function lift(x) {
  bits.setFloat64(0, Math.abs(x))
  const n = bits.getBigUint64(0)
  const e = n >> 52n
  const value = e ? ((n & ((1n << 52n) - 1n)) + (1n << 52n)) << (e - 1n) : n
  return x < 0 ? -value : value
}

function reverse(vertices) {
  return vertices.map(({point},i) => ({point, bulge: -vertices.at(i-1).bulge})).reverse()
}

// Round lobes on a grid. Trace each face by turning to the next neighbor
// in angular order. Opposite directed edges identify the two neck tips.
function fixture(nodes, u, v, origin, mode, layer, spacing = 0, style = 'arcs') {
  const point = (x,y) => [origin+x*u-y*v, -origin+x*v+y*u, 0]
  const centers = nodes.map(([x,y]) => [x*40+(x > 0 ? spacing : 0), y*40])
  const neighbors = centers.map(([x,y],i) => centers
    .map(([p,q],j) => ({i, j, dx:p-x, dy:q-y, t:Math.atan2(q-y,p-x)}))
    .filter(e => e.i !== e.j && Math.hypot(e.dx,e.dy) < 50)
    .sort((a,b) => a.t-b.t))
  const ends = nodes.map(() => [])
  const tips = []
  for (const [i,group] of neighbors.entries()) {
    for (const {j,dx,dy} of group) {
      if (i >= j) continue
      const shifts = [0, tips.length%3-1, Number(tips.length !== 0), (i+j)%5-2]
      const length = Math.hypot(dx,dy)
      const h = Math.sqrt(625-length*length/4) + 2**-22 * shifts[mode]
      const x = centers[i][0]+dx/2
      const y = centers[i][1]+dy/2
      const a = point(x+dy*h/length, y-dx*h/length)
      const b = point(x-dy*h/length, y+dx*h/length)
      ends[i][j] = a
      ends[j][i] = b
      tips.push({i,j,a,b})
    }
  }
  const turn = 2*Math.PI
  const half = e => Math.acos(Math.hypot(e.dx,e.dy)/50)
  const contours = []
  const seen = new Set()
  for (const [start,group] of neighbors.entries()) {
    for (const q of group) {
      if (seen.has(start+','+q.j)) continue
      let i = start, j = q.j
      const vertices = []
      while (!seen.has(i+','+j)) {
        seen.add(i+','+j)
        const ns = neighbors[i]
        const k = ns.findIndex(e => e.j === j)
        const w = ns[(k+1)%ns.length]
        const g = ((w.t-ns[k].t+turn)%turn || turn)-(half(ns[k])+half(w))
        // A leaf pointing left extends into a slot with a round or flat cap.
        if (nodes[i][0] === -1) {
          const side = Math.tan((Math.PI/2-half(ns[k]))/4)
          const y = centers[i][1]
          vertices.push({point:ends[j][i], bulge:side},
            {point:point(-40,y+25), bulge:0},
            {point:point(-60,y+25), bulge:style === 'flat' ? 0 : 1},
            {point:point(-60,y-25), bulge:0},
            {point:point(-40,y-25), bulge:side})
          j = i
          i = w.j
          continue
        }
        const bulge = Math.tan(g/(g > Math.PI ? 8 : 4))
        vertices.push({point:ends[j][i], bulge})
        if (g > Math.PI) {
          const t = ns[k].t+half(ns[k])+g/2
          vertices.push({point:point(centers[i][0]+25*Math.cos(t), centers[i][1]+25*Math.sin(t)), bulge})
        }
        j = i
        i = w.j
      }
      if (style === 'slots' && vertices.length === 4) {
        vertices[0].bulge = 0
        vertices[2].bulge = 0
      }
      contours.push({closed:true, vertices:layer ? reverse(vertices) : vertices})
    }
  }
  assert.equal(contours.length, tips.length-nodes.length+2)
  const circle = r => ({closed:true, vertices:[-r,r].map(x => ({point:point(x,0), bulge:r>0 ? 1 : -1}))})
  if (layer) contours.push(circle(500))
  if (layer >= 2) contours.push(circle(-600), circle(750))
  if (layer >= 3) contours.push(circle(-850), circle(1000))
  if (mode%2) contours.reverse()
  return {contours,tips}
}

// Independent primal graph. Strictly open necks connect filled lobes.
// Euler counts the holes. A point contact can enclose an extra hole
// only when the lobes still have an alternate path through material.
function expected(nodes, tips, d, layer) {
  const sets = nodes.map((_,i) => i)
  const find = i => sets[i] === i ? i : (sets[i] = find(sets[i]))
  const gap = ({a,b}) => (lift(a[0])-lift(b[0]))**2n + (lift(a[1])-lift(b[1]))**2n - 4n*lift(d)**2n
  let open = 0, internal = 0
  for (const t of tips) {
    if (gap(t) <= 0n) continue
    sets[find(t.i)] = find(t.j)
    open++
  }
  const c = new Set(nodes.map((_,i) => find(i))).size
  const contacts = []
  for (const {i,j,a,b} of tips) {
    if (gap({a,b}) !== 0n) continue
    if (find(i) === find(j)) internal++
    contacts.push(String([(a[0]+b[0])/2, (a[1]+b[1])/2, 0]))
  }
  const holes = open+internal-nodes.length+c
  return {parts:layer ? holes+layer : c, holes:layer ? c+layer-1 : holes, contacts:contacts.sort()}
}

async function check(nodes,contours,tips,d,layer,prior = 0, audit = extraArcContacts) {
  const req = {operation:'offset', tolerance:1e-7, distance:layer ? d-prior : prior-d, contours}
  const out = await computePlanarContours(req)
  const holes = out.contours.filter(c => c.hole).length
  const seen = new Set(), contacts = []
  for (const c of out.contours) for (const {point} of c.vertices) {
    if (seen.has(String(point))) contacts.push(String(point))
    seen.add(String(point))
  }
  assert.deepEqual(audit(out.contours), [])
  assert.deepEqual({parts:out.contours.length-holes, holes, contacts:contacts.sort()}, expected(nodes,tips,d,layer))
  return out.contours.map(({vertices}) => ({closed:true,vertices}))
}

const rect = (w,h) => Array.from({length:w*h}, (_,i) => [i%w, Math.floor(i/w)])
const shapes = {
  two:rect(3,2), four:rect(3,3), six:rect(4,3),
  ell:rect(3,3).filter(([x,y]) => x+y !== 4),
  bridge:[...rect(2,2), [2,0], ...rect(2,2).map(([x,y]) => [x+3,y])],
  tail:[...rect(3,2), [3,0], [4,0], [4,1]],
  nine:rect(4,4)
}

for (const [label,nodes] of Object.entries(shapes)) {
  if (!full && !['two','bridge'].includes(label)) continue
  for (const origin of [0,99000000]) for (const layer of full ? [0,1,2,3] : [0,2]) {
    for (const mode of full ? [0,1,2,3] : [1,2]) for (const [u,v] of full ? [[1,0],[3,4],[1,1]] : [[1,0]]) {
      const {contours,tips} = fixture(nodes,u,v,origin,mode,layer)
      assert.deepEqual(extraArcContacts(contours), [])
      const h = 15*Math.hypot(u,v)
      for (const d of full ? [h-.1,next(h,-1),h,next(h,1),h+.1] : [next(h,-1),h,next(h,1)]) {
        test(`multiple bands ${label} at ${origin} layer ${layer} mode ${mode} axis ${u},${v} d ${d}`, async () => {
          await check(nodes,contours,tips,d,layer)
        })
      }
    }
  }
}

// One column has already split or remains much wider than the others.
// Matching only the near-critical tips used to introduce extra cuts.
for (const spacing of [-0.4,0.4]) for (const layer of [0,3]) {
  for (const origin of [0,99000000]) for (const degrees of [0,17.3]) {
    const angle = degrees*Math.PI/180
    const {contours,tips} = fixture(shapes.two,Math.cos(angle),Math.sin(angle),origin,1,layer,spacing)
    test(`uneven bands ${spacing} layer ${layer} origin ${origin} angle ${degrees}`, async () => {
      assert.deepEqual(extraArcContacts(contours), [])
      await check(shapes.two,contours,tips,next(15,-1),layer)
    })
  }
}

function splitFirstArc(vertices) {
  const [{point:[x,y],bulge:k}, {point:[z,w]}] = vertices
  const point = [(x+z)/2+k*(w-y)/2,(y+w)/2-k*(z-x)/2,0]
  const bulge = k/(1+Math.hypot(1,k))
  vertices.splice(0,1,{point:vertices[0].point,bulge},{point,bulge})
}

// A midpoint inserted by an exporter must not count as an unmatched neck.
for (const layer of [0,3]) for (const origin of [0,99000000]) for (const degrees of [0,17.3]) {
  test(`smooth split on a hole layer ${layer} origin ${origin} angle ${degrees}`, async () => {
    const angle = degrees*Math.PI/180
    const {contours,tips} = fixture(shapes.two,Math.cos(angle),Math.sin(angle),origin,1,layer)
    for (const {vertices} of contours) {
      if (vertices.length !== 4) continue
      splitFirstArc(vertices)
    }
    assert.deepEqual(extraArcContacts(contours), [])
    await check(shapes.two,contours,tips,next(15,-1),layer)
  })
}

test('146 arcs with staggered closures on 30 holes', async () => {
  const nodes = rect(7,6)
  const {contours,tips} = fixture(nodes,1,0,99000000,1,0)
  assert.equal(contours.reduce((sum,c) => sum+c.vertices.length, 0), 146)
  assert.deepEqual(extraArcContacts(contours), [])
  await check(nodes,contours,tips,next(15,-1),0)
})

test('235 arcs with 49 simultaneous hole closures', async () => {
  const nodes = rect(8,8)
  const {contours,tips} = fixture(nodes,1,0,99000000,0,0)
  for (const {vertices} of contours.filter(c => c.vertices.length === 4).slice(0,7)) {
    splitFirstArc(vertices)
  }
  assert.equal(contours.reduce((sum,c) => sum+c.vertices.length, 0), 235)
  assert.deepEqual(extraArcContacts(contours), [])
  await check(nodes,contours,tips,15,0)
})

for (const [width,size] of [[9,258],[10,288]]) {
  test(`${size} arcs retain all contacts beyond 250,000 cross-ring pairs`, async () => {
    const nodes = rect(width,8)
    const {contours,tips} = fixture(nodes,1,0,99000000,0,0)
    assert.equal(contours.reduce((sum,c) => sum+c.vertices.length, 0), size)
    assert.deepEqual(extraArcContacts(contours), [])
    await check(nodes,contours,tips,15,0)
  })
}

// Staggered mixed bands. Opposed endpoints are unchanged when replacing
// two arcs of a hole with their chords. The tails remain wide enough to
// survive each offset. The same lobe graph therefore supplies the oracle.
const mixedFull = process.env.KJDRAW_MIXED_BAND_FULL === '1'
for (const style of ['round','flat','slots']) {
  const slots = style === 'slots'
  const sets = {
    two:slots ? rect(3,2) : [...rect(3,2),[-1,0]],
    four:slots ? rect(3,3) : [...rect(3,3),[-1,1]],
    fork:[...rect(3,3),[-1,0],[-1,2]]
  }
  for (const [label,nodes] of Object.entries(sets)) {
    if (!mixedFull && label !== 'two') continue
    for (const origin of [0,99000000]) for (const layer of mixedFull ? [0,1,2,3] : [0,1]) {
      const modes = mixedFull ? [0,1,2,3] : [slots ? 1 : 3]
      for (const mode of modes) for (const [u,v] of mixedFull ? [[1,0],[3,4],[1,1]] : [[1,0]]) {
        const {contours,tips} = fixture(nodes,u,v,origin,mode,layer,0,style)
        assert.deepEqual(extraMixedContacts(contours), [])
        const h = 15*Math.hypot(u,v)
        const name = `mixed ${style} ${label} ${origin} layer ${layer} mode ${mode} axis ${u},${v}`
        for (const d of [h-.1,next(h,-1),h,next(h,1),h+.1]) {
          test(`${name} d ${d}`, () => check(nodes,contours,tips,d,layer,0,extraMixedContacts))
        }
        if (slots) test(`${name} three successive offsets`, async () => {
          let prior = 0
          let current = contours
          for (const d of [h-.1,h+.1,h+.25]) {
            current = await check(nodes,current,tips,d,layer,prior,extraMixedContacts)
            prior = d
          }
        })
      }
    }
  }
}
