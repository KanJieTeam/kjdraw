import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const half=(h,radius,side,swap=false)=>({center:swap?[h,0,0]:[0,h,0],radius,
  startAngle:swap?-Math.PI/2:0,endAngle:swap?Math.PI/2:Math.PI,clockwise:side<0})
const line=(start,end)=>({start,end,bulge:0})

function incidence(g,points,edges,walks,faces,shared=0,innerHoles=0) {
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,g.faces[0].holes.length],
    [points,edges,walks,faces,walks-faces+1-innerHoles])
  assert.equal(g.faces.slice(1).reduce((n,f)=>n+f.holes.length,0),innerHoles)
  const degree=new Uint32Array(points),count=new Uint32Array(g.sources.length)
  for (const {from,to,uses} of g.edges) {
    degree[from]++
    degree[to]++
    shared-=uses.length-1
    for (const {source} of uses) count[source]++
  }
  assert.equal(shared,0)
  return {degree,count}
}

test('short segments cross, touch or miss only their own translated semicircle',async()=>{
  for (const side of [1,-1]) for (const k of [-1,0,1]) {
    const large=process.env.KJDRAW_LARGE_NETWORK==='1' && side===1 && k===0
    const n=large?32768:128,r=2*n,rows=[]
    for (let i=0;i<n;i++) {
      const h=(37*i)%n,y=side*(h+r+k*2**-32),t=i%2?-1:1
      rows.push(half(side*h,r,side),line([-t,y,0],[t,y,0]))
    }
    const g=await computeAlgebraicNetwork(rows),cuts=1-k
    const {degree,count}=incidence(g,(4+cuts)*n,(2+2*cuts)*n,k?2*n:n,k<0?n+1:1)
    assert.equal(degree.filter(d=>d===4).length,n*cuts)
    assert.ok(count.every(c=>c===1+cuts))
    if (large) {
      const isolated=line([3*r,0,0],[3*r,1,0])
      await assert.rejects(computeAlgebraicNetwork([...rows,isolated]),
        e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
    }
  }
})

test('clipped and vertical segments retain endpoint contacts and respect reversed degree trims',async()=>{
  const n=64,r=320
  for (const side of [1,-1]) for (const end of [120,135]) {
    const p=(x,y)=>[7+x,side*(y-32),0],rows=[]
    for (let i=0;i<n;i++) {
      const h=(37*i)%n
      let a=90*side,b=(h===n-1?end:180)*side
      if (h%2) [a,b]=[b,a]
      rows.push({center:p(0,h),radius:r,startAngleDegrees:a,endAngleDegrees:b,
        startAngle:a*Math.PI/180,endAngle:b*Math.PI/180,clockwise:b<a})
    }
    // The tangent at (-3r/5,4r/5) reaches only the highest support.
    // The vertical line joins every untrimmed left tip to its neighbors.
    const tangent=x=>p(x,n-1+(5*r+3*x)/4)
    rows.push(line(tangent(0),tangent(-2*r)),line(p(-r,-1),p(-r,n+1)),line(p(-r-1,0),p(-r+1,0)))
    const g=await computeAlgebraicNetwork(rows),hit=Number(end===135)
    const {degree,count}=incidence(g,2*n+6+hit,2*n+3+2*hit,3-hit,1)
    assert.equal(degree.filter(d=>d===3).length,n-2)
    assert.equal(degree.filter(d=>d===5).length,1)
    assert.equal(degree.filter(d=>d===4).length,hit)
    assert.deepEqual([...count.slice(n)],[1+hit,n,2])
    if (hit) {
      const q=g.points[degree.indexOf(4)]
      assert.equal(g.exponent,0)
      assert.equal(q.r,'0')
      assert.equal(BigInt(q.x),-185n*BigInt(q.w))
      assert.equal(BigInt(q.y),BigInt(side)*287n*BigInt(q.w))
    }
    const raw=rows.map(v=>v.start?[v.start[0],v.start[1],0,v.end[0],v.end[1]]:v)
    for (const check of [checkNetwork,auditNetwork]) check(raw,structuredClone(g))
  }
})

test('one opposing semicircle crosses both sides of every translated upper half',async()=>{
  const large=process.env.KJDRAW_LARGE_NETWORK==='1'
  const n=large?26214:64,rows=Array.from({length:n+1},(_,i)=>half(i,2*n,i===n?-1:1))
  const g=await computeAlgebraicNetwork(rows)
  const {degree,count}=incidence(g,4*n+2,5*n+1,n+1,n+1)
  assert.equal(degree.filter(d=>d===4).length,2*n)
  assert.ok(count.slice(0,n).every(c=>c===3))
  assert.equal(count[n],2*n+1)
  if (large) {
    const isolated=y=>line([3*n,y,0],[3*n,y+1,0])
    const atLimit=await computeAlgebraicNetwork([...rows,isolated(0)])
    incidence(atLimit,4*n+4,131072,n+2,n+1)
    await assert.rejects(computeAlgebraicNetwork([...rows,isolated(0),isolated(3)]),
      e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
  }
})

test('the opposing branch includes exact external tangency along both translation axes',async()=>{
  const n=64,r=128
  for (const swap of [false,true]) for (const k of [-1,0,1]) {
    const rows=Array.from({length:n},(_,i)=>half(i,r,1,swap))
    rows.push(half(n-1+2*r+k*2**-32,r,-1,swap))
    const g=await computeAlgebraicNetwork(rows),hits=1-k,pieces=swap?2:1
    // A horizontal external tangency merges two existing seam points.
    const seam=Number(swap && k===0),cuts=hits-seam
    const {degree,count}=incidence(g,(pieces+1)*(n+1)+cuts-seam,
      pieces*(n+1)+2*cuts,k?n+1:n,k<0?2:1)
    assert.equal(degree.filter(d=>d===4).length,hits)
    assert.ok(count.every((c,i)=>c===pieces+(i<n-1?0:cuts)))
    for (const check of [checkNetwork,auditNetwork]) check(rows,structuredClone(g))
  }
})

test('opposing halves with equal centers share their tips and preserve a reversed copy',async()=>{
  const n=64,r=128
  for (const swap of [false,true]) {
    const rows=Array.from({length:n},(_,i)=>half(i,r,1,swap)),a=rows[n-1]
    rows.push(half(n-1,r,-1,swap),{...a,startAngle:a.endAngle,endAngle:a.startAngle,clockwise:true})
    const g=await computeAlgebraicNetwork(rows),pieces=swap?2:1,extra=(pieces-1)*(n+1)
    const {degree,count}=incidence(g,4*n-2+extra,5*n-3+extra,n+1,n+1,pieces)
    assert.equal(degree.filter(d=>d===4).length,2*(n-1))
    assert.deepEqual([...count.slice(n-1)],[pieces,pieces+2*(n-1),pieces])
    const shared=g.edges.filter(e=>e.uses.length===2)
    assert.equal(shared.length,pieces)
    for (const {uses} of shared) {
      assert.deepEqual(uses.map(u=>u.source),[n-1,n+1])
      assert.notEqual(uses[0].reverse,uses[1].reverse)
    }
    for (const check of [checkNetwork,auditNetwork]) check(rows,structuredClone(g))
  }
})

test('horizontal translations keep the diameter seam at tangencies and between two close crossings',async()=>{
  const n=128,r=2*n
  for (const side of [1,-1]) for (const k of [-1,0,1]) for (const shift of [0,2**-40]) {
    const rows=[]
    for (let i=0;i<n;i++) {
      const h=(37*i)%n,x=side*(h+r+k*2**-32),t=i%2?-1:1
      rows.push({center:[side*h,(h%2)*shift,0],radius:r,startAngleDegrees:-90*t,endAngleDegrees:90*t,
        startAngle:-t*Math.PI/2,endAngle:t*Math.PI/2,clockwise:side*t<0},line([x,-t,0],[x,t,0]))
    }
    // A tangent cuts only the segment. The native half already has
    // two pieces meeting at the diameter endpoint.
    const g=await computeAlgebraicNetwork(rows),extra=k<0?2:0,cuts=1-k
    const {degree,count}=incidence(g,(5+extra)*n,(3+extra+cuts)*n,k?2*n:n,k<0?n+1:1)
    assert.equal(degree.filter(d=>d===4).length,n*cuts)
    assert.ok(count.every((c,i)=>c===(i%2?1+cuts:2+extra)))
  }
})

test('crossing the vertical diameter by one degree recovers four adjacent intersections',async()=>{
  const n=64,radius=128
  for (const end of [90,91]) {
    const rows=Array.from({length:n+1},(_,i)=>{
      const b=i===n?end:90
      return {center:[i,0,0],radius,startAngleDegrees:0,endAngleDegrees:b,
        startAngle:0,endAngle:b*Math.PI/180,clockwise:false}
    })
    // The intersection is on the perpendicular bisector. The last
    // tip reaches 128 sin(1°) to the left, between 2 and 2.5.
    const g=await computeAlgebraicNetwork(rows),cuts=end===90?0:4
    const {degree,count}=incidence(g,2*n+2+cuts,n+1+2*cuts,n+1-cuts,1)
    assert.equal(degree.filter(d=>d===4).length,cuts)
    assert.equal(count[n],1+cuts)
    assert.ok(count.slice(0,n).every((c,i)=>c===1+Number(n-i<=cuts)))
    for (const check of [checkNetwork,auditNetwork]) check(rows,structuredClone(g))
  }
})

test('oblique shifts with fixed or increasing radii keep both roots around a rational tangent',async()=>{
  // Alternate between two columns. Keep the displacement representable
  // even at the largest translated tangent in the budget case.
  const cases=[[1,1,false,0],[1,1,false,2**-24],[3,-4,false,2**-24],[5,5,true,0]]
  for (const [a,b,grow,shift] of cases) for (const k of [-1,0,1]) {
    const large=process.env.KJDRAW_LARGE_NETWORK==='1' && a===1 && shift>0 && k===0
    const n=large?32768:128,side=Math.sign(b),rows=[]
    for (let i=0;i<n;i++) {
      const h=(37*i)%n,x=a*h+(h%2)*shift,y=b*h,t=i%2?-1:1,m=grow?n+h:n,radius=5*m
      const p=u=>[x+3*m+u,y+side*(4*m-.75*u+k*2**-32),0]
      const end=side*Math.PI/2
      rows.push({center:[x,y,0],radius,startAngle:t>0?0:end,endAngle:t>0?end:0,
        clockwise:t*side<0},line(p(-t),p(t)))
    }
    const g=await computeAlgebraicNetwork(rows),cuts=1-k
    const {degree,count}=incidence(g,(4+cuts)*n,(2+2*cuts)*n,k?2*n:n,k<0?n+1:1)
    assert.equal(degree.filter(d=>d===4).length,n*cuts)
    assert.ok(count.every(c=>c===1+cuts))
  }
})

test('a clipped gap before a larger radius preserves the next tip and interior crossing',async()=>{
  const n=64
  for (const side of [1,-1]) {
    const rows=Array.from({length:n},(_,i)=>half(side*2*i,128+i,side))
    // At radius 128 the exposed segment consists of a single point
    // below the arc. At radius 129 it reaches the right diameter tip.
    rows.push(line([128,-side,0],[130,5*side,0]))
    const g=await computeAlgebraicNetwork(rows)
    const {degree,count}=incidence(g,2*n+3,n+4,n-1,1)
    assert.equal(degree[g.angleBounds[1].start],3)
    assert.equal(degree.filter(d=>d===4).length,1)
    assert.ok(count.every((c,i)=>c===(i===n?3:i===2?2:1)))
    const raw=[...rows.slice(0,n),[128,-side,0,130,5*side]]
    for (const check of [checkNetwork,auditNetwork]) check(raw,structuredClone(g))
  }
})

test('one decreasing radius restores two intersections between neighboring oblique quarters',async()=>{
  const n=64,rows=Array.from({length:n},(_,i)=>({
    center:[5*i,5*i,0],radius:5*(n+i),startAngle:0,endAngle:Math.PI/2,clockwise:false,
  }))
  rows[n-1].radius-=11
  const g=await computeAlgebraicNetwork(rows)
  const {degree,count}=incidence(g,2*n+2,n+4,n,2)
  assert.equal(degree.filter(d=>d===4).length,2)
  assert.ok(count.every((c,i)=>c===(i<n-2?1:3)))
  for (const check of [checkNetwork,auditNetwork]) check(rows,structuredClone(g))
})

test('diagonal translations use the exact diameter and fall back for an off-axis center',async()=>{
  const n=64,radius=128
  for (const h of [181,182,0]) {
    const rows=Array.from({length:n},(_,i)=>({center:[i,i,0],radius,
      startAngle:0,endAngle:Math.PI/2,clockwise:false}))
    const c=n-1+h
    // 181 sqrt(2) < 256 < 182 sqrt(2). Moving the final center
    // off the diagonal instead gives one crossing in the first quadrant.
    rows.push(h?{...rows[0],center:[c,c,0],startAngle:Math.PI,endAngle:3*Math.PI/2}
      :{...rows[0],center:[n,n-2,0]})
    const g=await computeAlgebraicNetwork(rows),hits=h===181?2:h===182?0:1
    const {degree,count}=incidence(g,2*n+2+hits,n+1+2*hits,h?n+1:n,hits===2?2:1)
    assert.equal(degree.filter(d=>d===4).length,hits)
    assert.ok(count.every((c,i)=>c===1+(i<n-1?0:hits)))
    for (const check of [checkNetwork,auditNetwork]) check(rows,structuredClone(g))
  }
})

function alternating(n,offset=0) {
  const rows=[]
  for (let i=0;i<n;i++) {
    // Squared radii differ by less than the squared spacing, so even
    // the larger of two adjacent halves cannot reach the other's tip.
    const h=37*i%n,r=2*n+((h+1)%2)/(8*n),y=h+r,t=i%2?-1:1
    rows.push({...half(h,r,1),center:[(h%2)*offset,h,0]},line([-t,y,0],[t,y,0]))
  }
  return rows
}

test('alternating radii retain exactly one tangent per segment across two close columns',async()=>{
  const large=process.env.KJDRAW_LARGE_NETWORK==='1',n=large?32768:128
  const rows=alternating(n,2**-40),g=await computeAlgebraicNetwork(rows)
  const {degree,count}=incidence(g,5*n,4*n,n,1)
  assert.ok(count.every(c=>c===2))
  assert.equal(degree.filter(d=>d===4).length,n)
  if (large) {
    const isolated=line([5*n,0,0],[5*n,1,0])
    await assert.rejects(computeAlgebraicNetwork([...rows,isolated]),
      e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
  }
})

test('a common tangent on opposite halves becomes four crossings or an isolated arc',async()=>{
  const n=64,r=2*n
  for (const k of [-1,0,1]) {
    const rows=alternating(n)
    rows.push(half(n-1+2*r+k*2**-32,r,-1))
    const g=await computeAlgebraicNetwork(rows),cross=Number(k<0),touch=Number(k===0)
    const {degree,count}=incidence(g,5*n+2+4*cross,4*n+1+touch+8*cross,
      n+3*cross+Number(k>0),1+3*cross)
    assert.equal(degree.filter(d=>d===6).length,touch)
    assert.equal(degree.filter(d=>d===4).length,n+4*cross-touch)
    assert.equal(count[2*n],1+touch+4*cross)
    for (let i=0;i<n;i++) {
      const pieces=2+Number(37*i%n===n-1)*2*cross
      assert.deepEqual([count[2*i],count[2*i+1]],[pieces,pieces])
    }
    const raw=rows.map(v=>v.start?[v.start[0],v.start[1],0,v.end[0],v.end[1]]:v)
    for (const check of [checkNetwork,auditNetwork]) check(raw,structuredClone(g))
  }
})

test('a contact moves across the diameter, retaining exact tips and a nested reversed copy',async()=>{
  const n=64
  for (const [radius,side] of [[4,1],[4,-1],[2,1]]) for (const k of [-1,0,1]) {
    const rows=Array.from({length:n},(_,i)=>half(20+i,128,1))
    rows.push(half(0,5,1),half(3,radius+k*2**-32,side),
      half(0,.25,1),{...half(0,.25,-1),startAngle:Math.PI,endAngle:0})
    // At radius 4 the common chord is the second diameter. Both
    // endpoints are already cuts on that arc. Radius 2 gives internal
    // tangency, where both halves instead need a new cut.
    const seam=radius===4,tip=Number(seam && k===0)
    const hits=seam?2*Number(k*side<=0):1+k
    const inner=Number(side<0 && hits===2)
    const g=await computeAlgebraicNetwork(rows)
    const {degree,count}=incidence(g,2*n+6+hits-2*tip,n+3+2*hits-2*tip,
      n+3-Number(hits===1),1+Number(hits===2),1,inner)
    assert.equal(degree.filter(d=>d===3).length,2*tip)
    assert.equal(degree.filter(d=>d===4).length,hits-2*tip)
    assert.deepEqual([...count.slice(n)],[1+hits,1+hits-2*tip,1,1])
    const shared=g.edges.find(e=>e.uses.length===2)
    assert.deepEqual(shared.uses.map(u=>u.source),[n+2,n+3])
    assert.notEqual(shared.uses[0].reverse,shared.uses[1].reverse)
    for (const check of [checkNetwork,auditNetwork]) check(rows,structuredClone(g))
  }
})

test('an off-axis arc keeps both contacts per half even when dense line events stream',async()=>{
  const n=64,r=2*n,extra={...half(n,r,-1),center:[2**-15,n,0]}
  for (const m of [0,32]) for (const first of [true,false]) {
    const rows=Array.from({length:n},(_,i)=>half(37*i%n,r,1))
    // At m=32 the line pairs alone exceed the sparse search budget.
    // Each line meets every upper half and misses the lower one.
    for (let i=1;i<=m;i++) rows.push(line([i/8,0,0],[i/8,3*n+1,0]))
    if (first) rows.unshift(extra)
    else rows.push(extra)
    const g=await computeAlgebraicNetwork(rows),hits=n*(m+2),faces=hits-n-m+1
    const {degree,count}=incidence(g,2*(n+m+1)+hits,n+m+1+2*hits,faces,faces)
    assert.equal(degree.filter(d=>d===4).length,hits)
    assert.equal(count[first?0:n+m],2*n+1)
    const start=Number(first)
    assert.ok(count.slice(start,start+n).every(c=>c===m+3))
    assert.ok(count.slice(start+n,start+n+m).every(c=>c===n+1))
    if (!m) for (const check of [checkNetwork,auditNetwork]) check(rows,structuredClone(g))
  }
})

test('adjacent floating-point phases stay local between unequal and opposing supports',async()=>{
  const t=2**-740,u=t+2**-792
  for (const side of [1,-1]) for (const reverse of [false,true]) {
    const arc=(x,a,b,radius=1)=>{
      const startAngle=side*(reverse?b:a),endAngle=side*(reverse?a:b)
      return {center:[x,0,0],radius,startAngle,endAngle,clockwise:endAngle<startAngle}
    }
    const short=y=>line([1-2**-10,side*y,0],[1+2**-10,side*y,0])
    const stable=arc(0,.9,1.2),control=await computeAlgebraicNetwork([stable,short(t),short(u)])
    const rows=[stable,arc(0,t,u),arc(0,u,.55),short(t),short(u)]
    for (let i=1;i<=63;i++) rows.push(arc(-i/64,0,Math.PI/2,1+(i%2)*2**-15))
    rows.push(arc(2,Math.PI,Math.PI/2))
    const g=await computeAlgebraicNetwork(rows),[other,tiny,next]=g.angleBounds
    const left=reverse?'end':'start',right=reverse?'start':'end'
    assert.equal(tiny[right],next[left])
    assert.deepEqual([tiny.bits,next[left+'Bits'],next[right+'Bits']],[1536,1536,96])
    assert.equal(g.exponent,control.exponent)
    for (const key of ['start','end']) {
      assert.equal(other[key+'Bits']??other.bits,96)
      assert.deepEqual(g.points[other[key]],control.points[control.angleBounds[0][key]])
    }
    const {count}=incidence(g,140,75,65,1)
    // Both segments meet the opposing arc, only the second cuts the tiny arc.
    assert.deepEqual([...count.slice(0,5)],[1,2,1,2,3])
    assert.equal(count.at(-1),3)
    const raw=rows.map(v=>v.start?[v.start[0],v.start[1],0,v.end[0],v.end[1]]:v)
    for (const check of [checkNetwork,auditNetwork]) check(raw,structuredClone(g))
  }
})

// Force the general search over noncollinear centers while keeping the
// two arcs under test in a separate part of the plane.
function offsetStack() {
  return Array.from({length:64},(_,i)=>({...half(20+i,128,1),center:[(i%2)*2**-40,20+i,0]}))
}

test('offset centers retain both inner and outer tangency along a 3-4-5 direction',async()=>{
  for (const outer of [false,true]) for (const k of [-1,0,1]) {
    const rows=offsetStack(),n=rows.length
    const center=outer?[6,8+k*2**-32,0]:[3,-4+k*2**-32,0]
    rows.push(half(0,5,1),{...half(0,outer?5:10,outer?-1:1),center})
    const g=await computeAlgebraicNetwork(rows),hits=1-k
    const {degree,count}=incidence(g,2*n+4+hits,n+2+2*hits,k?n+2:n+1,k<0?2:1)
    assert.equal(degree.filter(d=>d===4).length,hits)
    assert.deepEqual([...count.slice(n)],[1+hits,1+hits])
    if (!k) {
      const q=g.points[degree.indexOf(4)],w=BigInt(q.w)<<BigInt(-g.exponent)
      assert.equal(q.r,'0')
      assert.equal(BigInt(q.x),(outer?3n:-3n)*w)
      assert.equal(BigInt(q.y),4n*w)
    }
    for (const check of [checkNetwork,auditNetwork]) check(rows,structuredClone(g))
  }
})

test('offset centers keep the second root at a tip and merge only a shared tip on equal heights',async()=>{
  for (const level of [false,true]) for (const k of [-1,0,1]) {
    const rows=offsetStack(),n=rows.length,gap=k*2**-32
    rows.push(half(0,5,1),level
      ?{...half(0,4,1),center:[9+gap,0,0]}
      :{...half(3,3+gap,1),center:[1,3,0]})
    // At radius 3 the right tip (4,3) lies on the first arc, while
    // another intersection stays inside both arcs through the perturbation.
    const cross=Number(!level)+Number(k<0),tip=Number(k===0)
    const shared=level?tip:0,cut=tip-shared
    const g=await computeAlgebraicNetwork(rows),joined=Number(cross+tip>0)
    const faces=1+Number(cross+tip===2)
    const {degree,count}=incidence(g,2*n+4+cross-shared,n+2+2*cross+cut,n+1+faces-joined,faces)
    assert.equal(degree.filter(d=>d===2).length,shared)
    assert.equal(degree.filter(d=>d===3).length,cut)
    assert.equal(degree.filter(d=>d===4).length,cross)
    assert.deepEqual([...count.slice(n)],[1+cross+cut,1+cross])
    for (const check of [checkNetwork,auditNetwork]) check(rows,structuredClone(g))
  }
})

test('equal radii on one abscissa remain different supports in a horizontal search',async()=>{
  const n=64
  for (const side of [1,-1]) for (const k of [-1,0,1]) {
    const rows=Array.from({length:n},(_,i)=>({
      ...half(0,128,side,true),center:[side*(20+i),(i%2)*2**-40,0],
    }))
    const a=half(0,5,side,true)
    rows.push(a,{...a,center:[0,10+k*2**-32,0]})
    const g=await computeAlgebraicNetwork(rows),cross=Number(k<0),tip=Number(k===0)
    const {degree,count}=incidence(g,3*(n+2)+cross-tip,2*(n+2)+2*cross,n+2-cross-tip,1)
    assert.equal(degree.filter(d=>d===4).length,cross)
    assert.equal(degree.filter(d=>d===2).length,n+2+tip)
    assert.deepEqual([...count.slice(n)],[2+cross,2+cross])
    for (const check of [checkNetwork,auditNetwork]) check(rows,structuredClone(g))
  }
})

test('a reversed bulge inside each native quarter keeps both copies of every cut',async()=>{
  for (const k of [-1,0,1]) {
    const large=process.env.KJDRAW_LARGE_NETWORK==='1' && k===0
    const n=large?16384:64,rows=[]
    for (let i=0;i<n;i++) {
      const h=37*i%n,p=(x,y)=>[h+(h%2)*2**-30+x,h+y,0],reverse=!!(i%2)
      rows.push({center:p(0,0),radius:85*n,startAngle:reverse?Math.PI/2:0,
        endAngle:reverse?0:Math.PI/2,clockwise:reverse})
      // Both endpoints have length 85n. Their midpoint is (45,60)n,
      // so the sagitta is 10n and the half chord is 40n.
      const a=p(77*n,36*n),b=p(13*n,84*n)
      rows.push(reverse?{start:a,end:b,bulge:.25}:{start:b,end:a,bulge:-.25})
      const y=68*n+k*2**-25
      rows.push(line(p(51*n-1,y+.75),p(51*n+1,y-.75)))
    }
    const g=await computeAlgebraicNetwork(rows),cuts=1-k
    const {degree,count}=incidence(g,(6+cuts)*n,(4+2*cuts)*n,k?2*n:n,k<0?n+1:1,(1+cuts)*n)
    assert.equal(degree.filter(d=>d===4).length,cuts*n)
    assert.equal(degree.filter(d=>d===2).length,2*n)
    assert.equal(degree.filter(d=>d===1).length,4*n)
    assert.ok(count.every((c,i)=>c===cuts+(i%3?1:3)))
    for (const {uses} of g.edges) if (uses.length===2) {
      assert.notEqual(uses[0].reverse,uses[1].reverse)
      assert.equal(uses[0].source%3,0)
      assert.equal(uses[1].source,uses[0].source+1)
    }
    if (large) {
      const extra=line([200*n,0,0],[200*n,1,0])
      await assert.rejects(computeAlgebraicNetwork([...rows,extra]),e=>e.details?.reason==='subdivision budget')
    } else {
      const raw=rows.map(v=>v.start?[v.start[0],v.start[1],v.bulge,v.end[0],v.end[1]]:v)
      for (const check of [checkNetwork,auditNetwork]) check(raw,structuredClone(g))
    }
  }
})

test('diameter signs, major arcs, straddling chords and fractional centers retain their tangents',async()=>{
  const n=64
  for (const reverse of [false,true]) {
    const rows=Array.from({length:n},(_,i)=>half(20+i,128,1))
    const arc=(start,end,bulge)=>reverse?{start:end,end:start,bulge:-bulge}:{start,end,bulge}
    // Two semicircles plus the complementary minor and major arcs
    // cover one circle twice. Each tangent cuts two source curves.
    rows.push(arc([5,0,0],[-5,0,0],1),arc([5,0,0],[-5,0,0],-1),
      arc([4,3,0],[-4,3,0],.5),arc([4,3,0],[-4,3,0],-2),
      line([-1,5,0],[1,5,0]),line([-1,-5,0],[1,-5,0]))
    // The right-hand minor crosses its horizontal diameter. The
    // last bulge has center y=-33.25 on a half-unit input grid.
    rows.push(arc([3,-11,0],[3,-19,0],-.5),line([5,-14,0],[5,-16,0]),
      arc([3,-31,0],[-3,-31,0],.5),line([-1,-29.5,0],[1,-29.5,0]))
    const g=await computeAlgebraicNetwork(rows)
    const {degree,count}=incidence(g,2*n+20,n+18,n+4,2,6)
    assert.equal(degree.filter(d=>d===4).length,4)
    assert.deepEqual([...count.slice(n)],[4,2,2,4,2,2,2,2,2,2])
    const raw=rows.map(v=>v.start?[v.start[0],v.start[1],v.bulge,v.end[0],v.end[1]]:v)
    for (const check of [checkNetwork,auditNetwork]) check(raw,structuredClone(g))
  }
})

test('a fractional bulge center needs no finer input grid to isolate two stacks of tangents',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?16384:64,l=8*n+1,rows=[]
  for (let i=0;i<n;i++) {
    const h=4*(37*i%n)
    rows.push(half(h-15*n,17*n,1))
    // On a quarter-unit input grid the center h-15l/8 and radius
    // 17l/8 are both halfway between grid points. The top is h+l/4.
    rows.push({start:[l,h,0],end:[-l,h,0],bulge:.25})
    for (const y of [h+2*n,h+l/4]) rows.push(line([-1,y,0],[1,y,0]))
  }
  const g=await computeAlgebraicNetwork(rows)
  assert.equal(g.exponent,-2)
  const {degree,count}=incidence(g,10*n,8*n,2*n,1)
  assert.equal(degree.filter(d=>d===4).length,2*n)
  assert.ok(count.every(c=>c===2))
  for (let i=0;i<degree.length;i++) if (degree[i]===4) {
    const p=g.points[i]
    assert.equal(p.r,'0')
    assert.equal(p.x,'0')
  }
  if (n===64) {
    const raw=rows.map(v=>v.start?[v.start[0],v.start[1],v.bulge,v.end[0],v.end[1]]:v)
    for (const check of [checkNetwork,auditNetwork]) check(raw,structuredClone(g))
  }
})

function verifyMixed(rows,g) {
  const raw=rows.map(v=>v.start?[v.start[0],v.start[1],v.bulge,v.end[0],v.end[1]]:v)
  for (const check of [checkNetwork,auditNetwork]) check(raw,structuredClone(g))
}

test('a center with an odd denominator retains its short tangent on the original grid',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?16384:32,l=48*n+1,rows=[]
  for (let i=0;i<n;i++) {
    const h=4*(37*i%n)
    rows.push(half(h-55*n,73*n,1))
    // A 3/8 bulge has center h-55l/48 and radius 73l/48.
    // Its top is exactly 3/8 above the native semicircle.
    const a=[l,h,0],b=[-l,h,0]
    rows.push(i%2?{start:a,end:b,bulge:.375}:{start:b,end:a,bulge:-.375})
    for (const y of [h+18*n,h+18*n+.375]) rows.push(line([-1,y,0],[1,y,0]))
  }
  const g=await computeAlgebraicNetwork(rows)
  assert.equal(g.exponent,-3)
  const {degree,count}=incidence(g,10*n,8*n,2*n,1)
  assert.equal(degree.filter(d=>d===4).length,2*n)
  assert.ok(count.every(c=>c===2))
  if (n===32) verifyMixed(rows,g)
})

test('unrelated long bulge denominators retain individual contacts between native halves',async()=>{
  for (const side of [1,-1]) for (const k of [-1,0,1]) {
    const large=process.env.KJDRAW_LARGE_NETWORK==='1' && side===1 && k===0
    const n=large?8192:32,l=64*n,r=Math.round(73*l/48),rows=[]
    for (let i=0;i<n;i++) {
      // Each center has a different odd denominator. Since l is a
      // power of two the sagitta l*b and the tangent height are exact.
      const h=4*(37*i%n),b=.375+(2*i+1)*2**-52
      rows.push(half(side*(h+24*n-r-1),r,side))
      const a=[l,side*h,0],z=[-l,side*h,0]
      rows.push(i%2?{start:a,end:z,bulge:side*b}:{start:z,end:a,bulge:-side*b})
      for (const y of [h+24*n-1,h+b*l+k*2**-25]) rows.push(line([-1,side*y,0],[1,side*y,0]))
    }
    const g=await computeAlgebraicNetwork(rows),hits=1-k
    const {degree,count}=incidence(g,(9+hits)*n,(6+2*hits)*n,(k?3:2)*n,k<0?n+1:1)
    assert.equal(degree.filter(d=>d===4).length,(1+hits)*n)
    assert.ok(count.every((c,i)=>c===(i%2?1+hits:2)))
    if (!large) verifyMixed(rows,g)
  }
})

test('oblique chords of irrational length keep both roots as their tangents move inward',async()=>{
  for (const k of [-1,0,1]) {
    const large=process.env.KJDRAW_LARGE_NETWORK==='1' && !k
    const n=large?16384:32,l=4*n,rows=[]
    for (let i=0;i<n;i++) {
      const h=2*(37*i%n),c=h+6*n
      rows.push({center:[c,c,0],radius:5*n,startAngle:0,endAngle:Math.PI/2,clockwise:false})
      rows.push({start:[h+l,h-l,0],end:[h-l,h+l,0],bulge:.25})
      // The radius is 17l sqrt(2)/8. The tangent is perpendicular
      // to (1,1) and touches at the rational point (h+n,h+n).
      const y=h+n+k*2**-25
      rows.push(line([y-1,y+1,0],[y+1,y-1,0]))
    }
    const g=await computeAlgebraicNetwork(rows),cuts=1-k
    const {degree,count}=incidence(g,(6+cuts)*n,(3+2*cuts)*n,(k?3:2)*n,k<0?n+1:1)
    assert.equal(degree.filter(d=>d===4).length,n*cuts)
    assert.ok(count.every((c,i)=>c===(i%3?1+cuts:1)))
    if (!large) verifyMixed(rows,g)
  }
})

test('irrational radii preserve the internal and external tangent at (5,5)',async()=>{
  const n=64
  for (const outer of [false,true]) for (const k of [-1,0,1]) {
    const rows=Array.from({length:n},(_,i)=>({center:[i+20,i+20,0],radius:128,
      startAngle:0,endAngle:Math.PI/2,clockwise:false}))
    const arc=(h,s)=>({start:[h+7*s,h-s,0],end:[h-s,h+7*s,0],bulge:.5})
    rows.push(arc(0,1),arc((outer?10:-5)+k*2**-32,outer?-1:2))
    const g=await computeAlgebraicNetwork(rows),hits=1-k
    const {degree,count}=incidence(g,2*n+4+hits,n+2+2*hits,k?n+2:n+1,k<0?2:1)
    assert.equal(degree.filter(d=>d===4).length,hits)
    assert.deepEqual([...count.slice(n)],[1+hits,1+hits])
    if (!k) {
      const p=g.points[degree.indexOf(4)]
      assert.equal(p.r,'0')
      assert.equal(BigInt(p.x),5n*BigInt(p.w))
      assert.equal(p.x,p.y)
    }
    verifyMixed(rows,g)
  }
})

test('major native arcs across the diameter do not intersect on their short tails',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?26214:64,r=2*n,end=Math.PI+1/(8*n),rows=[]
  for (let i=0;i<n;i++) {
    const h=37*i%n
    rows.push({center:[0,h,0],radius:r,startAngle:i%2?end:0,endAngle:i%2?0:end,clockwise:!!(i%2)})
    rows.push(line([-1,h+r,0],[1,h+r,0]))
  }
  const g=await computeAlgebraicNetwork(rows)
  const {degree,count}=incidence(g,6*n,5*n,n,1)
  assert.equal(degree.filter(d=>d===4).length,n)
  assert.ok(count.every((c,i)=>c===(i%2?2:3)))
  if (n===64) verifyMixed(rows,g)
})

