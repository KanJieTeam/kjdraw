import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

const upper=(x,y,radius)=>({
  center:[x,y,0],radius,startAngle:0,endAngle:Math.PI,clockwise:false,
})

// Each contact splits exactly two sources. Tangencies also have integer coordinates.
async function check(rows,contacts,shape) {
  const g=await computeAlgebraicNetwork(rows)
  assert.deepEqual(g.sources,rows)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,g.faces[0].holes.length],shape)
  const at=g.points.map(()=>[]), tips=new Uint8Array(rows.length)
  for (const {from,to,uses} of g.edges) {
    assert.equal(uses.length,1)
    at[from].push(uses[0].source)
    at[to].push(uses[0].source)
  }
  for (const [i,ids] of at.entries()) {
    if (ids.length===1) { tips[ids[0]]++; continue }
    ids.sort((a,b)=>a-b)
    const [a,,b]=ids, key=a+','+b
    assert.deepEqual(ids,[a,a,b,b])
    const xy=contacts.get(key)
    assert.ok(contacts.delete(key),'unexpected contact '+key)
    if (xy) {
      const p=g.points[i], w=BigInt(p.w)<<BigInt(-g.exponent)
      assert.ok(!BigInt(p.r) || (!BigInt(p.u) && !BigInt(p.v)))
      assert.equal(BigInt(p.x),BigInt(xy[0])*w)
      assert.equal(BigInt(p.y),BigInt(xy[1])*w)
    }
  }
  assert.equal(contacts.size,0)
  assert.ok(tips.every(count=>count===2))
}

test('two interleaved chains cross adjacent arcs and touch just one parallel segment',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?32768:64
  const c=6*((n-1)%2), rows=[], contacts=new Map()
  for (let i=0;i<n;i++) {
    const p=t=>[c+t,(50*n-3*t)/4+i,0]
    rows.push(upper(6*(i%2),0,5*(n+i+1)),{start:p(-20*n),end:p(20*n),bulge:0})
    if (i) contacts.set((2*i-2)+','+2*i,null)
  }
  // The first line touches the outer arc along its (3,4) radius.
  contacts.set('1,'+(2*n-2),[c+6*n,8*n])
  await check(rows,contacts,[5*n,4*n,n,1,n])
  if (n===32768) {
    const isolated={start:[30*n,0,0],end:[30*n+4,-3,0],bulge:0}
    await assert.rejects(computeAlgebraicNetwork([...rows,isolated]),
      e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
  }
})

test('oscillating centers retain crossings and internal tangencies three radii apart',async()=>{
  const n=64
  for (const [x,y] of [[16,0],[12,-9]]) {
    const rows=[], contacts=new Map()
    for (let i=0;i<n;i++) {
      const r=5*(n+i+1)
      rows.push(i%2?upper(x,y,r):upper(0,0,r))
      if (i+1<n) contacts.set(i+','+(i+1),null)
      // At distance 16 the gap of 15 gives one upper crossing. At distance
      // 15 only even inner arcs retain the contact along (-4,3).
      if (i+3<n && (!y || i%2===0)) contacts.set(i+','+(i+3),y?[-4*r/5,3*r/5]:null)
    }
    const k=contacts.size
    await check(rows,contacts,[2*n+k,n+2*k,k-n+2,k-n+2,1])
  }
})

test('two common tangencies survive inactive semicircles in both chains',async()=>{
  const rows=[]
  // The outer disks are disjoint (48*sqrt(2) > 64) despite overlapping boxes.
  // Each support touches (d,d), but only the first and last trims include it.
  for (let r=1;r<=32;r++) for (const d of [0,48]) {
    rows.push({...upper(d,d-r,r),clockwise:r>1 && r<32})
  }
  const contacts=new Map([['0,62',[0,0]],['1,63',[48,48]]])
  await check(rows,contacts,[130,68,62,1,62])
})

test('sparse offsets and three interleaved columns retain every upper crossing and one tangent',async()=>{
  const n=96
  for (const x of [i=>i%16===3?6:0,i=>6*(i%3)]) {
    const c=x(n-1), rows=[], contacts=new Map()
    contacts.set('1,'+(2*n-2),[c+6*n,8*n])
    let components=2*n-1, faces=1
    for (let i=0;i<n;i++) {
      const p=t=>[c+t,(50*n-3*t)/4+i,0]
      rows.push(upper(x(i),0,5*(n+i+1)),{start:p(-20*n),end:p(20*n),bulge:0})
      for (let j=0;j<i;j++) {
        if (Math.abs(x(i)-x(j))<=5*(i-j)) continue
        contacts.set(2*j+','+2*i,null)
        // Adjacent crossings join components. Only the 0,6,12 triples
        // also cross two positions apart, closing one triangle each.
        if (i-j===1) components--
        else faces++
      }
    }
    const k=contacts.size
    await check(rows,contacts,[4*n+k,2*n+2*k,components+faces-1,faces,components])
  }
})

