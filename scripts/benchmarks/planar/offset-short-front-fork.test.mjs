import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computePlanarContours } from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import { extraMixedContacts } from './offset-chain-audit.mjs'

const bits = new DataView(new ArrayBuffer(8))
function step(x,delta) {
  bits.setFloat64(0,x)
  bits.setBigUint64(0,bits.getBigUint64(0)+BigInt(delta))
  return bits.getFloat64(0)
}

// Put all binary64 values on the exact grid with spacing 2^-1074.
function lift(x) {
  bits.setFloat64(0,Math.abs(x))
  const n = bits.getBigUint64(0), e = n >> 52n
  const mantissa = (n & ((1n << 52n)-1n)) | (1n << 52n)
  const value = e ? mantissa << (e-1n) : n
  return x < 0 ? -value : value
}

// The 3x3 grid has four holes. Attach one leaf to the middle row or
// one to each outer row. Their flat ends are outside the neck graph.
function fixture(fork,length,slant,origin,nested,staggered,u,v) {
  const point = (x,y) => [origin+x*u-y*v,-origin+x*v+y*u,0]
  const centers = Array.from({length:9},(_,i) => [40*(i%3),40*Math.floor(i/3)])
  if (fork) centers.push([-40,0],[-40,80])
  else centers.push([-40,40])
  const ends = centers.map(() => []), tips = []
  for (const [i,[x,y]] of centers.entries()) for (let j=i+1;j<centers.length;j++) {
    const dx = centers[j][0]-x, dy = centers[j][1]-y
    if (Math.abs(dx)+Math.abs(dy) !== 40) continue
    const h = 15 + (staggered ? 2**-22*((i+j)%5-2) : 0)
    const tip = sign => point(x+dx/2+sign*dy*h/40,y+dy/2-sign*dx*h/40)
    const a = ends[i][j] = tip(1), b = ends[j][i] = tip(-1)
    tips.push({i,j,a,b})
  }
  const t = Math.atan2(3,4)
  const side = Math.tan((Math.PI/2-t)/4), small = Math.tan((Math.PI/2-2*t)/4)
  const c = Math.tan((3*Math.PI/2-2*t)/8), a = 25/Math.SQRT2
  const at = (x,y,bulge) => ({point:point(x,y),bulge})
  const edge = (i,j,bulge) => ({point:ends[i][j],bulge})
  const leaf = (i,j,last) => {
    const y = centers[j][1]
    return [edge(i,j,side),at(-40,y+25,0),at(-40-length,y+25,0),
      at(-40-length-slant,y-25,0),at(-40,y-25,side),edge(j,i,last)]
  }
  const ring = vs => ({closed:true, vertices:nested ? vs.map(({point},i) =>
    ({point,bulge:-vs.at(i-1).bulge})).reverse() : vs})
  const hole = i => ring([edge(i+1,i,small),edge(i,i+3,small),
    edge(i+3,i+4,small),edge(i+4,i+1,small)])
  const lower = fork ? [edge(3,0,small),...leaf(0,9,.5)] : [edge(3,0,c),at(-a,-a,c)]
  const upper = fork ? [edge(7,6,.5),...leaf(6,10,small),edge(6,3,.5)] :
    [edge(7,6,c),at(-a,80+a,c),edge(6,3,small),...leaf(3,9,small)]
  const outer = ring([...lower,edge(0,1,.5),edge(1,2,c),at(80+a,-a,c),
    edge(2,5,.5),edge(5,8,c),at(80+a,80+a,c),edge(8,7,.5),...upper])
  const contours = [hole(0),outer,hole(1),hole(3),hole(4)]
  if (nested) for (const r of [500,-600,750]) {
    contours.push({closed:true,vertices:[-r,r].map(x => at(x,0,Math.sign(r)))})
  }
  if (staggered) contours.reverse()
  return {point,contours,tips,centers}
}

// Strictly open necks connect lobes. An exact contact contributes a hole
// only if its endpoints are still connected by strictly open necks.
function expected({centers,tips},d,nested) {
  const sets = centers.map((_,i) => i)
  const find = i => sets[i] === i ? i : (sets[i] = find(sets[i]))
  const gap = ({a,b}) => (lift(a[0])-lift(b[0]))**2n + (lift(a[1])-lift(b[1]))**2n - 4n*lift(d)**2n
  let open = 0, internal = 0
  for (const t of tips) if (gap(t) > 0n) {
    sets[find(t.i)] = find(t.j)
    open++
  }
  const parts = new Set(sets.map((_,i) => find(i))).size
  const shared = []
  for (const t of tips) if (gap(t) === 0n) {
    if (find(t.i) === find(t.j)) internal++
    shared.push(String([(t.a[0]+t.b[0])/2,(t.a[1]+t.b[1])/2,0]))
  }
  const holes = open+internal-sets.length+parts
  return [nested ? holes+2 : parts,nested ? parts+1 : holes,shared.sort()]
}

const full = process.env.KJDRAW_SHORT_FRONT_FORK_FULL === '1'
const profiles = full ? [[10,0],[12,5],[17,-5],[15,0]] : [[10,0]]
for (const fork of full ? [false,true] : [true]) for (const origin of full ? [0,99000000] : [0]) {
  for (const nested of full ? [false,true] : [false]) for (const staggered of full ? [false,true] : [false]) {
    for (const angle of full ? [0,.323] : [.323]) for (const [length,slant] of profiles) {
      const u = Math.cos(angle), v = Math.sin(angle), h = 15*Math.hypot(u,v)
      const f = fixture(fork,length,slant,origin,nested,staggered,u,v)
      assert.deepEqual(extraMixedContacts(f.contours), [])
      const name = `four holes fork ${fork} origin ${origin} nested ${nested} staggered ${staggered} angle ${angle}`
      for (const d of full ? [h-.1,step(h,-1),h,step(h,1),h+.1] : [h+.1]) {
        test(`${name} length ${length} slant ${slant} d ${d}`, async () => {
          const out = await computePlanarContours({operation:'offset',tolerance:1e-7,
            distance:nested ? d : -d, contours:f.contours})
          assert.deepEqual(extraMixedContacts(out.contours), [])
          const holes = out.contours.filter(c => c.hole).length
          const all = out.contours.flatMap(c => c.vertices)
          const seen = new Set(), shared = []
          for (const {point} of all) {
            if (seen.has(String(point))) shared.push(String(point))
            seen.add(String(point))
          }
          assert.deepEqual([out.contours.length-holes,holes,shared.sort()], expected(f,d,nested))
          // A perpendicular end on an unperturbed shoulder has an
          // independent line/circle solution in the unrotated frame.
          if (slant || staggered) return
          const inset = d/Math.hypot(u,v), x = inset-length
          const r = Math.sqrt((25-inset)**2-Math.max(0,x)**2)
          for (const [,y] of f.centers.slice(9)) for (const dy of [-r,r]) {
            const [x0,y0] = f.point(x-40,y+dy)
            assert.ok(all.some(({point:[x,y]}) => Math.hypot(x-x0,y-y0) <= 1e-7))
          }
        })
      }
    }
  }
}