test('the common chord reaches a mirrored major arc at exactly 210 degrees',async()=>{
  const n=32
  for (const side of [1,-1]) for (const k of [-1,0,1]) {
    const rows=[]
    for (let i=0;i<n;i++) {
      const h=side*(37*i%n),d=side*(210+k*2**-45)
      rows.push({center:[0,h,0],radius:1,startAngle:0,endAngle:d*Math.PI/180,
        startAngleDegrees:0,endAngleDegrees:d,clockwise:side<0})
      rows.push(line([-.25,h+side,0],[.25,h+side,0]))
    }
    const g=await computeAlgebraicNetwork(rows)
    const hits=k<0?0:n-1,inside=k>0?hits:0
    const {degree,count}=incidence(g,6*n+inside,5*n+hits+inside,n-hits,1)
    assert.equal(degree.filter(d=>d===4).length,n+inside)
    assert.equal(degree.filter(d=>d===3).length,hits-inside)
    for (let i=0;i<n;i++) {
      const h=37*i%n
      assert.equal(count[2*i],3+Number(k>=0 && h<n-1)+Number(k>0 && h>0))
      assert.equal(count[2*i+1],2)
      assert.equal(degree[g.angleBounds[i].end],!k && h>0?3:1)
    }
    verifyMixed(rows,g)
  }
})