// Each cycle is a clique. Contacts between cycles can span one or
// two cycle boundaries. In the wider case the number of real arc
// crossings alone exceeds 16 times the number of input sources.
for (const [columns,cycles,adjacent,distant] of [[17,24,45,1],[52,8,406,10]]) {
  test(`${columns} interleaved columns retain crossings and one line contact`,async()=>{
    const n=columns*cycles, x=i=>6*(i%columns), c=x(n-1), rows=[], contacts=new Map()
    for (let i=0;i<n;i++) {
      const p=t=>[c+t,(50*n-3*t)/4+i,0]
      rows.push(upper(x(i),0,5*(n+i+1)),{start:p(-20*n),end:p(20*n),bulge:0})
      for (let j=0;j<i;j++) {
        if (Math.abs(x(i)-x(j))>5*(i-j)) contacts.set(2*j+','+2*i,null)
      }
    }
    const within=cycles*columns*(columns-1)/2
    assert.equal(contacts.size,within+(cycles-1)*adjacent+(cycles-2)*distant)
    contacts.set('1,'+(2*n-2),[c+6*n,8*n])
    const k=contacts.size
    await check(rows,contacts,[4*n+k,2*n+2*k,k,k-n+1,n])
  })
}

test('three arcs meet across chains at P while one also touches a fourth at Q',async()=>{
  const lower=(x,y,r)=>({...upper(x,y,r),clockwise:true})
  const rows=[upper(0,-1,1),lower(0,10,10),upper(0,-2,2),lower(3,6,5)]
  // All 60 small supports touch P, but their trims face away from it.
  for (let i=1;i<=30;i++) {
    const r=i/64
    rows.push(upper(0,r,r),lower(0,-r,r))
  }
  for (const n of [4,64]) for (const reversed of [false,true]) {
    const input=rows.slice(0,n)
    if (reversed) input.reverse()
    const g=await computeAlgebraicNetwork(input)
    assert.deepEqual(g.sources,input)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,g.faces[0].holes.length],
      [2*n+2,n+5,n-3,1,n-3])
    const point=(x,y)=>g.points.findIndex(p=>{
      const w=BigInt(p.w)<<BigInt(-g.exponent)
      return (!BigInt(p.r) || (!BigInt(p.u) && !BigInt(p.v))) &&
        BigInt(p.x)===BigInt(x)*w && BigInt(p.y)===BigInt(y)*w
    })
    const P=point(0,0), Q=point(6,2)
    assert.ok(P>=0 && Q>=0)
    // The clockwise second arc visits Q first.
    const cuts=[[P],[Q,P],[P],[Q]]
    const paths=input.map(()=>new Map()), degree=new Uint8Array(g.points.length)
    for (const {from,to,uses} of g.edges) {
      assert.equal(uses.length,1)
      degree[from]++
      degree[to]++
      const [{source,reverse}]=uses
      paths[source].set(reverse?to:from,reverse?from:to)
    }
    assert.deepEqual([degree[P],degree[Q]],[6,4])
    assert.equal(g.angleBounds.length,n)
    for (const {source,start,end} of g.angleBounds) {
      const i=reversed?n-1-source:source
      const path=[start,...(cuts[i]??[]),end]
      assert.deepEqual(paths[source],new Map(path.slice(1).map((b,j)=>[path[j],b])))
    }
  }
})

