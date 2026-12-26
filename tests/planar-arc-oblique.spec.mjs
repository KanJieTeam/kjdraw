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

test('ordered oblique lines retain nonadjacent crossings and a native ARC in both directions',async()=>{
  const line=(m,b)=>({start:[-64,b-64*m,0],end:[64,b+64*m,0],bulge:0})
  // A,B,C on the left become C,A,B on the right. C crosses B at
  // (32,34) and A at (48,48), while A and B never meet in the slab.
  const lines=[line(1,0),line(31/32,3),line(7/8,6)]
  for (let i=0;i<61;i++) lines.push(line(1/2+i/512,40+i+i*i/8))
  for (const reverse of [false,true]) {
    const arc={center:[0,0,0],radius:1/8,clockwise:reverse,
      startAngle:reverse?Math.PI:0,endAngle:reverse?0:Math.PI}
    const input=[arc,...lines.map(l=>reverse?{...l,start:l.end,end:l.start}:l)]
    const g=await computeAlgebraicNetwork(input)
    assert.deepEqual(g.sources,input)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[133,71,62,1])
    const at=g.points.map(()=>[]), counts=input.map(()=>0)
    for (const {from,to,uses} of g.edges) {
      assert.equal(uses.length,1)
      const [{source,half}]=uses
      if (source===0) assert.equal(half,reverse?0:1)
      counts[source]++
      at[from].push(source)
      at[to].push(source)
    }
    assert.deepEqual(counts,[2,3,2,3,...Array(61).fill(1)])
    const cuts=new Map()
    for (const [i,ids] of at.entries()) if (ids.length>1)
      cuts.set(pointKey(g.points[i],g.exponent),ids.sort((a,b)=>a-b))
    const grid=(x,y)=>[8*x,8*y].join(',')
    assert.deepEqual(cuts,new Map([
      ['cut',[0,0,1,1]], [grid(32,34),[2,2,3,3]], [grid(48,48),[1,1,3,3]],
    ]))
  }
})

test('a reversed transversal retains boundary ties, a collinear overlap and a native ARC',async()=>{
  const rows=[], paths=[]
  function add(path,arc) {
    rows.push(arc??{start:[...path[0],0],end:[...path.at(-1),0],bulge:0})
    paths.push(path.map(([x,y])=>[8*x,8*y].join(',')))
  }
  // The lines stay strictly ordered on [-1024,1024]. Each meets y=-x
  // at x=32i, including ties at both ends of the slab.
  const cross=[]
  for (let i=-32;i<=32;i++) {
    const k=32*i, m=1/2+i/256, at=x=>[x,m*(x-k)-k]
    cross.unshift(at(k))
    const cuts=i===0?[[-2,-1],[0,0],[2,1]]:Math.abs(i)===32?[]:[at(k)]
    add([at(-1024),...cuts,at(1024)])
  }
  // The upper semicircle meets the transversal at its right tip and top.
  cross.splice(32,0,[16,-16],[15,-15])
  add(cross)
  add([[2,1],[0,0],[-2,-1]])
  add([[16,-16],[15,-15],[14,-16]],{center:[15,-16,0],radius:1,
    startAngle:0,endAngle:Math.PI,clockwise:false})

  const g=await computeAlgebraicNetwork(rows)
  assert.deepEqual(g.sources,rows)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[198,198,2,2])
  // Rational contacts may still be encoded with a perfect-square radical.
  const keys=g.points.map(p=>{
    const r=BigInt(p.r), root=BigInt(Math.sqrt(Number(r)))
    assert.equal(root*root,r)
    const coord=(a,b)=>BigInt(a)+BigInt(b)*root
    return pointKey({x:coord(p.x,p.u),y:coord(p.y,p.v),u:0,v:0,w:p.w},g.exponent)
  })
  assert.equal(new Set(keys).size,keys.length)
  assert.equal(g.walks[g.faces[1].shell].length,2)
  const spans=rows.map(()=>[])
  for (const {from,to,uses} of g.edges) for (const {source,reverse,half} of uses) {
    assert.equal(half,source===rows.length-1?1:undefined)
    spans[source].push(reverse?[keys[to],keys[from]]:[keys[from],keys[to]])
  }
  for (const [i,path] of paths.entries())
    assert.deepEqual(spans[i].sort(),path.slice(1).map((b,j)=>[path[j],b]).sort(),'source '+i)
})