test('a lateral shift changes which unequal major arcs meet just before 210 degrees',async()=>{
  const n=32,delta=2**-32
  for (const side of [1,-1]) for (const offset of [0,.25,1,2]) {
    const rows=[]
    // At the end of the short tail, the power relative to the circle
    // one level below has linear term (1-sqrt(3)*offset)*delta for
    // odd levels and (-2+sqrt(3)*offset)*delta for even levels.
    const crosses=h=>h>0 && h<n && (h%2 ? offset>=1 : offset<=1)
    let hits=0
    for (let i=0;i<n;i++) {
      const h=37*i%n,x=(h%2)*delta*offset,r=1+(h%2)*delta,d=side*210
      if (crosses(h)) hits++
      rows.push({center:[x,side*h,0],radius:r,startAngle:0,endAngle:d*Math.PI/180,
        startAngleDegrees:0,endAngleDegrees:d,clockwise:side<0})
      rows.push(line([x-.25,side*(h+r),0],[x+.25,side*(h+r),0]))
    }
    const g=await computeAlgebraicNetwork(rows)
    const {degree,count}=incidence(g,6*n+hits,5*n+2*hits,n-hits,1)
    assert.equal(degree.filter(d=>d===4).length,n+hits)
    for (let i=0;i<n;i++) {
      const h=37*i%n
      assert.equal(count[2*i],3+Number(crosses(h))+Number(crosses(h+1)))
      assert.equal(count[2*i+1],2)
    }
    verifyMixed(rows,g)
  }
})

