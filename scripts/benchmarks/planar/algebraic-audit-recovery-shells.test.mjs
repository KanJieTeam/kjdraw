import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {circleNetworkCases} from './algebraic-circle-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {roundPoint} from './algebraic-audit-round-coordinate.mjs'
import {roundBulge} from './algebraic-audit-round-bulge.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {auditRoundedEmbedding} from './algebraic-audit-round-embedding.mjs'
import {placeShells} from './algebraic-audit-recovery-shells.mjs'
import {shellExclusion} from './algebraic-audit-recovery-shell-proof.mjs'

const fixtures=new Map([...circleNetworkCases()].filter(r=>r.id.startsWith('shells')).map(r=>[r.id,r.raw]))
const stack=fixtures.get('shells'),O=99_000_000,Q=2**-26
const quarter=.41421356237309503

// Change vertex numbering and the storage direction of selected atoms.
// Keep the original face walks by flipping their corresponding darts.
function relabel(original) {
  const graph=structuredClone(original)
  const id=i=>(5*i+1)%graph.points.length
  const points=graph.points.slice()
  points.forEach((p,i)=>graph.points[id(i)]=p)
  const flip=i=>i%3===1
  for (const [i,e] of graph.edges.entries()) {
    const {from,to}=e
    e.from=id(flip(i)?to:from)
    e.to=id(flip(i)?from:to)
    e.uses.reverse()
    if (flip(i)) for (const use of e.uses) use.reverse=!use.reverse
  }
  graph.walks=graph.walks.map(w=>w.map(h=>h^Number(flip(h>>1))))
  return graph
}

