import assert from 'node:assert/strict'
import {test} from 'node:test'
import {closureImages} from './algebraic-audit-sweep-forest.mjs'
import {ringTemplate} from './algebraic-audit-sweep-polygon.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'

// Add a straight diagonal to distinguish a rotation of the original
// catalogue from a reflection followed by reversal. The signed curvature
// remains positive in both families. Check the actual dyadic coordinates.
function smooth({points,bulges}) {
  const grid=points.map(p=>p.map(x=>BigInt(x*2**64)))
  const rays=grid.map(([x,y],i)=>{
    const [u,v]=grid[(i+1)%grid.length],p=BigInt(bulges[i]*512)
    const c=512n**2n-p*p,s=1024n*p
    assert.ok(p>0n)
    return [-s,s].map(t=>[c*(u-x)-t*(v-y),t*(u-x)+c*(v-y)])
  })
  for (const [i,[[x,y]]] of rays.entries()) {
    const [a,b]=rays.at(i-1)[1]
    assert.equal(x*b,y*a)
    assert.ok(x*a+y*b>0n)
  }
}

for (const n of [5,7,9,11]) test('both template orientations survive enumeration for '+n+' arcs',()=>{
  const rows=ringTemplate(n),ring=rows.map((_,i)=>2*i),chord=n*2
  const base={points:rows.map(p=>p.slice(0,2)),bulges:[...rows.map(p=>p[2]),0]}
  const graph={points:base.points,edges:[...rows.map((_,i)=>({from:i,to:(i+1)%n})),{from:0,to:2}],
    walks:[[0,2,chord+1],[...ring.slice(2),chord],ring.toReversed().map(h=>h+1)],
    faces:[{shell:null,holes:[2]},{shell:0,holes:[]},{shell:1,holes:[]}]}
  const labels=[...ring.flatMap(h=>[h+1,-((h+2)%chord+1)]),chord+1,chord+2]
  const direct=rows.map((_,i)=>rows.slice(i).concat(rows.slice(0,i)).map(p=>p[2]))
  const rotated=direct.map(p=>p.join()),reflected=direct.map(p=>p.toReversed().join())
  assert.ok(rotated.every(p=>!reflected.includes(p)))
  const expected=structuredClone(base),seen=new Set()
  for (const image of closureImages(graph,base,base.bulges.map(Math.sign),labels,[ring],['regular'])) {
    const key=image.bulges.slice(0,n).join()
    const family=rotated.includes(key)?0:1
    if (seen.has(family)) continue
    if (family) assert.ok(reflected.includes(key))
    assert.equal(image.bulges[n],0)
    smooth(image)
    assert.equal(auditRoundedEmbedding(graph,image).topology.faces,3)
    seen.add(family)
    if (seen.size===2) break
  }
  assert.deepEqual(base,expected)
  assert.equal(seen.size,2)
})