test('horizontal translations keep the short tail beyond a quarter turn and the correct tangent',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?32768:64,end=Math.PI/2+1/(20*n),rows=[]
  for (let i=0;i<n;i++) {
    const h=37*i%n
    // Each tail extends less than 1/4 past the center. Even the
    // closest common chord is 1/2 away from that diameter.
    rows.push({center:[h,0,0],radius:5*n,startAngle:i%2?end:0,endAngle:i%2?0:end,clockwise:!!(i%2)})
    rows.push(line([h+3*n-.25,4*n+.1875,0],[h+3*n+.25,4*n-.1875,0]))
  }
  const g=await computeAlgebraicNetwork(rows)
  const {degree,count}=incidence(g,5*n,4*n,n,1)
  assert.equal(degree.filter(d=>d===4).length,n)
  assert.ok(count.every(c=>c===2))
  if (n===64) verifyMixed(rows,g)
})

test('a straddling arc retains the common chord at 120 degrees and both roots of a line',async()=>{
  const n=64
  for (const side of [1,-1]) for (const k of [-1,0,1]) {
    const rows=[]
    for (let i=0;i<n;i++) {
      const h=37*i%n,d=side*(120+k*2**-46)
      rows.push({center:[h,0,0],radius:1,startAngle:0,endAngle:d*Math.PI/180,
        startAngleDegrees:0,endAngleDegrees:d,clockwise:side<0})
    }
    // Both roots lie strictly within 60..120 degrees. Keep the
    // segment short of the next support's leftmost occupied point.
    rows.push(line([-.49,side*.875,0],[.49,side*.875,0]))
    const hits=k<0?0:n-1,inside=k>0?hits:0
    const g=await computeAlgebraicNetwork(rows)
    const {degree,count}=incidence(g,2*n+4+inside,n+5+hits+inside,n+1-hits,2)
    assert.equal(count.at(-1),3)
    assert.equal(degree.filter(d=>d===4).length,2+inside)
    assert.equal(degree.filter(d=>d===3).length,hits-inside)
    for (let i=0;i<n;i++) {
      const h=37*i%n
      assert.equal(count[i],1+Number(k>=0 && h<n-1)+Number(k>0 && h>0)+2*Number(!h))
      assert.equal(degree[g.angleBounds[i].end],!k && h>0?3:1)
    }
    verifyMixed(rows,g)
  }
})