// Each major arc contributes three spans before contacts. The isolated
// semicircle or circle takes the two interleaved pencils from 510 to 511 or 512.
for (const [name,shape,u,v] of [
  ['511',[684,681,3,1],'32','-24'],
  ['512',[684,682,4,2],'-32','24'],
  ['167+4 dominant chain',[686,684,2,1],'32','-24'],
]) {
  test('tangent pencils preserve JSON coefficients of sqrt(0) at '+name,async()=>{
    const major=(x,y,r)=>({...upper(x,y,r),startAngle:3*Math.PI/4,endAngle:Math.PI/2})
    const left=k=>major(-3*k,-4*k,5*k)
    const right=k=>major(3*(k+1),4*(k+1),5*k)
    const rows=[]
    if (name==='511' || name==='512') {
      for (let k=1;k<=85;k++) rows.push(left(k),right(k))
      rows.push(name==='511'?upper(1,2,1):{center:[1,2,0],radius:1,clockwise:false})
    } else {
      for (let k=1;k<=167;k++) rows.push(left(k))
      for (let k=1;k<=4;k++) rows.push(right(k))
    }
    const g=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(rows)))
    assert.deepEqual(g.sources,rows)
    assert.equal(g.exponent,0)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],shape)
    // The coefficients remain observable in JSON even when the radical vanishes.
    for (const [side,point] of [
      [-1,{x:'0',y:'0',u,v,r:'0',w:'6400'}],
      [1,{x:'2400',y:'3200',u:'-4',v:'3',r:'0',w:'800'}],
    ]) {
      const id=g.points.findIndex(p=>p.r==='0' && p.x===point.x && p.y===point.y)
      assert.deepEqual(g.points[id],point)
      const incident=g.edges.filter(e=>e.from===id || e.to===id)
      const sources=rows.flatMap((s,i)=>s.radius>1 && side*s.center[0]>0?[i,i]:[])
      assert.equal(incident.length,sources.length)
      assert.deepEqual(incident.flatMap(e=>e.uses.map(t=>t.source)).sort((a,b)=>a-b),sources)
    }
  })
}

for (const flip of [false,true]) {
  const name=flip?'one upper trim crosses every arc in the other chain':
    'dense chains meet only at P when all second roots lie outside the lower trims'
  test(name,async()=>{
    const n=96, A=[], B=[]
    for (let i=1;i<=n;i++) {
      const r=i*2**-40
      A.push(upper(1-i,0,i))
      const arc=upper(1,r,r)
      B.push(flip && i===n?arc:{...arc,startAngle:Math.PI,endAngle:0})
    }
    for (const input of [[...A,...B],[...B,...A]]) {
      const g=await computeAlgebraicNetwork(input)
      assert.deepEqual(g.sources,input)
      assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
        flip?[4*n+1,5*n-1,n,n]:[3*n+1,3*n,1,1])
      const paths=input.map(()=>new Map()), degree=new Uint16Array(g.points.length)
      for (const {from,to,uses} of g.edges) {
        assert.equal(uses.length,1)
        const [{source,reverse,half}]=uses
        assert.equal(half,input[source].startAngle===0?1:0)
        paths[source].set(reverse?to:from,reverse?from:to)
        degree[from]++
        degree[to]++
      }
      const P=degree.indexOf(flip?3*n-2:3*n)
      assert.ok(P>=0)
      assert.ok(degree.every((d,i)=>i===P || d===1 || (flip && d===4)))
      const p=g.points[P], w=BigInt(p.w)<<BigInt(-g.exponent)
      const equal=(d,b)=>d*b>=0n && d*d===b*b*BigInt(p.r)
      assert.ok(equal(w-BigInt(p.x),BigInt(p.u)) && equal(-BigInt(p.y),BigInt(p.v)))

      const a=input.indexOf(A[0]), b=input.indexOf(B[0]), crossings=[]
      function checkPath(source,via) {
        const {start,end}=g.angleBounds[source], path=paths[source]
        assert.equal(path.size,via.length+1)
        let at=start
        for (const next of [...via,end]) {
          assert.equal(path.get(at),next)
          at=next
        }
      }
      // A starts at P. The flipped B misses P and meets A in decreasing radius order.
      for (let i=n-1;i>=0;i--) {
        assert.equal(g.angleBounds[a+i].start,P)
        const q=paths[a+i].get(P)
        if (flip) {
          assert.equal(degree[q],4)
          crossings.push(q)
        }
        checkPath(a+i,flip?[q]:[])
        if (!flip || i!==n-1) checkPath(b+i,[P])
      }
      if (flip) {
        assert.equal(new Set(crossings).size,n)
        checkPath(b+n-1,crossings)
      }
    }
  })
}

