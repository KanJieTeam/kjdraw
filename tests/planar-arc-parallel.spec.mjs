import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

function tangentRows(n,outer,reverse=false) {
  const R=10*n, rows=[]
  for (let i=0;i<n;i++) {
    const p=x=>[x,(5*R-3*x)/4+i,0]
    rows.push({center:[0,0,0],radius:i===n-1?outer:5*(n+i+1),clockwise:reverse,
      startAngle:reverse?Math.PI:0,endAngle:reverse?0:Math.PI},
      {start:p(reverse?2*R:-2*R),end:p(reverse?-2*R:2*R),bulge:0})
  }
  if (reverse) rows.reverse()
  return rows
}

async function check(n,step,reverse) {
  // For power-of-two n, one ULP at R=10n is n*2^-49. Vary only the
  // outer radius so every line stays exactly parallel, 3x+4y=5R+4i.
  const R=10*n, outer=R+step*n*2**-49, rows=tangentRows(n,outer,reverse)
  const arc=reverse?1:2*n-2, line=reverse?2*n-2:1
  const g=await computeAlgebraicNetwork(rows)
  const hits=step+1, components=2*n-Number(hits>0), lens=Number(hits===2)
  assert.deepEqual(g.sources,rows)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
    [4*n+hits,2*n+2*hits,components+lens,1+lens])
  assert.equal(g.faces[0].holes.length,components)
  if (lens) {
    const shell=g.walks[g.faces[1].shell]
    assert.equal(shell.length,2)
    assert.deepEqual(new Set(shell.map(d=>g.edges[d>>1].uses[0].source)),new Set([arc,line]))
  }

  const paths=rows.map(()=>new Map()), degree=g.points.map(()=>0)
  for (const {from,to,uses} of g.edges) {
    assert.equal(uses.length,1)
    const [u]=uses
    assert.equal(u.half,rows[u.source].center?Number(!reverse):undefined)
    paths[u.source].set(u.reverse?to:from,u.reverse?from:to)
    degree[from]++
    degree[to]++
  }
  // The perpendicular foot is (6n,8n). The two offsets are opposite,
  // parallel to (4,-3), and have squared length outer^2-R^2.
  const units=x=>BigInt(x*2**(-g.exponent))
  const cuts=[]
  for (const [i,p] of g.points.entries()) {
    if (degree[i]===1) continue
    assert.equal(degree[i],4)
    const [x,y,u,v,r,w]=[p.x,p.y,p.u,p.v,p.r,p.w].map(BigInt)
    assert.equal(x,units(6*n)*w)
    assert.equal(y,units(8*n)*w)
    assert.equal(3n*u+4n*v,0n)
    assert.equal((u*u+v*v)*r,(units(outer)**2n-units(R)**2n)*w*w)
    cuts.push(i)
  }
  assert.equal(cuts.length,hits)
  if (hits===2) {
    if (BigInt(g.points[cuts[0]].u)>0n) cuts.reverse()
    assert.ok(BigInt(g.points[cuts[0]].u)<0n && BigInt(g.points[cuts[1]].u)>0n)
  }

  function endpoint(id,x,y) {
    const p=g.points[id]
    assert.equal(BigInt(p.x),units(x)*BigInt(p.w))
    assert.equal(BigInt(p.y),units(y)*BigInt(p.w))
    assert.ok(!BigInt(p.r) || (!BigInt(p.u) && !BigInt(p.v)))
  }
  const bounds=new Map(g.angleBounds.map(b=>[b.source,b]))
  assert.equal(bounds.size,n)
  for (const [i,row] of rows.entries()) {
    const next=paths[i], expected=(i===arc || i===line) ? cuts : []
    assert.equal(next.size,1+expected.length)
    const start=[...next.keys()].find(id=>degree[id]===1)
    // The forward ARC goes right to left, the forward line left to right.
    const descending=row.center ? !reverse : reverse
    let end=next.get(start)
    for (const id of descending?expected.toReversed():expected) {
      assert.equal(end,id)
      end=next.get(end)
    }
    if (row.center) {
      const b=bounds.get(i), x=reverse?-row.radius:row.radius
      assert.ok(b.startExact && b.endExact && b.start===start && b.end===end)
      endpoint(start,x,0)
      endpoint(end,-x,0)
    } else {
      endpoint(start,...row.start)
      endpoint(end,...row.end)
    }
  }
}

