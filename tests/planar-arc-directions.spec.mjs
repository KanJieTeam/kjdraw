import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

const upper=(x,radius)=>({center:[x,0,0],radius,startAngle:0,endAngle:Math.PI,clockwise:false})
const segment=(p,d)=>({start:p(-d),end:p(d),bulge:0})

function fan(n,side,slope=i=>i) {
  const rows=[]
  for (let i=0;i<n;i++) {
    const p=t=>[t+6,(.75+slope(i)/(8*n))*(t-10*n)-2*i+side*2**-32,0]
    rows.push(upper(6*(i%2),5*(n+i+1)),segment(p,i%2?-20*n:20*n))
  }
  return rows
}

function incidence(g,points,edges,walks,faces=1) {
  // The disconnected components in these examples are all exterior.
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,g.faces[0].holes.length],
    [points,edges,walks,faces,walks-faces+1])
  const degree=new Uint32Array(points),count=new Uint32Array(g.sources.length)
  for (const {from,to,uses} of g.edges) {
    degree[from]++
    degree[to]++
    for (const {source} of uses) count[source]++
  }
  return {degree,count}
}

test('a fan of different slopes clears, touches or just crosses the outer arc',async()=>{
  for (const side of [-1,0,1]) {
    const large=side>0 && process.env.KJDRAW_LARGE_NETWORK==='1'
    const n=large?32768:512, rows=fan(n,side)
    // One vertical segment forces ordering on the y slab.
    const extra=Number(side===0)
    if (extra) rows.push({start:[6,.5,0],end:[6,1,0],bulge:0})
    const g=await computeAlgebraicNetwork(rows)
    // Only adjacent radii cross. Line zero reaches the right tip at
    // side=0, then cuts the interior while the tip stays distinct.
    const hit=Number(side>=0),cross=Number(side>0)
    const {degree,count}=incidence(g,5*n-1+cross+2*extra,4*n-2+hit+cross+extra,n+1-hit+extra)
    assert.equal(degree.filter(d=>d===4).length,n-1+cross)
    assert.equal(degree[g.angleBounds.at(-1).start],side===0?3:1)
    for (let i=0;i<n;i++) {
      assert.equal(count[2*i],i===0?2:i===n-1?2+cross:3)
      assert.equal(count[2*i+1],i===0?1+hit:1)
    }
    if (extra) assert.equal(count[2*n],1)
    if (large) {
      const isolated={start:[30*n,0,0],end:[30*n,1,0],bulge:0}
      await assert.rejects(computeAlgebraicNetwork([...rows,isolated]),
        e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
    }
  }
})

test('two parallel families amid varying slopes retain transverse and reversed coincident cuts',async()=>{
  const n=1024,rows=fan(n,1,i=>i<n/2?Math.floor(4*i/n):i-n/2+2)
  // Far above the arcs, two segments from different families cross at (0,20n).
  const p=t=>[t,20*n+.75*t,0]
  rows.push(segment(p,8),segment(p,-8),segment(t=>[t,20*n+(.75+1/(8*n))*t,0],-8))
  const g=await computeAlgebraicNetwork(rows)
  const {degree,count}=incidence(g,5*n+5,4*n+4,n+1)
  assert.equal(degree.filter(d=>d===4).length,n+1)
  assert.deepEqual([...count.slice(2*n)],[2,2,2])
  const shared=g.edges.filter(e=>e.uses.length>1)
  assert.equal(shared.length,2)
  for (const {uses} of shared) {
    assert.deepEqual(uses.map(u=>u.source),[2*n,2*n+1])
    assert.notEqual(uses[0].reverse,uses[1].reverse)
  }
})

test('a horizontal, a vertical and two diagonals share one cut inside a fan',async()=>{
  const n=512,rows=fan(n,0)
  // Both coordinate axes and the shears x+y, x+2y collapse a segment.
  rows.push({start:[6,.5,0],end:[6,1,0],bulge:0},{start:[5,.75,0],end:[7,.75,0],bulge:0})
  for (const j of [1,2]) rows.push(segment(t=>[6+j*t,.75-t,0],1))
  const g=await computeAlgebraicNetwork(rows)
  const {degree,count}=incidence(g,5*n+8,4*n+7,n+1)
  assert.deepEqual([...count.slice(2*n)],[2,2,2,2])
  assert.equal(degree.filter(d=>d===8).length,1)
  const p=g.points[degree.indexOf(8)],w=BigInt(p.w)<<BigInt(-g.exponent)
  assert.equal(BigInt(p.r),0n)
  assert.equal(BigInt(p.x),6n*w)
  assert.equal(4n*BigInt(p.y),3n*w)
})

function concurrent(n,interior) {
  const rows=[]
  for (let i=0;i<n;i++) {
    const p=t=>[t+6,(.75+i/(8*n))*(t-10*n),0]
    const a=p(-20*n),b=p(i<interior?20*n:10*n)
    rows.push(upper(6*(i%2),5*(n+i+1)),{start:i%2?a:b,end:i%2?b:a,bulge:0})
  }
  return rows
}

test('concurrent lines share an arc tip with zero, odd or even interior cut counts',async()=>{
  const n=1024
  for (const interior of [0,n-1,n]) {
    const g=await computeAlgebraicNetwork(concurrent(n,interior))
    const {degree,count}=incidence(g,4*n-1+interior,4*n-2+interior,1)
    const tip=g.angleBounds.at(-1).start
    assert.equal(degree[tip],1+n+interior)
    assert.equal(degree.filter(d=>d===4).length,n-1)
    for (let i=0;i<n;i++) assert.equal(count[2*i+1],i<interior?2:1)
  }
})

test('a shared tip on the second segment preserves the first rational cut witness',async()=>{
  const rows=[]
  for (let u=17;u<81;u++) {
    const v=2*u+1
    rows.push({start:u===18?[160,0,0]:[160-u,-v,0],end:[160+2*u,2*v,0],bulge:0})
  }
  for (let i=0;i<16;i++) rows.push(upper(i%2?0:-6,5*(17+i)))
  const g=await computeAlgebraicNetwork(rows)
  const id=g.angleBounds.at(-1).start
  // The first two segments have determinant 6. Skipping the tip
  // witness in favor of the third segment changes the denominator to 18.
  assert.deepEqual(g.points[id],{x:'960',y:'0',u:'0',v:'0',r:'0',w:'6'})
  assert.equal(g.edges.filter(e=>e.from===id || e.to===id).length,128)
})

test('a partial line junction retains an overlapping extension and a transversal cutting the outer arc',async()=>{
  const n=512,fan=concurrent(n,0)
  // The extension overlaps the first ray up to the common arc tip.
  // The transversal cuts each ray once, including the overlap, and
  // only the outer circle reaches its x coordinate.
  const extension={start:[10*n+2,-3,0],end:[10*n+10,3,0],bulge:0}
  const cross={start:[10*n+4,-4,0],end:[10*n+4,n,0],bulge:0}
  for (const rows of [[...fan,extension,cross],[cross,extension,...fan]]) {
    const g=await computeAlgebraicNetwork(rows)
    const {count}=incidence(g,5*n+4,6*n+3,n+1,n+1)
    assert.equal(count[rows.indexOf(cross)],n+2)
    assert.equal(count[rows.indexOf(extension)],3)
    assert.equal(count[rows.indexOf(fan[1])],3)
    const shared=g.edges.filter(e=>e.uses.length>1)
    assert.equal(shared.length,2)
    for (const {uses} of shared) {
      assert.deepEqual(new Set(uses.map(u=>rows[u.source])),new Set([fan[1],extension]))
      assert.notEqual(uses[0].reverse,uses[1].reverse)
    }
  }
})

test('two concurrent families meet each other at interior cuts and shared tips up to the subdivision limit',async()=>{
  const large=process.env.KJDRAW_LARGE_NETWORK==='1'
  const n=large?508:60,m=n/2,k=large?22:4,rows=[]
  for (let i=0;i<n;i++) {
    const p=t=>[t+6,(.75+i/4096)*(t-10*n)-(i<m?0:10*n*k/4096),0]
    rows.push(upper(6*(i%2),5*(n+i+1)),segment(p,20*n))
  }
  const isolated=i=>({start:[100000+i,0,0],end:[100000+i,1,0],bulge:0})
  for (let i=0;i<8;i++) rows.push(isolated(i))
  // Lines i < m <= j intersect at t=10n+10nk/(j-i). For j-i=k the
  // two right endpoints coincide. Only j-i>k gives interior cuts.
  const crossings=m*m-k*(k+1)/2
  // Adjacent arcs cross once. The first junction is already an arc
  // tip, the second adds a vertex. Eight isolated edges add 16 tips.
  const points=5*n+crossings-k+16,edges=5*n-2+2*crossings+8
  const faces=edges-points+10
  const g=await computeAlgebraicNetwork(rows)
  const {count,degree}=incidence(g,points,edges,faces+8,faces)
  assert.ok(g.edges.every(e=>e.uses.length===1))
  for (let i=0;i<n;i++) {
    const cuts=i<m?n-Math.max(m,i+k+1):Math.min(m,i-k)
    assert.equal(count[2*i+1],2+cuts)
    assert.equal(count[2*i],i===0||i===n-1?2:3)
  }
  assert.ok(count.slice(2*n).every(v=>v===1))
  assert.equal(degree.filter(d=>d===4).length,crossings+n-1)
  assert.equal(degree.filter(d=>d===2).length,k)
  assert.equal(degree[g.angleBounds.at(-1).start],n+1)
  assert.equal(degree.filter(d=>d===n).length,1)
  if (large) {
    assert.equal(edges,131072)
    await assert.rejects(computeAlgebraicNetwork([...rows,isolated(8)]),
      e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
  }
})

// Group j ends at (10n+6,-j). The slopes in the next group are
// larger, keeping all groups strictly separated left of the tips.
function interleaved(n,groups) {
  const rows=[]
  for (let i=0;i<n;i++) {
    const j=i%groups,p=t=>[t+6,(.75+(j*n+i)/(64*n))*(t-10*n)-j,0]
    rows.push(upper(6*(i%2),5*(n+i+1)),{start:p(-20*n),end:p(10*n),bulge:0})
  }
  return rows
}

test('interleaved junctions coexist with a large parallel family inside the arcs',async()=>{
  const large=process.env.KJDRAW_LARGE_NETWORK==='1'
  const n=large?16384:1024,k=5,q=large?65538:9,rows=interleaved(n,k)
  const isolated=i=>({start:[i,.5,0],end:[i,1,0],bulge:0})
  for (let i=0;i<q;i++) rows.push(isolated(i))
  const g=await computeAlgebraicNetwork(rows)
  const {count,degree}=incidence(g,4*n-2+k+2*q,4*n-2+q,k+q)
  assert.equal(degree.filter(d=>d===4).length,n-1)
  assert.equal(degree.filter(d=>d>4).length,k)
  assert.equal(degree[g.angleBounds.at(-1).start],Math.ceil(n/k)+1)
  assert.ok(count.every((v,i)=>v===(i>=2*n||i%2?1:i===0||i===2*n-2?2:3)))
  if (large) {
    assert.equal(g.edges.length,131072)
    await assert.rejects(computeAlgebraicNetwork([...rows,isolated(q)]),
      e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
  }
})

test('transversals through and beside three junctions split both uses of a reversed overlap',async()=>{
  const n=512,x=10*n+6,fan=interleaved(n,3)
  // The first vertical meets three junctions. Each other vertical
  // cuts every ray, but only the outer arc reaches its x coordinate.
  const cross=Array.from({length:9},(_,j)=>({start:[x-j/16,-6,0],end:[x-j/16,n,0],bulge:0}))
  const overlap={start:[x+1,.75,0],end:[x-1,-.75,0],bulge:0}
  for (const rows of [[...fan,...cross,overlap],[overlap,...cross,...fan]]) {
    const g=await computeAlgebraicNetwork(rows)
    const {count,degree}=incidence(g,12*n+29,20*n+28,8*n+1,8*n+1)
    assert.equal(degree.filter(v=>v===4).length,n-1+8*(n+1))
    assert.equal(degree[g.angleBounds.at(-1).start],Math.ceil(n/3)+4)
    assert.equal(count[rows.indexOf(cross[0])],4)
    for (const e of cross.slice(1)) assert.equal(count[rows.indexOf(e)],n+2)
    assert.equal(count[rows.indexOf(overlap)],10)
    assert.equal(count[rows.indexOf(fan[1])],10)
    const shared=g.edges.filter(e=>e.uses.length>1)
    assert.equal(shared.length,9)
    for (const {uses} of shared) {
      assert.deepEqual(new Set(uses.map(u=>rows[u.source])),new Set([fan[1],overlap]))
      assert.notEqual(uses[0].reverse,uses[1].reverse)
    }
  }
})

test('interleaved interior junctions retain the earlier vertical and tip witness',async()=>{
  const rows=[]
  for (let i=0;i<17;i++) rows.push(upper(i%2?-6:0,5*(17+i+1)))
  for (let i=0;i<520;i++) {
    const u=18+i,v=2*u+1,y=-2*(i%4)
    rows.push({start:[170-u,y-v,0],end:i%5===2?[170,y,0]:[170+2*u,y+2*v,0],bulge:0})
  }
  for (let i=0;i<3;i++) rows.push({start:[170-i,-5,0],end:[170-i,3,0],bulge:0})
  // With the vertical first, its earliest incident ray at y=-2 ends
  // at the junction. Their determinant is 8*(18+517).
  const g=await computeAlgebraicNetwork(rows.reverse())
  const at=g.points.filter(p=>BigInt(p.x)===170n*BigInt(p.w) && BigInt(p.y)===-2n*BigInt(p.w))
  assert.equal(g.exponent,0)
  assert.deepEqual(at,[{x:'727600',y:'-8560',u:'0',v:'0',r:'0',w:'4280'}])
})

test('a short arc between consecutive integer projection offsets still intersects a finite segment',async()=>{
  const n=160,rows=[]
  for (let i=0;i<n;i++) {
    const p=t=>[5*(t+6),5*((3*t-30*n)/4-i)+(i%5)*Math.sign(t),0]
    rows.push(upper(30*(i%2),25*(n+i+1)),segment(p,i%2?-20*n:20*n))
  }
  // On the sum of the consistently oriented chord normals the entire
  // short arc projects strictly between 15781505 and 15781506.
  const t=Math.acos(.4)
  for (const d of [2**-38,-(2**-38)]) {
    const arc={...upper(0,5),startAngle:t-d,endAngle:t+d,clockwise:d<0}
    const line={start:[2,4,0],end:[2,5,0],bulge:0}
    const g=await computeAlgebraicNetwork([...rows,arc,line])
    const {degree,count}=incidence(g,5*n+4,4*n+3,n+1)
    assert.deepEqual([...count.slice(2*n)],[2,2])
    const ids=new Set()
    for (const e of g.edges) if (e.uses[0].source>=2*n) {
      for (const i of [e.from,e.to]) if (degree[i]===4) ids.add(i)
    }
    assert.equal(ids.size,1)
    const p=g.points[[...ids][0]],w=BigInt(p.w)<<BigInt(-g.exponent)
    assert.equal(BigInt(p.u),0n)
    assert.equal(BigInt(p.x),2n*w)
    assert.equal(BigInt(p.y),0n)
    assert.ok(BigInt(p.v)>0n)
    assert.equal(BigInt(p.v)**2n*BigInt(p.r),21n*w*w)
  }
})
