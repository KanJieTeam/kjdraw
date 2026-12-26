import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

const n=process.env.KJDRAW_LARGE_NETWORK==='1'?4096:64
const line=(...path)=>[
  {start:[...path[0],0],end:[...path.at(-1),0],bulge:0},path,
]
const upper=(radius,...cuts)=>[
  {center:[0,0,0],radius,startAngle:0,endAngle:Math.PI,clockwise:false},
  [[radius,0],...cuts,[-radius,0]],
]

// All expected points are integral, including the 3-4-5 contacts.
function key(p,exponent) {
  const r=BigInt(p.r), root=BigInt(Math.sqrt(Number(r)))
  assert.equal(root*root,r)
  const den=BigInt(p.w)<<BigInt(-exponent)
  function coord(a,b) {
    const num=BigInt(a)+BigInt(b)*root
    assert.equal(num%den,0n)
    return num/den
  }
  return [coord(p.x,p.u),coord(p.y,p.v)].join(',')
}

async function check(rows,points,edges,components) {
  const input=rows.map(([s])=>s)
  const g=await computeAlgebraicNetwork(input)
  assert.deepEqual(g.sources,input)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,g.faces[0].holes.length],
    [points,edges,components,1,components])
  const keys=g.points.map(p=>key(p,g.exponent))
  assert.equal(new Set(keys).size,points)
  // Match oriented spans per source, including every copy on a shared edge.
  const expected=rows.map(([,path])=>new Set(path.slice(1).map((b,i)=>path[i]+'>'+b)))
  for (const {from,to,uses} of g.edges) {
    assert.ok(uses.length)
    for (const {source,reverse,half} of uses) {
      assert.equal(half,input[source].center?1:undefined)
      const [a,b]=reverse?[to,from]:[from,to]
      assert.ok(expected[source].delete(keys[a]+'>'+keys[b]),'unexpected span on source '+source)
    }
  }
  assert.ok(expected.every(spans=>spans.size===0))
}

test('a long collinear chain retains reversed overlaps among short chains and concentric arcs',async()=>{
  const rows=[], cx=3*(n+1), y=4*(n+1)
  for (let i=0;i<n;i++) {
    // Adjacent segments overlap by one. The last x+2 cut comes from the
    // innermost arc at (cx,y) instead of the start of a following segment.
    const x=cx-2*n+2*i
    const path=(i?[x,x+1,x+2,x+3]:[x,x+2,x+3]).map(t=>[t,y])
    if (i%2) path.reverse()
    const h=i+1, r=5*(n+h)
    rows.push(i?upper(r):upper(r,[cx,y]),
      line([0,h],[1,h],[2,h]),line(...path),line([3,h],[2,h],[1,h]))
    if (i===n-1) rows.push(line(...path.toReversed()))
  }
  await check(rows,8*n+1,6*n+1,2*n)
})

test('two interleaved line directions touch opposite sides of the outer semicircle',async()=>{
  const rows=[]
  for (let j=0;j<n;j++) {
    // 3*sign*x + 4*y = 50n + 4j. Only j=0 reaches radius 10n.
    const segment=sign=>{
      const a=[sign*2*n,11*n+j], b=[sign*14*n,2*n+j]
      return j?line(a,b):line(a,[sign*6*n,8*n],b)
    }
    const r=5*(n+j+1)
    rows.push(segment(-1),j===n-1?upper(r,[6*n,8*n],[-6*n,8*n]):upper(r),segment(1))
  }
  await check(rows,6*n+2,3*n+4,3*n-2)
})

test('short lines of distinct slopes cross only their matching nested semicircle',async()=>{
  for (const offset of [0,0.25]) {
    const rows=[]
    for (let i=0;i<n;i++) {
      const radius=10*n+i, slope=1/256+i/2**20
      const point=x=>[x,radius+offset+x*slope,0]
      rows.push({center:[(i%2)/8,0,0],radius,startAngle:0,endAngle:Math.PI,clockwise:false},
        {start:point(-0.5),end:point(0.5),bulge:0})
    }
    // At zero offset the left tip is inside and the right tip outside.
    // Raising the line by 1/4 clears this arc but stays below the next.
    const hits=offset===0?n:0
    const g=await computeAlgebraicNetwork(rows)
    assert.deepEqual(g.sources,rows)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
      [4*n+hits,2*n+2*hits,2*n-hits,1])
    const at=g.points.map(()=>[]), counts=rows.map(()=>0)
    for (const {from,to,uses} of g.edges) {
      assert.equal(uses.length,1)
      const [{source}]=uses
      counts[source]++
      at[from].push(source)
      at[to].push(source)
    }
    assert.ok(counts.every(c=>c===(hits?2:1)))
    const cuts=at.filter(ids=>ids.length!==1).map(ids=>ids.sort((a,b)=>a-b))
    cuts.sort((a,b)=>a[0]-b[0])
    assert.deepEqual(cuts,Array.from({length:hits},(_,i)=>[2*i,2*i,2*i+1,2*i+1]))
  }
})

test('nested semicircles share the origin with or without 15 distinct interior tangencies',async()=>{
  for (const [count,k] of [[511,0],[511,15],[512,0]]) {
    const arcs=[], lines=[]
    for (let i=0;i<count;i++) {
      const m=1024+i, r=5*m, path=[[r,-r]]
      // At (3m,-m) the radius (3m,4m) is normal to the short segment.
      if (i<k) {
        const p=[3*m,-m]
        path.push(p)
        lines.push(line([3*m-4,-m+3],p,[3*m+4,-m-3]))
      }
      path.push([0,0],[-r,-r])
      arcs.push([{center:[0,-r,0],radius:r,startAngle:0,endAngle:Math.PI,clockwise:false},path])
    }
    const edges=2*count+3*k
    await check([...arcs,...lines],edges+1,edges,1)
  }
})