test('unequal radii alternate between a crossing and a gap at the 120 degree tip',async()=>{
  const n=64
  for (const side of [1,-1]) for (const sign of [1,-1]) {
    const rows=[]
    // The power of the right arc's tip on its left neighbor is
    // 1-r+r²-s², for right radius r and left radius s.
    const crosses=h=>h>0 && h<n && (sign>0 ? h%2===0 : h%2===1)
    let hits=0
    for (let i=0;i<n;i++) {
      const h=37*i%n,d=side*120,r=1+sign*(h%2)*2**-42
      hits+=Number(crosses(h))
      rows.push({center:[h,0,0],radius:r,startAngle:0,endAngle:d*Math.PI/180,
        startAngleDegrees:0,endAngleDegrees:d,clockwise:side<0})
      rows.push(line([h-.49,side*.875,0],[h+.49,side*.875,0]))
    }
    const g=await computeAlgebraicNetwork(rows)
    const {degree,count}=incidence(g,6*n+hits,6*n+2*hits,2*n-hits,1+n)
    assert.equal(degree.filter(d=>d===4).length,2*n+hits)
    for (let i=0;i<n;i++) {
      const h=37*i%n
      assert.equal(count[2*i],3+Number(crosses(h))+Number(crosses(h+1)))
      assert.equal(count[2*i+1],3)
    }
    verifyMixed(rows,g)
  }
})