test('parallel lines touch only the outermost native semicircle',async()=>{
  await check(64,0,false)
  await check(64,0,true)
})

test('one outer tangency and two inner overlaps preserve independent tip precision',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?65532:128
  const rows=tangentRows(n,10*n), t=2**-740
  const stable={...rows[0],startAngle:.9,endAngle:1.2}
  const base=await computeAlgebraicNetwork([stable])
  rows.push({...rows[0],startAngle:t,endAngle:t+2**-792},stable)
  // Four cuts and two shared uses on the innermost circle, plus two
  // cuts at the outer tangency. For n=65532 this is exactly 131072.
  const g=await computeAlgebraicNetwork(rows)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
    [4*n+5,2*n+6,2*n-1,1])
  const count=new Uint32Array(rows.length)
  for (const edge of g.edges) for (const u of edge.uses) count[u.source]++
  assert.ok(count.every((v,i)=>v===(i===0?5:i===1 || i===2*n-2?2:1)))
  assert.equal(count.reduce((total,v)=>total+v,0),2*n+8)
  const [tiny,other]=g.angleBounds.slice(-2)
  assert.notEqual(tiny.start,tiny.end)
  assert.equal(g.exponent,base.exponent)
  for (const key of ['start','end']) {
    assert.equal(tiny[key+'Bits']??tiny.bits,1536)
    assert.equal(other[key+'Bits']??other.bits,96)
    assert.deepEqual(g.points[other[key]],base.points[base.angleBounds[0][key]])
  }
  if (n===65532) await assert.rejects(computeAlgebraicNetwork([
    ...rows,{...rows[0],startAngle:-Math.PI/2,endAngle:0},
  ]),e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})

test('one radius ULP separates the supports or forms a two-edge lens',async()=>{
  for (const step of [-1,1]) for (const reverse of [false,true]) await check(64,step,reverse)
})

test('a tangent splits all nine nested trims on the outer support',async()=>{
  const n=64, m=9, rows=[]
  for (const curve of tangentRows(n,10*n)) {
    if (!curve.center) { rows.push(curve); continue }
    for (let i=0;i<m;i++) rows.push({...curve,startAngle:i/100})
  }
  const g=await computeAlgebraicNetwork(rows)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
    [(m+3)*n+1,(m+1)*n+2,2*n-1,1])
  const count=new Uint32Array(rows.length)
  for (const edge of g.edges) for (const u of edge.uses) count[u.source]++
  for (let i=0;i<n;i++) {
    for (let j=0;j<m;j++) assert.equal(count[i*(m+1)+j],m-j+Number(i===n-1))
    assert.equal(count[i*(m+1)+m],1+Number(!i))
  }
})

test('the far side of a major arc has a gap open at both chord tips',async()=>{
  // Bulge 3/2 selects the part of radius 13r to the right of x=-5r.
  // A segment ending at x=-1 reaches the left root only, so |y| must
  // be at least 12r. Test both sides of the first reachable endpoint.
  const n=64, rows=[]
  const line=y=>({start:[-32*n,y,0],end:[-1,y,0],bulge:0})
  for (let i=0;i<n;i++) {
    const r=n+i
    rows.push({start:[-5*r,-12*r,0],end:[-5*r,12*r,0],bulge:1.5},line(i/256))
  }
  for (const sign of [-1,1]) for (const step of [-1,0,1]) {
    const probe=line(sign*(12*n+step*2**-43))
    const g=await computeAlgebraicNetwork([...rows,probe])
    const hit=Number(step>=0), interior=Number(step>0)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
      [4*n+2+interior,2*n+1+hit+interior,2*n+1-hit,1])
    const count=new Uint32Array(2*n+1)
    for (const edge of g.edges) for (const u of edge.uses) count[u.source]++
    assert.equal(count[0],1+interior)
    assert.equal(count[2*n],1+hit)
    assert.ok(count.subarray(1,2*n).every(v=>v===1))
  }
})

