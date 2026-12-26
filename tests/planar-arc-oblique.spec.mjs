import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

// Use eighths of a world unit. The only irrational point is the upper
// intersection with y=x, where both coordinates equal sqrt(2)/2 in this grid.
function pointKey(p,exponent) {
  const scale=1n<<BigInt(Math.max(0,exponent+3))
  const w=BigInt(p.w)<<BigInt(Math.max(0,-exponent-3))
  const [x,y,u,v]=[p.x,p.y,p.u,p.v].map(a=>BigInt(a)*scale)
  assert.ok(w>0n)
  if (u || v) {
    assert.ok(x===0n && y===0n && u===v && u>0n)
    assert.equal(2n*u*u*BigInt(p.r),w*w)
    return 'cut'
  }
  assert.ok(x%w===0n && y%w===0n)
  return [x/w,y/w].join(',')
}

test('interleaved oblique line families preserve the sole native ARC crossing',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?8192:128
  const w=16*n
  const line=(a,b)=>({start:[-w,b-a*w,0],end:[w,b+a*w,0],bulge:0})
  const rows=[{center:[0,0,0],radius:1/8,clockwise:false,startAngle:0,endAngle:Math.PI}]
  // Axis-aligned boxes overlap, but y-x is at most n-1 in the first
  // family and at least 12n-w/2 = 4n in the second.
  for (let i=0;i<n;i++) rows.push(line(1,i),line(0.5,12*n+i))
  const g=await computeAlgebraicNetwork(rows)
  assert.deepEqual(g.sources,rows)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[4*n+3,2*n+3,2*n,1])
  const keys=g.points.map(p=>pointKey(p,g.exponent))
  assert.equal(new Set(keys).size,keys.length)
  assert.equal(g.angleBounds.length,1)
  const [arc]=g.angleBounds
  assert.deepEqual([arc.source,keys[arc.start],keys[arc.end],arc.startExact,arc.endExact],[0,'1,0','-1,0',true,true])

  // Match each directed span to its source without assuming edge order.
  const key=([x,y])=>[8*x,8*y].join(',')
  const spans=new Map()
  for (const [i,{from,to,uses}] of g.edges.entries()) {
    assert.equal(uses.length,1)
    const {source,reverse,half}=uses[0]
    assert.equal(typeof reverse,'boolean')
    assert.equal(half,source===0?1:undefined)
    const [a,b]=reverse?[to,from]:[from,to]
    spans.set(keys[a]+'>'+keys[b],{source,dart:2*i+Number(reverse)})
  }
  function take(source,a,b) {
    const id=a+'>'+b
    const span=spans.get(id)
    assert.equal(span?.source,source,id)
    spans.delete(id)
    return span.dart
  }
  const a=take(0,'1,0','cut'), b=take(0,'cut','-1,0')
  const c=take(1,key(rows[1].start),'cut'), d=take(1,'cut',key(rows[1].end))
  const next=new Map()
  function cycle(path) {
    path.forEach((dart,i)=>next.set(dart,path[(i+1)%path.length]))
  }
  // From the right ARC tip, visit the southwest, left and northeast
  // leaves in order. Every other component is a single isolated line.
  cycle([a,c^1,c,b,b^1,d,d^1,a^1])
  for (let i=2;i<rows.length;i++) {
    const dart=take(i,key(rows[i].start),key(rows[i].end))
    cycle([dart,dart^1])
  }
  assert.equal(spans.size,0)
  assert.equal(g.faces[0].shell,null)
  assert.deepEqual([...g.faces[0].holes].sort((x,y)=>x-y),g.walks.map((_,i)=>i))
  for (const walk of g.walks) for (const [i,dart] of walk.entries()) {
    assert.equal(next.get(dart),walk[(i+1)%walk.length])
    next.delete(dart)
  }
  assert.equal(next.size,0)
})

for (const [k,expected] of [
  [1,[514,258,256,1]],
  [0,[513,259,256,2]],
  [-1,[516,262,256,2]]
]) test('oblique families and native ARC at '+k+' ULP in both input orders',async()=>{
  const n=128,w=2048,ulp=2**-41
  const line=(a,b)=>({start:[-w,b-a*w,0],end:[w,b+a*w,0],bulge:0})
  const arc={center:[2046,2173.5,0],radius:0.5,startAngle:0,endAngle:Math.PI/2,clockwise:false}
  const rows=[arc]
  for (let i=0;i<n;i++) rows.push(line(1,i),line(0.5,1151+i+k*ulp))
  // Only y=x+127 and y=x/2+1151+k*ulp can meet, at x=w+2*k*ulp.
  const a=rows[2*n-1],b=rows[2]
  assert.equal(b.end[1]-a.end[1],k*ulp)
  for (const input of [rows,[...rows].reverse()]) {
    const g=await computeAlgebraicNetwork(input)
    assert.deepEqual(g.sources,input)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],expected)
    const at=g.points.map(()=>[]),counts=input.map(()=>0)
    for (const {from,to,uses} of g.edges) {
      assert.equal(uses.length,1)
      const {source}=uses[0]
      counts[source]++
      at[from].push(input[source])
      at[to].push(input[source])
    }
    assert.deepEqual(counts,input.map(s=>s===a?2+Number(k<0):s===b?2-k:s===arc?1+Number(k<0):1))
    const hits=(s,t)=>at.flatMap((v,i)=>v.includes(s)&&v.includes(t)?[i]:[])
    const ab=hits(a,b)
    assert.equal(ab.length,Number(k<=0))
    if (k<=0) {
      const p=g.points[ab[0]],den=BigInt(p.w)<<BigInt(-g.exponent)
      assert.equal(BigInt(p.x)<<41n,BigInt((w+2*k*ulp)/ulp)*den)
      assert.equal(BigInt(p.y)<<41n,BigInt((2175+2*k*ulp)/ulp)*den)
      assert.equal(at[ab[0]].length,k===0?2:4)
      const shell=g.walks[g.faces[1].shell]
      assert.equal(shell.length,3)
      assert.deepEqual(new Set(shell.map(d=>input[g.edges[d>>1].uses[0].source])),new Set([a,b,arc]))
    }
    // The ARC starts on a. Its upper tip lies on b only at zero gap.
    assert.equal(g.angleBounds.length,1)
    const [{source,start,end}]=g.angleBounds
    assert.equal(input[source],arc)
    assert.deepEqual(hits(a,arc),[start])
    assert.equal(at[start].length,3)
    const cut=hits(b,arc)
    assert.equal(cut.length,Number(k<=0))
    assert.equal(at[end].length,k===0?3:1)
    if (k===0) assert.deepEqual(cut,[end])
    if (k<0) {
      assert.notEqual(cut[0],end)
      assert.equal(at[cut[0]].length,4)
    }
  }
})