test('staggered centers preserve short tails and zero, one or two tangent-line contacts',async()=>{
  for (const side of [1,-1]) for (const k of [-1,0,1]) {
    const large=process.env.KJDRAW_LARGE_NETWORK==='1' && side===1 && k===0
    const n=large?32768:64,end=side*(Math.PI/2+1/(20*n)),rows=[]
    for (let i=0;i<n;i++) {
      const h=37*i%n,d=(i%2)*2**-28,t=n+d
      const x=h+3*t,y=4*t+d+k*2**-25
      rows.push({center:[h,side*d,0],radius:5*t,startAngle:i%2?end:0,endAngle:i%2?0:end,
        clockwise:i%2?side>0:side<0})
      // The radius (3t,4t) is orthogonal to the segment direction.
      rows.push(line([x-.25,side*(y+.1875),0],[x+.25,side*(y-.1875),0]))
    }
    const g=await computeAlgebraicNetwork(rows),cuts=1-k
    const {degree,count}=incidence(g,(4+cuts)*n,(2+2*cuts)*n,k?2*n:n,k<0?n+1:1)
    assert.equal(degree.filter(d=>d===4).length,n*cuts)
    assert.ok(count.every(c=>c===1+cuts))
    if (!large) verifyMixed(rows,g)
  }
})