test('an oblique network at the use limit refines only the one-ulp overlap',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?65532:128
  const w=16*n,t=2**-740,u=t+2**-792
  const arc=(startAngle,endAngle,clockwise=false)=>({
    center:[0,0,0],radius:1/8,startAngle,endAngle,clockwise,
  })
  const line=(a,b)=>({start:[-w,b-a*w,0],end:[w,b+a*w,0],bulge:0})
  const stable=arc(-1,-.5)
  const input=[arc(0,Math.PI),arc(t,u),stable,arc(-.5,-1,true)]
  for (let i=0;i<n;i++) input.push(line(1,i),line(.5,12*n+i))
  const base=await computeAlgebraicNetwork([stable])
  const g=await computeAlgebraicNetwork(input)
  // The top ARC splits at t, u and the crossing on y=x. The lower
  // ARC and its reversed copy form one detached geometric edge.
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
    [4*n+7,2*n+6,2*n+1,1])
  assert.equal(g.faces[0].holes.length,2*n+1)
  const counts=new Uint32Array(input.length)
  for (const e of g.edges) for (const use of e.uses) counts[use.source]++
  assert.deepEqual([...counts.subarray(0,5)],[4,1,1,1,2])
  assert.ok(counts.subarray(5).every(v=>v===1))
  assert.equal(counts.reduce((sum,v)=>sum+v,0),2*n+8)
  const [,close,free,back]=g.angleBounds
  assert.equal(close.bits,1536)
  assert.notEqual(close.start,close.end)
  assert.equal(free.bits,96)
  assert.deepEqual([free.start,free.end],[back.end,back.start])
  assert.equal(g.exponent,base.exponent)
  for (const key of ['start','end'])
    assert.deepEqual(g.points[free[key]],base.points[base.angleBounds[0][key]])
  if (n===65532) await assert.rejects(computeAlgebraicNetwork([...input,arc(u,t,true)]),
    e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})

test('two oblique fans retain a bridging semicircle through both junctions',async()=>{
  const n=64,w=16*n
  const arc={center:[0,3*n,0],radius:3*n,startAngle:-Math.PI/2,endAngle:Math.PI/2,clockwise:false}
  const rows=[arc]
  // Every pair in each fan crosses. The fans overlap on both axes
  // but have a strict gap in 4y-3x. Only the ARC spans this gap.
  for (let i=0;i<n;i++) for (const j of [0,1]) {
    const h=(j?10:14)*n+i/4,y=j*6*n
    rows.push({start:[-w,y-h,0],end:[w,y+h,0],bulge:0})
  }
  for (const input of [rows,rows.toReversed()]) {
    const g=await computeAlgebraicNetwork(input)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
      [5*n+3,6*n+2,n+1,n+1])
    const shells=g.faces.slice(1).map(f=>g.walks[f.shell].length)
    assert.equal(shells.filter(k=>k===2).length,1)
    assert.equal(shells.filter(k=>k===3).length,n-1)
    const [{start,end}]=g.angleBounds
    const next=new Map(),at=g.points.map(()=>[])
    for (const {from,to,uses} of g.edges) {
      assert.equal(uses.length,1)
      const [{source,reverse}]=uses,e=input[source]
      if (e===arc) next.set(reverse?to:from,reverse?from:to)
      else { at[from].push(e); at[to].push(e) }
    }
    assert.equal(next.size,n+2)
    assert.equal(at[start].length,2*n)
    assert.equal(at[end].length,2*n)
    // Each rising line through the bottom junction returns to
    // the circle before its rightmost seam, in increasing slope order.
    let p=start
    for (let i=0;i<n;i++) {
      p=next.get(p)
      assert.deepEqual(at[p],[rows[2*i+1],rows[2*i+1]])
    }
    assert.equal(next.get(next.get(p)),end)
  }
})

const grids=process.env.KJDRAW_LARGE_NETWORK==='1'?[[512,24],[740,88]]:[[128,24]]
for (const [n,m] of grids) test(`dense ${n} by ${m} oblique grid retains every cell and ARC cut`,async()=>{
  const w=16*n,limit=n===740
  const arc=(startAngle,endAngle)=>({center:[0,0,0],radius:1/8,clockwise:false,startAngle,endAngle})
  const rows=[arc(0,Math.PI)]
  const line=(left,right)=>({start:[-w,left,0],end:[w,right,0],bulge:0})
  const a=[], b=[]
  // Both families keep their internal order. Every B starts below all A
  // and ends above all A. Only A[0] passes through the small semicircle.
  for (let i=0;i<n;i++) {
    const h=14*n+i/4
    a.push(rows.length)
    rows.push(line(i-h,i+h))
    const j=b.length
    if (i===Math.floor(j*n/m)) {
      b.push(rows.length)
      rows.push(line(-15*n+j,16*n+j))
    }
  }
  // The lower right quarter meets only the upper ARC's right tip.
  // The extra eighth turn from -135 to -90 degrees also misses every line.
  if (limit) rows.push(arc(-Math.PI/2,0))
  const g=await computeAlgebraicNetwork(rows)
  assert.deepEqual(g.sources,rows)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],
    [2*(n+m)+n*m+3+Number(limit),n+m+2*n*m+3+Number(limit),(n-1)*(m-1)+1])
  const counts=new Uint32Array(rows.length)
  const sources=g.edges.map(({uses})=>{
    assert.equal(uses.length,1)
    const [{source}]=uses
    counts[source]++
    return source
  })
  assert.equal(counts[0],2)
  for (const [i,id] of a.entries()) assert.equal(counts[id],m+1+Number(i===0))
  for (const id of b) assert.equal(counts[id],n+1)

  // Each pair of consecutive lines in A and B bounds exactly one face.
  const key=ids=>ids.sort((x,y)=>x-y).join(',')
  const cells=new Set()
  for (let i=1;i<n;i++) for (let j=1;j<m;j++)
    cells.add(key([a[i-1],a[i],b[j-1],b[j]]))
  for (const {shell} of g.faces.slice(1)) {
    const boundary=key(g.walks[shell].map(d=>sources[d>>1]))
    assert.ok(cells.delete(boundary),'unexpected or repeated cell '+boundary)
  }
  assert.equal(cells.size,0)
  if (limit) {
    assert.equal(counts.at(-1),1)
    assert.equal(g.edges.length,131072)
    await assert.rejects(computeAlgebraicNetwork([...rows,arc(-3*Math.PI/4,-Math.PI/2)]),
      e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
  }
})