for (const quarter of [false,true]) {
  const name=quarter?'x+y on first-quadrant arcs':'x-y on upper semicircles'
  test(name+' excludes off-arc roots and retains axis contacts',async()=>{
    const n=64, w=16*n, rows=[]
    const line=c=>{
      const p=x=>[x,quarter?c-x:x-c,0]
      return {start:p(-w),end:p(w),bulge:0}
    }
    // On the selected arcs x+y >= R or x-y <= R, respectively.
    for (let i=0;i<n;i++) {
      rows.push({center:[0,0,0],radius:10*n+i,startAngle:0,
        endAngle:quarter?Math.PI/2:Math.PI,clockwise:false},line((quarter?n:12*n)+i))
    }
    const arc=quarter?0:2*n-2, boundary=2*n, radius=rows[arc].radius
    for (const touch of [false,true]) {
      const input=touch?[...rows,line(radius)]:rows
      const g=await computeAlgebraicNetwork(input)
      const lens=Number(touch && quarter), hits=touch?(quarter?2:1):0
      assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,g.faces[0].holes.length],
        [2*input.length,input.length+hits,2*n+lens,1+lens,2*n])
      const counts=input.map(()=>0), ends=[]
      for (const {from,to,uses} of g.edges) {
        assert.equal(uses.length,1)
        const [{source}]=uses
        counts[source]++
        if (source===boundary) ends.push(from,to)
      }
      assert.deepEqual(counts,input.map((_,i)=>i===boundary?1+hits:1))
      if (!touch) continue
      const b=g.angleBounds.find(t=>t.source===arc)
      assert.ok(b.startExact && b.endExact)
      const tips=quarter?[[b.start,radius,0],[b.end,0,radius]]:[[b.start,radius,0]]
      for (const [id,x,y] of tips) {
        assert.equal(ends.filter(j=>j===id).length,2)
        const p=g.points[id], scale=BigInt(p.w)<<BigInt(-g.exponent)
        assert.equal(BigInt(p.x),BigInt(x)*scale)
        assert.equal(BigInt(p.y),BigInt(y)*scale)
      }
      if (lens) {
        const shell=g.walks[g.faces[1].shell]
        assert.deepEqual(shell.map(d=>g.edges[d>>1].uses[0].source).sort((a,b)=>a-b),[arc,boundary])
      }
    }
  })
}

test('finite horizontal segments split only the inner and outer arcs they reach',async()=>{
  const n=66, inner=10*n, outer=11*n-1 // Both radii are multiples of five.
  for (const reverse of [false,true]) {
    const rows=[]
    const line=(a,b,y)=>({start:[reverse?b:a,y,0],end:[reverse?a:b,y,0],bulge:0})
    for (let i=0;i<n;i++) {
      rows.push({center:[0,0,0],radius:inner+i,clockwise:reverse,
        startAngle:reverse?Math.PI:0,endAngle:reverse?0:Math.PI},
        line(-n,n,n+i),line(9*n,10*n,9*n+i))
    }
    // Only the two 3-4-5 tips reach the annulus, one from each side.
    const touches=[
      [rows[0],line(0,3*inner/5,4*inner/5)],
      [rows[3*n-3],line(10*n,3*outer/5,4*outer/5)],
    ]
    for (const [,tip] of touches) rows.push(tip)
    if (reverse) rows.reverse()
    const g=await computeAlgebraicNetwork(rows)
    assert.deepEqual(g.sources,rows)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,g.faces[0].holes.length],
      [6*n+4,3*n+4,3*n,1,3*n])
    const spans=new Map(rows.map(s=>[s,[]]))
    for (const {from,to,uses} of g.edges) {
      assert.equal(uses.length,1)
      const [u]=uses
      spans.get(rows[u.source]).push(u.reverse?[to,from]:[from,to])
    }
    for (const [s,path] of spans) assert.equal(path.length,touches.some(([arc])=>s===arc)?2:1)
    for (const [arc,tip] of touches) {
      const id=spans.get(tip)[0][reverse?0:1]
      assert.equal(spans.get(arc).filter(edge=>edge.includes(id)).length,2)
      const p=g.points[id], root=BigInt(Math.sqrt(Number(p.r)))
      assert.equal(root*root,BigInt(p.r))
      const scale=BigInt(arc.radius/5)*BigInt(p.w)<<BigInt(-g.exponent)
      assert.equal(BigInt(p.x)+BigInt(p.u)*root,3n*scale)
      assert.equal(BigInt(p.y)+BigInt(p.v)*root,4n*scale)
    }
  }
})