test('staggered 120 degree tips keep alternating crossings alongside complementary bulges',async()=>{
  const n=64,hits=n/2-1
  for (const side of [1,-1]) {
    const rows=[],d=side*120
    // The power of the right tip on the left circle is
    // delta*(sqrt(3)+delta), with delta the signed height step before reflection.
    const crosses=h=>h>0 && h<n && h%2===0
    for (let i=0;i<n;i++) {
      const h=37*i%n,x=16+h,y=(h%2)*2**-32
      rows.push({center:[x,side*y,0],radius:1,startAngle:0,endAngle:d*Math.PI/180,
        startAngleDegrees:0,endAngleDegrees:d,clockwise:side<0})
      rows.push(line([x-.49,side*(y+.875),0],[x+.49,side*(y+.875),0]))
    }
    // Both bulges lie on the radius-five circle. The vertical line
    // meets each exactly once, separating two bounded faces.
    for (const bulge of [.5,-2]) rows.push({start:[4,3*side,0],end:[-4,3*side,0],bulge:side*bulge})
    rows.push(line([0,-6,0],[0,6,0]))
    const g=await computeAlgebraicNetwork(rows)
    const {degree,count}=incidence(g,6*n+hits+6,6*n+2*hits+7,2*n-hits+3,n+3)
    assert.equal(degree.filter(d=>d===4).length,2*n+hits+2)
    for (let i=0;i<n;i++) {
      const h=37*i%n
      assert.equal(count[2*i],3+Number(crosses(h))+Number(crosses(h+1)))
      assert.equal(count[2*i+1],3)
    }
    assert.deepEqual([...count.slice(-3)],[2,2,3])
    verifyMixed(rows,g)
  }
})

test('diagonal projections keep only a short tail past the normal diameter',async()=>{
  for (const side of [1,-1]) for (const step of [0,2**-28]) {
    const large=process.env.KJDRAW_LARGE_NETWORK==='1' && side===1 && !step
    const n=large?32768:64,rows=[],end=side*(3*Math.PI/4+1/(20*n))
    for (let i=0;i<n;i++) {
      const h=37*i%n,d=(i%2)*step,t=n+d
      // At 135 degrees the projection on (1,1) is zero. The tail
      // projects less than 0.36 beyond it, short of the nearest chord.
      const x=h-3*t,y=h+d+4*t
      rows.push({center:[h,side*(h+d),0],radius:5*t,startAngle:i%2?end:0,endAngle:i%2?0:end,
        clockwise:i%2?side>0:side<0})
      rows.push(line([x-.25,side*(y-.1875),0],[x+.25,side*(y+.1875),0]))
    }
    const g=await computeAlgebraicNetwork(rows)
    const {degree,count}=incidence(g,5*n,4*n,n,1)
    assert.equal(degree.filter(d=>d===4).length,n)
    assert.ok(count.every(c=>c===2))
    if (!large) verifyMixed(rows,g)
  }
})

test('diagonal tangent contacts change degree one floating-point step either side of 180 degrees',async()=>{
  const n=32
  for (const side of [-1,1]) for (const k of [-1,0,1]) {
    const d=side*(180+k*2**-45),rows=[]
    for (let i=0;i<n;i++) {
      const h=37*i%n,a=i%2?d:0,b=i%2?0:d
      rows.push({center:[h,side*h,0],radius:1,startAngleDegrees:a,endAngleDegrees:b,
        startAngle:a*Math.PI/180,endAngle:b*Math.PI/180,clockwise:b<a})
    }
    // Each segment touches the previous circle at its apex. The
    // next arc misses, ends there or crosses through the same point.
    for (let h=1;h<n;h++) rows.push(line([h-1-.125,side*h,0],[h-1+.125,side*h,0]))
    const g=await computeAlgebraicNetwork(rows),seams=k>0?n:0
    const {degree,count}=incidence(g,2*n+2*(n-1)+seams+(k<0?n-1:0),n+3*(n-1)+seams,k<0?n:1,1)
    assert.equal(degree.filter(v=>v===5+k).length,n-1)
    assert.ok(count.slice(n).every(c=>c===2))
    for (let i=0;i<n;i++) assert.equal(count[i],1+Number(37*i%n<n-1)+Number(k>0))
    verifyMixed(rows,g)
  }
})

function diagonalTangents(n) {
  const rows=[]
  const end=3*Math.PI/4+1/(20*n),step=2**-28
  for (let i=0;i<n;i++) {
    const h=37*i%n,d=(i%2)*step,t=n+d,x=h-3*t,y=h+d+4*t
    rows.push({center:[h,h+d,0],radius:5*t,startAngle:i%2?end:0,endAngle:i%2?0:end,clockwise:!!(i%2)})
    rows.push(line([x-.25,y-.1875,0],[x+.25,y+.1875,0]))
  }
  const h=n-1,t=n+step
  return {rows,x:h-3*t,y:h+step+4*t}
}

test('an oversized circle shares the last diagonal tangent with a staggered arc',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?16384:64
  const {rows,x,y}=diagonalTangents(n)
  // Continue the (-3,4) radius beyond the final contact. All earlier
  // centers are strictly farther from the large circle's center.
  rows.push({center:[x-18*n,y+24*n,0],radius:30*n,startAngle:-Math.PI/2,endAngle:0,clockwise:false})
  const g=await computeAlgebraicNetwork(rows)
  const {degree,count}=incidence(g,5*n+2,4*n+2,n,1)
  assert.equal(degree.filter(d=>d===6).length,1)
  assert.equal(degree.filter(d=>d===4).length,n-1)
  assert.ok(count.every(c=>c===2))
  if (n===64) verifyMixed(rows,g)
})

