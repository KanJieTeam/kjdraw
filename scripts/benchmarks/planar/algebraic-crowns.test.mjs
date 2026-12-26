import assert from 'node:assert/strict'
import { test } from 'node:test'
import { computeAlgebraicNetwork } from '../../../packages/kjdraw-sdk/src/index.js'
import { auditNetwork } from './algebraic-network-audit.mjs'
import { crowns } from './algebraic-crowns.mjs'
import { checkStripes } from './algebraic-oblique-strips.mjs'

const wire=raw=>raw.map(e=>'center' in e ? e : [e.start[0],e.start[1],e.bulge,e.end[0],e.end[1]])

test('translated circular graphs remain separate even where all chord strips overlap',async()=>{
  for (const kind of ['mixed','vertical','oblique','native']) {
    const raw=crowns(384,kind)
    checkStripes(raw,await computeAlgebraicNetwork(raw))
  }
})

// Every short segment is near the top of just one arc. Lines enter
// at different positions in the section order, with variable spans.
// The vertical gap changes by one binary64 step in the unrotated set.
test('curved bundles preserve double cuts, grazing tips, misses and duplicate owners',async()=>{
  for (const [a,b] of [[1,0],[0,1],[3,4]]) {
    const raw=[]
    let cuts=0,lenses=0,duplicates=0
    const point=(x,y)=>[a*x-b*y,b*x+a*y,0]
    for (let i=0;i<42;i++) {
      const y=2048+16*i,k=i%3
      const h=y+512+(k-1)*(b===4 ? 2**-35 : 2**-41)
      const start=point(-1024,y),end=point(1024,y)
      raw.push({start,end,bulge:-.5})
      raw.push({start:point(-12-i%7,h),end:point(10+i%12,h),bulge:0})
      if (i%5===0) {
        raw.push({start:end,end:start,bulge:.5})
        duplicates+=3-k
      }
      cuts+=2-k
      if (!k) lenses++
    }
    for (const input of [raw,[...raw].reverse()]) {
      const g=await computeAlgebraicNetwork(input)
      assert.equal(g.points.length,4*42+cuts)
      assert.equal(g.edges.length,2*42+2*cuts)
      assert.equal(g.faces.length,1+lenses)
      assert.equal(g.edges.filter(e=>e.uses.length===2).length,duplicates)
      auditNetwork(wire(input),JSON.parse(JSON.stringify(g)))
    }
  }
})

test('a short separating span cannot hide crossings beyond its endpoints',async()=>{
  const raw=[]
  for (let i=0;i<24;i++) {
    const y=100*i
    // The arc crosses the longer wire twice. It reaches the higher
    // supporting line beyond the ends of the short wire.
    raw.push({start:[-64,y,0],end:[64,y,0],bulge:-.5},
      {start:[-4,y+28,0],end:[4,y+28,0],bulge:0},
      {start:[-60,y+24,0],end:[60,y+24,0],bulge:0})
  }
  const g=await computeAlgebraicNetwork(raw)
  assert.equal(g.points.length,24*8)
  assert.equal(g.edges.length,24*7)
  assert.equal(g.faces.length,25)
  auditNetwork(wire(raw),JSON.parse(JSON.stringify(g)))
})