test('parallel segments and upper arcs select opposite roots across the perpendicular foot',async()=>{
  for (const reverse of [false,true]) {
    const n=(!reverse && process.env.KJDRAW_LARGE_NETWORK==='1')?4096:64
    const rows=[]
    for (let i=0;i<n;i++) {
      const h=n+i, a=[-12*n,-12*n+4*h,0], b=[-3*h,h,0]
      // On y=x+4h the foot is (-2h,2h). Since 4h<R, the segment
      // reaches only the lower root and the upper root has x>0.
      rows.push({center:[0,0,0],radius:10*n+i,clockwise:reverse,
        startAngle:reverse?Math.PI:0,endAngle:reverse?0:Math.PI},
        {start:reverse?b:a,end:reverse?a:b,bulge:0})
    }
    if (reverse) rows.reverse()
    const probe=reverse?2*n-2:1
    for (const extend of [false,true]) {
      if (extend) rows[probe][reverse?'start':'end']=[12*n,16*n,0]
      const g=await computeAlgebraicNetwork(rows)
      const hits=extend?n:0, components=2*n-hits
      assert.deepEqual(g.sources,rows)
      assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,g.faces[0].holes.length],
        [4*n+hits,2*n+2*hits,components,1,components])
      const paths=rows.map(()=>new Map())
      for (const {from,to,uses} of g.edges) {
        assert.equal(uses.length,1)
        const [u]=uses
        paths[u.source].set(u.reverse?to:from,u.reverse?from:to)
      }
      assert.equal(g.angleBounds.length,n)
      for (const [i,s] of rows.entries()) {
        const cuts=i===probe?hits:Number(extend && 'center' in s)
        assert.equal(paths[i].size,1+cuts,'source '+i)
      }
      if (!extend) continue

      // The upper root moves right as the radius grows. Reversing both
      // traversal and input keeps the expected crossings in source order.
      const next=paths[probe], incoming=new Set(next.values())
      let p=[...next.keys()].find(id=>!incoming.has(id))
      for (const {source,start,end} of g.angleBounds.toSorted((a,b)=>a.source-b.source)) {
        p=next.get(p)
        assert.equal(paths[source].get(start),p)
        assert.equal(paths[source].get(p),end)
      }
      assert.ok(next.has(p) && !next.has(next.get(p)))
    }
  }
})

test('a reversed bulge representing a native semicircle splits at every nested ARC tip',async()=>{
  const half={center:[0,0,0],radius:100,startAngle:0,endAngle:Math.PI,clockwise:false}
  const rows=Array.from({length:9},(_,i)=>({...half,endAngle:(i+1)/8}))
  // The first trim is native, but the bulge precedes its full ARC copy.
  // 27 disjoint pairs bring the mixed block to 64 distinct curves.
  rows.push({start:[-100,0,0],end:[100,0,0],bulge:-1},half,...tangentRows(27,269))
  const g=await computeAlgebraicNetwork(rows)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[119,64,55,1])
  const counts=rows.map(()=>0)
  for (const {uses} of g.edges) {
    for (const u of uses) counts[u.source]++
    const bulge=uses.find(u=>u.source===9)
    if (bulge) assert.ok(uses.some(u=>u.source===10 && u.half===1 && u.reverse!==bulge.reverse))
  }
  assert.deepEqual(counts.slice(0,11),[1,2,3,4,5,6,7,8,9,10,10])
  assert.ok(counts.slice(11).every(n=>n===1))
})