test('fully reversed support order leaves only finite segment and native ARC cuts',async()=>{
  const n=128
  for (const k of [0,1]) for (const mirror of [1,-1]) for (const reverse of [false,true]) {
    // Before reflection, supports t and u cross at x=2^24/(2048+t+u),
    // strictly between 4096 and 8192. Only the first k+1 lines reach that far.
    const lines=Array.from({length:n},(_,i)=>{
      const t=i?512+(i-1)/1024:0
      const point=x=>[mirror*x,t+(3/4-t*(2048+t)/2**24)*x,0]
      const a=point(-4096),b=point(i<=k?8192:4096)
      return {start:reverse?b:a,end:reverse?a:b,bulge:0}
    })
    const arc={center:[0,0,0],radius:5,clockwise:reverse,
      startAngle:reverse?Math.PI:0,endAngle:reverse?0:Math.PI}
    const rows=[arc,...lines]
    if (reverse) rows.reverse()
    const g=await computeAlgebraicNetwork(rows)
    assert.deepEqual(g.sources,rows)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
      [2*n+3+k,n+3+2*k,n-k,1])
    const at=g.points.map(()=>[]),counts=rows.map(()=>0)
    for (const {from,to,uses} of g.edges) {
      assert.equal(uses.length,1)
      const [{source}]=uses
      counts[source]++
      at[from].push(source)
      at[to].push(source)
    }
    if (reverse) counts.reverse()
    assert.deepEqual(counts,[2,2+k,1+k,...Array(n-2).fill(1)])
    // The upper semicircle and the optional second long line cut line 0.
    const cuts=at.flatMap((ids,i)=>ids.length>1?[i]:[])
    assert.equal(cuts.length,1+k)
    function checkCut(other,x,y,d) {
      const a=rows.indexOf(lines[0]),b=rows.indexOf(other)
      const i=cuts.find(j=>at[j].includes(b))
      assert.deepEqual(at[i]?.sort(),[a,a,b,b].sort())
      const p=g.points[i],r=BigInt(p.r),root=BigInt(Math.sqrt(Number(r)))
      assert.equal(root*root,r)
      const den=BigInt(p.w)<<BigInt(-g.exponent)
      const coord=(a,b)=>(BigInt(a)+BigInt(b)*root)*d
      assert.equal(coord(p.x,p.u),BigInt(mirror)*x*den)
      assert.equal(coord(p.y,p.v),y*den)
    }
    checkCut(arc,4n,3n,1n)
    if (k) checkCut(lines[1],32768n,24576n,5n)
  }
})

test('a longer line extends the ordered slab exactly to a shared support intersection',async()=>{
  const n=64
  for (const mirror of [1,-1]) for (const reverse of [false,true]) {
    function line(end,y) {
      const point=x=>[mirror*x,y(x),0]
      return {start:point(reverse?end:-4),end:point(reverse?-4:end),bulge:0}
    }
    // The short supports tie at (8,4) outside [-4,4]. Extending the slab
    // to 8 reaches that old constraint even though the new line is above it.
    const short=Array.from({length:n},(_,i)=>line(4,x=>x/2+i*(8-x)/1024))
    const long=line(8,x=>x/2+2), probe=line(12,x=>3*x/4)
    const rows=[...short,long,probe]
    if (reverse) rows.reverse()
    const g=await computeAlgebraicNetwork(rows)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[3*n+4,3*n+3,1,1])
    const at=g.points.map(()=>[])
    for (const {from,to,uses} of g.edges) {
      assert.equal(uses.length,1)
      const s=rows[uses[0].source]
      at[from].push(s)
      at[to].push(s)
    }
    // The probe crosses each short at x=8i/(256+i), then meets the
    // endpoint of the long line at (8,6). Only the probe splits there.
    const hits=at.flatMap((ids,i)=>ids.length>1?[i]:[])
    assert.equal(hits.length,n+1)
    for (const [i,s] of [...short,long].entries()) {
      const id=hits.find(j=>at[j].includes(s))
      assert.deepEqual(at[id]?.filter(t=>t!==probe),i<n?[s,s]:[s])
      assert.equal(at[id].length,i<n?4:3)
      const p=g.points[id], d=BigInt(i<n?256+i:1)
      const scale=BigInt(i<n?i:1)*BigInt(p.w)<<BigInt(-g.exponent)
      assert.equal(BigInt(p.x)*d,BigInt(8*mirror)*scale)
      assert.equal(BigInt(p.y)*d,6n*scale)
    }
  }
})