async function sample(raw,blind=false) {
  const original=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
    {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
  const graph=blind?relabel(original):original
  const network=auditNetwork(raw,graph)
  const base={
    points:graph.points.map(p=>roundPoint(p,graph.exponent)),
    bulges:graph.edges.map((_,i)=>roundBulge(raw,graph,i,network.gridExponent))
  }
  verifyRecoveryBase(raw,graph,network,base)
  const before=structuredClone({raw,graph,base})
  const points=placeShells(raw,graph,base)
  assert.deepEqual({raw,graph,base},before)
  return {raw,graph,network,base,points}
}

// Read the verified source paths starting at the west seam. Normalize to
// W,E or W,S,E,N without sorting algebraic coordinates or using vertex IDs
// as direction hints. Opposite copies must describe precisely the same tips.
function rings({raw,graph,network},axes) {
  const byRadius=new Map()
  for (const {source,path} of network.correspondence.routes) {
    const row=raw[source]
    if (Array.isArray(row)) continue
    const [west,...rest]=path.map(h=>graph.edges[h>>1][h&1?'to':'from'])
    const ids=[west,...(row.clockwise?rest.reverse():rest)]
    assert.equal(ids.length,axes===2?4:2)
    if (byRadius.has(row.radius)) assert.deepEqual(ids,byRadius.get(row.radius))
    byRadius.set(row.radius,ids)
  }
  assert.equal(byRadius.size,6)
  return [...byRadius].sort(([a],[b])=>a-b).map(([,ids])=>ids)
}

const sum=([x,y],[u,v])=>[x+u,y+v]
const sub=([x,y],[u,v])=>[x-u,y-v]
const dot=([x,y],[u,v])=>x*u+y*v

// All coordinates here, including the far ends of the axes, stay in
// fixed binades. Subtraction and division by their spacing are exact.
function displacement({base,points},spacing=[Q,Q]) {
  assert.equal(points.length,base.points.length)
  assert.equal(new Set(points.map(p=>p.join('/'))).size,points.length)
  return points.map((p,i)=>{
    assert.equal(p.length,2)
    assert.ok(p.every(Number.isFinite))
    const delta=sub(p,base.points[i]).map((x,j)=>x/spacing[j])
    assert.ok(delta.every(Number.isSafeInteger))
    return delta
  })
}

// A spoke tangent to the ideal ring leaves the tip in its CCW direction.
// Increasing the outgoing bulge past the ideal value puts the spoke inside
// the arc's disk initially. Require the second hit on this exact atom pair.
function tangentControl({graph,base,points,network},tip,next) {
  const arc=graph.edges.findIndex(({from,to},i)=>
    base.bulges[i]>0?from===tip:base.bulges[i]<0 && to===tip)
  const spoke=graph.edges.findIndex(({from,to},i)=>!base.bulges[i] &&
    (from===tip && to===next || from===next && to===tip))
  assert.ok(arc>=0 && spoke>=0)
  const k=base.bulges[arc]
  const [lo,hi]=Math.abs(k)===1?[1-2**-53,1+2**-52]:[quarter-2**-54,quarter+2**-54]
  function adjust(magnitude) {
    const bulges=base.bulges.slice()
    bulges[arc]=Math.sign(k)*magnitude
    return auditRoundedEmbedding(graph,{points,bulges})
  }
  assert.deepEqual(adjust(lo).topology,network.topology)
  assert.throws(()=>adjust(hi),e=>e.message==='rounded non-vertex contact' &&
    e.witness.edges.includes(arc) && e.witness.edges.includes(spoke))
}

function checkLayout(row,axes,tips,delta) {
  // Twice the common center and diameter vectors remain integral even
  // for a half-step center. Quarter tips form a positively oriented square.
  const layout=tips.map(ids=>ids.map(i=>delta[i]))
  const middle=sum(layout[0][0],layout[0][axes===2?2:1])
  if (axes===2) assert.deepEqual(middle,[0,0])
  let previous=[0,0],tangent=false
  for (const [i,ring] of layout.entries()) {
    const west=ring[0],east=ring[ring.length/2],v=sub(east,west)
    assert.deepEqual(sum(east,west),middle)
    assert.ok(dot(v,v)>dot(previous,previous))
    if (axes && i) {
      const outward=dot(previous,sub(v,previous))
      assert.ok(outward>=0)
      if (!outward && previous[0]*v[1]>previous[1]*v[0]) {
        tangentControl(row,tips[i-1][ring.length/2],tips[i][ring.length/2])
        tangent=true
      }
    }
    if (axes===2) {
      const [,south,,north]=ring
      assert.deepEqual(sum(south,north),middle)
      assert.deepEqual(sub(north,south),[0-v[1],v[0]])
    }
    previous=v
  }
  if (axes) assert.ok(tangent)
  return layout
}

async function check(raw,axes,blind=false) {
  const row=await sample(raw,blind)
  const {graph,network,base,points}=row
  assert.ok(points)
  const center=raw.find(c=>!Array.isArray(c)).center.slice(0,2)
  const tips=rings(row,axes),used=new Set(tips.flat())
  assert.equal(used.size,axes===2?24:12)
  const delta=displacement(row)
  for (const [i,home] of base.points.entries()) {
    if (used.has(i)) assert.deepEqual(home,center)
    else assert.deepEqual(points[i],home)
  }
  // Twelve tips already exceed a 3x3 cell. With spokes the exclusion
  // rules out radius two as well. Only the bare rings fit that budget.
  const upper=Math.max(...delta.flat().map(Math.abs))
  const exclusion=shellExclusion(raw,graph,base)
  if (axes) {
    assert.equal(exclusion.lower,3)
    assert.deepEqual(exclusion.counts,axes===1?[300,4880,12028,6428,536,0]:[1,2,0])
  } else assert.equal(exclusion,null)
  assert.equal(upper,axes?3:2)
  // placeShells returns only points. The nearest bulge must still work
  // for every use of each atom, including both directions of a copy.
  for (const [i,{uses}] of graph.edges.entries()) for (const {source,reverse} of uses) {
    const c=raw[source],sign=c.clockwise===reverse?1:-1
    assert.equal(base.bulges[i],Array.isArray(c)?0:sign*(axes===2?quarter:1))
  }
  assert.deepEqual(auditRoundedEmbedding(graph,{points,bulges:base.bulges}).topology,network.topology)
  return checkLayout(row,axes,tips,delta)
}

test('sqrt(2)-1 lies between the quarter bulge and its upper rounding midpoint',()=>{
  const scale=1n<<55n,n=scale+BigInt(quarter*2**55)
  assert.ok(n*n<2n*scale**2n && 2n*scale**2n<(n+1n)**2n)
})

for (const [name,axes] of [['shells',0],['shells-seam',1],['shells-cross',2],['shells-copies',2]]) {
  test(name+' preserves nesting and embedding in both directions and under relabeling',async()=>{
    const raw=fixtures.get(name),layout=await check(raw,axes)
    assert.deepEqual(await check(fixtures.get(name+'/reverse'),axes),layout)
    // Independently mix windings, source order and storage directions.
    // The new center also tests stepping on the negative x axis.
    const mixed=raw.map((c,i)=>Array.isArray(c)?
      [c[3]-2*O,c[4],0,c[0]-2*O,c[1]]:
      {...c,center:[-O,O,0],clockwise:i%3?c.clockwise:!c.clockwise})
    const shuffled=mixed.filter((_,i)=>i%2).concat(mixed.filter((_,i)=>!(i%2)).reverse())
    assert.deepEqual(await check(shuffled,axes,true),layout)
  })
}

test('a two-step nested placement becomes invalid when its tips are joined along the seam',async()=>{
  const bare=await sample(stack),seam=await sample(fixtures.get('shells-seam'))
  const src=rings(bare,0),dst=rings(seam,1)
  const points=seam.base.points.slice()
  for (const [i,ids] of dst.entries()) ids.forEach((id,j)=>points[id]=bare.points[src[i][j]])
  const delta=displacement({points,base:seam.base})
  assert.equal(Math.max(...delta.flat().map(Math.abs)),2)
  // From a tip P with antipode Q, a segment towards H starts strictly
  // inside the disk if (P-Q).(H-P)<0. Its other end is on a larger ring.
  assert.ok(dst.slice(1).some(([h],i)=>{
    const [p,q]=dst[i]
    return dot(sub(delta[p],delta[q]),sub(delta[h],delta[p]))<0
  }))
  assert.throws(()=>auditRoundedEmbedding(seam.graph,{points,bulges:seam.base.bulges}),
    /rounded non-vertex contact/)
})

test('unsupported inputs and blocked layouts return no placement on verified graphs',async()=>{
  const [outer,...rest]=stack
  for (const [why,raw] of [
    ['five layers',rest],
    ['different center',[{...outer,center:[O+Q,O,0]},...rest]],
    ['tips outside the cell',[{...outer,radius:Q},...rest]],
    ['trimmed circle',[{...outer,startAngle:0,endAngle:Math.PI},...rest]],
    ['vertical only',[...stack,[O,O-1,0,O,O+1]]],
    ['offset line',[...stack,[O-1,O+Q,0,O+1,O+Q]]],
    ['curved diameter',[...stack,[O-1,O,1,O+1,O]]],
    ['blocked seam',[...stack,[O-Q,O,0,O+Q,O]]],
    ['short outer spokes',[...stack,[O-4*Q,O,0,O+4*Q,O]]]
  ]) assert.equal((await sample(raw)).points,null,why)
})

test('unequal spacings permit an axial fallback outside the square lattice proof',async()=>{
  const y=O/2
  const circles=stack.map(c=>({...c,center:[O,y,0],radius:c.radius/2}))
  const raw=[...circles,[O-1,y,0,O+1,y],[O,y-1,0,O,y+1]]
  const row=await sample(raw)
  const {graph,base,network,points}=row
  assert.ok(points)
  assert.equal(shellExclusion(raw,graph,base),null)
  const delta=displacement(row,[Q,Q/2])
  for (const [i,ids] of rings(row,2).entries()) {
    const r=i+1
    assert.deepEqual(ids.map(id=>delta[id]),[[-r,0],[0,-r],[r,0],[0,r]])
  }
  assert.deepEqual(auditRoundedEmbedding(graph,{points,bulges:base.bulges}).topology,network.topology)
})