test('a shifted common tangent opens a gap or four crossings per nested arc',async()=>{
  for (const k of [-1,0,1]) {
    const large=process.env.KJDRAW_LARGE_NETWORK==='1' && k===0
    // At the limit the nested family alone covers over 7/8 of the
    // arcs. The remaining translations still require an index.
    const n=large?6144:32,m=large?53248:8
    const {rows,x,y}=diagonalTangents(n)
    for (let j=0;j<m;j++) {
      const r=6*n+j/4
      rows.push({center:[x-3*r+k*2**-28,y+4*r,0],radius:5*r,startAngle:-Math.PI/2,endAngle:0,clockwise:false})
    }
    // A positive shift moves each disk across both the last arc and
    // its tangent segment. Each pair has two distinct roots. The
    // shifted disks still touch one another at a single common point.
    const g=await computeAlgebraicNetwork(rows),crossings=k>0?4*m:0
    const {degree,count}=incidence(g,5*n+2*m+Number(k!==0)+crossings,4*n+2*m+2*crossings,
      n+(k<0?1:k>0?crossings-1:0),k>0?crossings:1)
    assert.equal(degree.filter(d=>d===4).length,n-Number(!k)+crossings)
    assert.equal(degree.filter(d=>d===2*m+(k?0:4)).length,1)
    for (let i=0;i<n;i++) {
      const pieces=k>0 && 37*i%n===n-1?2+2*m:2
      assert.equal(count[2*i],pieces)
      assert.equal(count[2*i+1],pieces)
    }
    assert.ok(count.slice(2*n).every(c=>c===(k>0?6:2)))
    if (large) {
      assert.equal(g.edges.length,131072)
      const isolated=line([100*n,0,0],[100*n,1,0])
      await assert.rejects(computeAlgebraicNetwork([...rows,isolated]),
        e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
    } else verifyMixed(rows,g)
  }
})

test('two nested families keep separate diagonal tangencies and omit trimmed contacts',async()=>{
  for (const side of [1,-1]) {
    const n=process.env.KJDRAW_LARGE_NETWORK==='1' && side===1?16384:64,m=n/4
    const step=2**-28,rows=[],end=3*Math.PI/4+1/(20*n)
    const point=(x,y)=>[x,side*y,0]
    function arc(x,y,radius,a,b,reverse) {
      if (reverse) [a,b]=[b,a]
      rows.push({center:point(x,y),radius,startAngle:side*a,endAngle:side*b,clockwise:side*b<side*a})
    }
    for (let i=0;i<n;i++) {
      const h=37*i%n,d=(i%2)*step,t=n+d,x=h-3*t,y=h+d+4*t
      arc(h,h+d,5*t,0,end,i%2)
      rows.push(line(point(x-.25,y-.1875),point(x+.25,y+.1875)))
    }
    const h=n-1,t=n+step,x=h-3*t,y=h+step+4*t
    for (let i=0;i<m;i++) {
      // Each chain extends past twice its innermost radius. A split
      // at half the largest diameter would mix it with the small arcs.
      const r=6*n+28*(5*i%m)
      // The near disks touch the last arc at (x,y), along (3,-4).
      // Every fourth trim stops at -60 degrees before that point.
      arc(x-3*r,y+4*r,5*r,-Math.PI/2,i%4?0:-Math.PI/3,i%2)
      // The other family shares only (100n,0), along (-3,4).
      arc(100*n+3*r,-4*r,5*r,Math.PI/2,Math.PI,!(i%2))
    }
    const g=await computeAlgebraicNetwork(rows),miss=m/4
    const {degree,count}=incidence(g,5*n+4*m+1,4*n+4*m-miss,n+1+miss,1)
    assert.equal(degree.filter(d=>d===4).length,n-1)
    assert.deepEqual([...degree.filter(d=>d>4).sort()],[4+2*(m-miss),2*m])
    for (const [i,c] of count.entries()) assert.equal(c,i>=2*n && (i-2*n)%8===0?1:2)
    if (n===64) verifyMixed(rows,g)
  }
})

test('independent horizontal, vertical and diagonal translations retain their own tangents',async()=>{
  for (const scales of [[1,3],[1,3,9],[1,1]]) {
    const large=scales[1]===1 && process.env.KJDRAW_LARGE_NETWORK==='1'
    const n=large?16384:32,rows=[]
    for (let i=0;i<n;i++) {
      const h=37*i%n
      for (const [j,k] of scales.entries()) {
        // Equal radii have overlapping supports. Moving the second
        // center northeast puts its quarter arc outside the first disk.
        const offset=j===1 && k===1?2*n:0
        const x=j===1?offset:h,y=j===0?0:h+offset,a=x+3*k*n,b=y+4*k*n
        rows.push({center:[x,y,0],radius:5*k*n,startAngle:i%2?Math.PI/2:0,endAngle:i%2?0:Math.PI/2,clockwise:!!(i%2)})
        rows.push(line([a-.25,b+.1875,0],[a+.25,b-.1875,0]))
      }
    }
    const size=n*scales.length,g=await computeAlgebraicNetwork(rows)
    const {degree,count}=incidence(g,5*size,4*size,size,1)
    assert.equal(degree.filter(d=>d===4).length,size)
    assert.ok(count.every(c=>c===2))
    if (large) {
      const isolated=line([100*n,0,0],[100*n,1,0])
      await assert.rejects(computeAlgebraicNetwork([...rows,isolated]),
        e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
    } else verifyMixed(rows,g)
  }
})

test('orthogonal translations retain both roots around internal and external triple tangencies',async()=>{
  const n=32
  for (const [inside,scale] of [[true,3],[false,3],[false,1]]) for (const side of [1,-1]) for (const k of [-1,0,1]) {
    const rows=[],shift=k*2**-28
    const point=(x,y)=>[x,side*y,0]
    for (let i=0;i<n;i++) {
      const h=37*i%n,x=inside?6*n-h+shift:-h,y=inside?8*n:0
      const a=inside?0:Math.PI,b=a+Math.PI/2
      rows.push({center:point(x,y),radius:5*n,startAngle:0,endAngle:side*Math.PI/2,clockwise:side<0})
      const d=(1+scale)*n
      rows.push({center:inside?point(0,h):point(3*d+shift,4*d+h),radius:5*scale*n,
        startAngle:side*b,endAngle:side*a,clockwise:side>0})
      rows.push(line(point(x+3*n-.25,y+4*n+.1875),point(x+3*n+.25,y+4*n-.1875)))
    }
    // At zero shift the first centers differ by (6n,8n) or (12n,16n).
    // At internal contact a shift selects either the arc or its tangent
    // for a double crossing. At external contact it selects both or neither.
    const arcHits=inside?k>0:k<0,lineHits=k<0
    const cuts=2*(Number(arcHits)+Number(lineHits))
    const g=await computeAlgebraicNetwork(rows)
    const {degree,count}=incidence(g,7*n+cuts,5*n+2*cuts+Number(!k),
      2*n+cuts-2*Number(cuts>0)-Number(!k),1+cuts-Number(cuts>0))
    assert.equal(degree.filter(d=>d===4).length,n+cuts-Number(!k))
    assert.equal(degree.filter(d=>d===6).length,Number(!k))
    assert.deepEqual([...count.slice(0,3)],[arcHits?4:2,1+cuts+Number(!k),lineHits?4:2])
    assert.ok(count.slice(3).every((c,i)=>c===(i%3===1?1:2)))
    verifyMixed(rows,g)
  }
})