test('repeated diameter tips do not exhaust the contact budget before subdivision',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?43690:256
  const rows=[]
  for (let i=1;i<=n;i++) {
    const r=i*2**-40
    rows.push({...upper(1,r,r),startAngle:Math.PI,endAngle:0})
  }
  for (let i=1;i<=n;i++) rows.push(upper(1-i,0,i))
  const isolated=x=>({start:[x,-3,0],end:[x,-2,0],bulge:0})
  rows.push(isolated(4),isolated(5))
  // The first family splits at P. Every arc of the second family
  // starts at P, so its internal tangencies require no extra spans.
  const g=await computeAlgebraicNetwork(rows)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[3*n+5,3*n+2,3,1])
  const P=g.angleBounds[n].start, counts=new Uint8Array(rows.length)
  let degree=0
  for (const {from,to,uses} of g.edges) {
    assert.equal(uses.length,1)
    const id=uses[0].source
    counts[id]++
    if (from===P || to===P) degree++
  }
  assert.equal(degree,3*n)
  assert.ok(counts.every((k,i)=>k===(i<n?2:1)))
  if (n===43690) {
    assert.equal(g.edges.length,131072)
    await assert.rejects(computeAlgebraicNetwork([...rows,isolated(6)]),
      e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
  }
})

test('a second crossing enters a quarter arc through its top endpoint',async()=>{
  const n=64
  const a=Array.from({length:n},(_,i)=>{
    const s=n+i+1
    return upper(-4*s,-3*s,5*s)
  })
  // The second root satisfies (r-4s)x=3sy. It lies on the upper
  // right quarter of the circle at (-r,0) exactly when r <= s.
  // Only the smallest r and largest s can reach equality here.
  for (const gap of [-(2**-46),0,2**-45]) {
    const b=Array.from({length:n},(_,i)=>{
      const r=2*n+(i || gap)
      return {...upper(-r,0,r),endAngle:Math.PI/2}
    })
    const g=await computeAlgebraicNetwork([...a,...b])
    const {start:P,end:Q}=g.angleBounds[n]
    const paths=Array.from({length:2*n},()=>new Map())
    for (const {from,to,uses} of g.edges) {
      assert.equal(uses.length,1)
      const [{source,reverse}]=uses
      paths[source].set(reverse?to:from,reverse?from:to)
    }
    const corner=paths[n-1].get(P)
    assert.equal(g.points.length,3*n+1+Number(gap<0))
    assert.equal(g.edges.length,3*n+Number(gap<=0)+Number(gap<0))
    assert.equal(g.faces.length,gap>0?1:2)
    assert.equal(corner===Q,gap===0)
    for (const {source:i,start,end} of g.angleBounds) {
      const path=paths[i]
      if (i<n) {
        assert.equal(path.get(start),P)
        if (i===n-1 && gap<=0) assert.equal(path.get(corner),end)
        else assert.equal(path.get(P),end)
      } else {
        assert.equal(start,P)
        if (i===n && gap<0) {
          assert.equal(path.get(P),corner)
          assert.equal(path.get(corner),end)
        } else assert.equal(path.get(P),end)
      }
    }
  }
})

test('one radius ulp changes which side of an exact 60 degree endpoint contains the second root',async()=>{
  const n=64, unit=2**-44
  const a=Array.from({length:n},(_,i)=>{
    const s=n+i+1
    return upper(-12*s,-5*s,13*s)
  })
  // The common chord satisfies (r-12s)x=5sy. Its other end lies
  // before 60 degrees exactly when (12s-r)^2 > 75s^2. These adjacent
  // binary64 radii bracket the threshold for the largest s.
  const ticks=7520439335338069n, s=BigInt(2*n/unit)
  const inside=r=>(12n*s-r)**2n>75n*s*s
  assert.ok(inside(ticks) && !inside(ticks+1n))
  for (const r of [ticks,ticks+1n]) {
    const b=Array.from({length:n},(_,i)=>{
      const radius=Number(r)*unit+i
      return {...upper(-radius,0,radius),endAngle:60*Math.PI/180,
        startAngleDegrees:0,endAngleDegrees:60}
    })
    const g=await computeAlgebraicNetwork([...a,...b])
    const d=Number(inside(r)), counts=new Uint8Array(2*n)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[3*n+1+d,3*n+2*d,1+d])
    const {end,endExact}=g.angleBounds[n]
    assert.ok(endExact)
    assert.equal(BigInt(g.points[end].r),3n)
    for (const edge of g.edges) for (const use of edge.uses) counts[use.source]++
    assert.ok(counts.every((k,i)=>k===(i<n?2:1)+(i===n-1 || i===n?d:0)))
  }
})
