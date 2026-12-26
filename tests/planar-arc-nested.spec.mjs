import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

const half=(x,y,radius,clockwise=false)=>({
  center:[x,y,0],radius,startAngle:0,endAngle:Math.PI,clockwise,
})
const line=(a,b)=>({start:[...a,0],end:[...b,0],bulge:0})

async function verify(rows,expected) {
  const g=await computeAlgebraicNetwork(rows)
  assert.deepEqual(g.sources,rows)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],expected)
  const paths=rows.map(()=>new Map())
  for (const {from,to,uses} of g.edges) {
    assert.equal(uses.length,1)
    const [{source,reverse}]=uses
    paths[source].set(reverse?to:from,reverse?from:to)
  }
  return {g,paths}
}

test('short parallel segments cross exactly two alternating nested supports',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?4096:64,rows=[]
  for (let i=0;i<n;i++) {
    // Centers move by 5/16 orthogonally to (3,4). Radii grow by 5.
    // Each pair of segments reaches just its own two consecutive radii.
    const b=i%2,a=10*n+i-b,d=i/(4*n)
    const p=t=>[3*(a+t)+d,4*(a+t)-.75*d]
    rows.push(half(b/4,b?-3/16:0,5*(10*n+i)),line(p(-.25),p(1.25)))
  }
  const {g,paths}=await verify(rows,[6*n,6*n,n,n/2+1])
  assert.ok(paths.every(path=>path.size===3))
  assert.equal(g.faces[0].holes.length,n/2)
  const cells=new Set()
  for (const {shell,holes} of g.faces.slice(1)) {
    assert.equal(holes.length,0)
    const ids=g.walks[shell].map(d=>g.edges[d>>1].uses[0].source).sort((a,b)=>a-b)
    const [i]=ids
    assert.equal(i%4,0)
    assert.deepEqual(ids,[i,i+1,i+2,i+3])
    cells.add(i)
  }
  assert.equal(cells.size,n/2)
})

test('a common internal tangency survives intervening inactive semicircles',async()=>{
  const n=64
  for (const tangent of [false,true]) {
    const rows=[]
    for (let i=1;i<=n;i++) {
      // All disks touch at the origin. Every even trim omits that point.
      // 3x+4y=4h is strictly outside except for the optional tangent.
      const h=i-Number(tangent)
      const p=x=>[x,h-3*x/4]
      rows.push(half(-3*i,-4*i,5*i,i%2===0),line(p(-12*n),p(12*n)))
    }
    const incident=n/2+Number(tangent)
    for (const input of [rows,rows.toReversed()]) {
      const {g,paths}=await verify(input,[4*n+1,2*n+incident,2*n+1-incident,1])
      const id=g.points.findIndex(p=>!BigInt(p.x) && !BigInt(p.y) &&
        (!BigInt(p.r) || (!BigInt(p.u) && !BigInt(p.v))))
      assert.ok(id>=0)
      for (const [i,source] of input.entries()) {
        const hit=source.center?!source.clockwise:tangent && source===rows[1]
        assert.equal(paths[i].size,1+Number(hit))
        assert.equal(paths[i].has(id),hit)
        assert.equal([...paths[i].values()].includes(id),hit)
      }
    }
  }
})

test('a moving perpendicular foot retains a zero-width contact interval',async()=>{
  // The first disk touches y=0 at x=0. The second crosses at -1 and 5.
  // The third contains the whole segment. The feet move 0 -> 2 -> -3.
  for (const a of [-1-2**-52,-1,-1+2**-53]) {
    const rows=[half(0,-1,1),half(2,-4,5),half(-3,-5,11),line([a,0],[1,0])]
    for (let i=0;i<40;i++) {
      const y=4+i/32
      rows.push(half(i%2,0,30+3*i),line([12,y],[13,y]))
    }
    const m=rows.length,inside=Number(a< -1),hit=Number(a<= -1)
    const {paths}=await verify(rows,[2*m+1+inside,m+2+inside+hit,m-1-hit,1])
    assert.deepEqual(paths.slice(0,4).map(p=>p.size),[2,1+hit,1,2+inside])
    assert.ok(paths.slice(4).every(path=>path.size===1))
  }
})

test('adding smaller tangent circles preserves the original contact encoding',async()=>{
  // The two original circles touch at (13,-17). Inserting the other
  // radii into the sweep must preserve the source pair used for that point.
  const rows=Array.from({length:64},(_,i)=>{
    const m=(i+2)%64+1
    return half(13-3*m,-17-4*m,5*m)
  })
  const base=await computeAlgebraicNetwork(rows.slice(0,2))
  const {g}=await verify(rows,[129,128,1,1])
  function contact({points,angleBounds}) {
    const tips=new Set(angleBounds.flatMap(b=>[b.start,b.end]))
    const common=points.filter((_,i)=>!tips.has(i))
    assert.equal(common.length,1)
    return common[0]
  }
  assert.equal(g.exponent,base.exponent)
  assert.deepEqual(contact(g),contact(base))
})

test('a crossing support retains contacts with both neighbors of a nested chain',async()=>{
  const n=64,rows=[]
  for (let i=0;i<n;i++) {
    const r=10*n+i,p=x=>[x,r+x*(1/256+i/2**20)]
    rows.push(half(i%2/8,0,r),line(p(-.5),p(.5)))
  }
  // The extra center is 1 and 7/8 away from the alternating centers.
  // Only the two neighbors at a radius difference of 1/2 can cross it.
  const extra=half(1,0,10.5*n+.5)
  rows.push(extra)
  for (const input of [rows,rows.toReversed()]) {
    const {paths}=await verify(input,[5*n+4,4*n+5,n-1,1])
    const path=s=>paths[input.indexOf(s)]
    assert.equal(path(extra).size,3)
    for (let i=0;i<n;i++) {
      const arc=path(rows[2*i]),segment=path(rows[2*i+1])
      const hit=i===n/2 || i===n/2+1
      assert.equal(segment.size,2)
      assert.equal(arc.size,2+Number(hit))
      assert.equal([...arc.keys()].filter(p=>segment.has(p)).length,1)
      assert.equal([...arc.keys()].filter(p=>path(extra).has(p)).length,Number(hit))
    }
  }
})

test('a dense grid inside nested supports counts only actual source subdivisions',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?255:64,m=2*(n+1),rows=[]
  for (let i=1;i<=n;i++) {
    rows.push(line([.5,i],[n+.5,i]),line([i,n+.5],[i,.5]))
  }
  for (let i=0;i<m;i++) rows.push(half(i%2/8,0,1000+i))
  // Each of the 2n lines crosses n others. All segments are inside
  // every disk. The total is 2(n+1)^2, reaching 131072 at n=255.
  const cells=(n-1)**2
  const {g,paths}=await verify(rows,[4*n+n*n+2*m,2*(n+1)**2,cells+1+m,cells+1])
  assert.equal(g.faces[0].holes.length,m+1)
  assert.ok(paths.every((p,i)=>p.size===(i<2*n?n+1:1)))
  for (const {shell,holes} of g.faces.slice(1)) {
    assert.equal(holes.length,0)
    assert.equal(g.walks[shell].length,4)
  }
  if (n===255) await assert.rejects(computeAlgebraicNetwork([...rows,half(0,0,2000)]),
    e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})
