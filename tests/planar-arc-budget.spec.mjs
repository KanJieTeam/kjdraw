import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

const arc=(startAngle,endAngle,clockwise=false)=>({
  center:[0,0,0],radius:1,startAngle,endAngle,clockwise,
})

test('a one-ulp lower arc coexists with exactly 131072 mixed source intervals',async()=>{
  // Each of the 63 disjoint verticals splits the upper semicircle once.
  // The lower gaps leave two detached trees. 2046*64 + 63*2 + 2 = 131072.
  const n=2046, t=2**-740, u=t+2**-792
  const stable=arc(-1,-.5), tiny=arc(-u,-t)
  const lines=Array.from({length:63},(_,i)=>{
    const x=(i-31)/32
    return {start:[x,0,0],end:[x,2,0],bulge:0}
  })
  const caps=Array.from({length:n},(_,i)=>i%2 ? arc(Math.PI,0,true) : arc(0,Math.PI))
  const input=[stable,tiny,...caps,...lines]
  const g=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(input)))
  const base=await computeAlgebraicNetwork([stable,...lines])
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[195,192,3,1])
  assert.equal(g.faces[0].holes.length,3)
  assert.equal(g.edges.reduce((sum,e)=>sum+e.uses.length,0),131072)
  const [ordinary,close]=g.angleBounds
  assert.equal(ordinary.bits,96)
  assert.equal(close.bits,1536)
  assert.notEqual(close.start,close.end)
  assert.equal(g.exponent,base.exponent)
  for(const key of ['start','end'])
    assert.deepEqual(g.points[ordinary[key]],base.points[base.angleBounds[0][key]])

  const uses=new Uint16Array(input.length)
  for(const edge of g.edges){
    for(const use of edge.uses) uses[use.source]++
    if(edge.uses.length===1) continue
    assert.equal(edge.uses.length,n)
    for(const [i,use] of edge.uses.entries()){
      assert.equal(use.source,i+2)
      assert.equal(use.half,1-i%2)
      assert.equal(use.reverse,Boolean(i%2))
    }
  }
  assert.deepEqual([...uses],[1,1,...caps.map(()=>64),...lines.map(()=>2)])
  // One more reversed copy adds exactly one use and no new geometry.
  await assert.rejects(computeAlgebraicNetwork([...input,arc(-t,-u,true)]),
    e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})

// The two groups are separated in x but interleaved in the input.
// Each upper ARC cuts every local line once. In parallel mode the
// arrangement is a pair of trees. With a shared start every consecutive
// pair encloses precisely one sector. 2*(3*21845 + 1) = 131072 uses.
for(const fan of [false,true]){
  const m=process.env.KJDRAW_LARGE_NETWORK==='1'?21845:128
  test('interleaved ARC cuts on two '+(fan?'fans':'parallel families')+' of '+m+' lines',async ctx=>{
    const input=[]
    for(let i=0;i<m;i++) for(let j=0;j<2;j++){
      const point=t=>[64*m*j+(j?-t:t),fan?(3/4+4*i)*t:3*t/4+8*i,0]
      input.push({start:point(fan?0:-16*m),end:point(fan?16:16*m),bulge:0})
    }
    for(let j=0;j<2;j++)
      input.push({...arc(0,Math.PI),center:[64*m*j,0,0],radius:fan?5:12*m})
    const start=performance.now()
    const g=await computeAlgebraicNetwork(input)
    if(m>128) ctx.diagnostic('solve ms '+Math.round(performance.now()-start)+
      ', process peak RSS KiB '+process.resourceUsage().maxRSS)
    assert.equal(g.points.length,2*(fan?2*m+3:3*m+2))
    assert.equal(g.edges.length,2*(3*m+1))
    assert.equal(g.faces.length,fan?2*m-1:1)
    assert.equal(g.faces[0].holes.length,2)
    const scale=1n<<BigInt(-g.exponent)
    function endpoint(id,[x,y]){
      const p=g.points[id]
      const equal=(a,b,n)=>{
        const d=BigInt(n)*scale*BigInt(p.w)-BigInt(a),u=BigInt(b)
        return d*u>=0n && d*d===u*u*BigInt(p.r)
      }
      return equal(p.x,p.u,x) && equal(p.y,p.v,y)
    }
    const incoming=new Int32Array(2*m).fill(-1),outgoing=incoming.slice()
    const arcs=[new Map(),new Map()]
    for(const e of g.edges){
      assert.equal(e.uses.length,1)
      const [{source,reverse,half}]=e.uses
      assert.equal(typeof reverse,'boolean')
      const [a,b]=reverse?[e.to,e.from]:[e.from,e.to]
      if(source>=2*m){
        assert.equal(half,1)
        const chain=arcs[source-2*m]
        assert.ok(!chain.has(a))
        chain.set(a,b)
      }else{
        assert.equal(half,undefined)
        if(endpoint(a,input[source].start)){
          assert.equal(incoming[source],-1)
          incoming[source]=b
        }else{
          assert.ok(endpoint(b,input[source].end))
          assert.equal(outgoing[source],-1)
          outgoing[source]=a
        }
      }
    }
    // Increasing intercept or slope moves the contact CCW on the left
    // circle. Reflection reverses this order on the right circle.
    for(const [j,chain] of arcs.entries()){
      const {center:[x],radius:r}=input[2*m+j]
      const {start,end}=g.angleBounds[j]
      assert.ok(endpoint(start,[x+r,0]) && endpoint(end,[x-r,0]))
      let tip=start
      for(let i=0;i<m;i++){
        const source=2*(j?m-1-i:i)+j
        assert.notEqual(incoming[source],-1)
        assert.equal(incoming[source],outgoing[source])
        assert.equal(chain.get(tip),incoming[source])
        tip=incoming[source]
      }
      assert.equal(chain.get(tip),end)
      assert.equal(chain.size,m+1)
    }
    const seen=new Uint8Array(2*g.edges.length)
    const origin=d=>d%2?g.edges[d>>1].to:g.edges[d>>1].from
    for(const walk of g.walks) for(let i=0;i<walk.length;i++){
      const d=walk[i]
      assert.equal(seen[d]++,0)
      assert.equal(origin(d^1),origin(walk[(i+1)%walk.length]))
    }
    assert.ok(seen.every(n=>n===1))
    assert.equal(g.walks.length,fan?2*m:2)
    const outside=new Set(g.faces[0].holes)
    assert.equal(outside.size,2)
    for(const id of outside) assert.equal(g.walks[id].length,fan?3*m+5:6*m+2)
    const sectors=new Set()
    for(const {shell,holes} of g.faces.slice(1)){
      assert.equal(holes.length,0)
      const walk=g.walks[shell]
      assert.equal(walk.length,3)
      const [a,b,c]=walk.map(d=>g.edges[d>>1].uses[0].source).sort((x,y)=>x-y)
      assert.equal(b,a+2)
      assert.equal(c,2*m+a%2)
      sectors.add(a)
    }
    assert.equal(sectors.size,fan?2*(m-1):0)
  })
}

test('ten bridges form a grid beside a one-ulp arc at the subdivision limit',async()=>{
  const n=process.env.KJDRAW_LARGE_NETWORK==='1'?3120:128
  const w=16*(n+4), h=12*(n+4)
  const line=(x,y,u,v)=>({start:[x,y,0],end:[u,v,0],bulge:0})
  const bridges=Array.from({length:10},(_,j)=>line(-2*w,-3*j,6*w,-3*j))
  const lines=[]
  for(let i=0;i<n;i++)
    lines.push(line(-w,12*i-h,w,12*i+h),line(3*w,12*i+h,5*w,12*i-h))
  // Only the first rising diagonal cuts the upper semicircle, at (12,9).
  const cap={...arc(0,Math.PI),center:[8,6,0],radius:5}
  const tip=(a,b,cw=false)=>({...arc(a,b,cw),center:[2*w,h+100,0]})
  const t=2**-740,u=t+2**-792,stable=tip(.8,1.2)
  const tiny=Array.from({length:18},(_,i)=>i%2?tip(u,t,true):tip(t,u))
  const rows=[...bridges,cap,...lines,stable,...tiny]
  const base=await computeAlgebraicNetwork([stable])
  const g=await computeAlgebraicNetwork(rows)
  const cells=9*(2*n-1)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],
    [24*n+27,42*n+15,cells+3,cells+1])
  assert.equal(g.faces[0].holes.length,3)
  const ordinary=g.angleBounds[1]
  assert.equal(ordinary.bits,96)
  assert.equal(g.exponent,base.exponent)
  for(const key of ['start','end'])
    assert.deepEqual(g.points[ordinary[key]],base.points[base.angleBounds[0][key]])
  for(const b of g.angleBounds.slice(2)) assert.equal(b.bits,1536)

  // Two columns of diagonals, ordered by increasing x on every bridge.
  // The rising group appears in reverse order, the falling group forward.
  const counts=new Uint32Array(rows.length)
  for(const e of g.edges) for(const u of e.uses) counts[u.source]++
  assert.deepEqual([...counts],[...bridges.map(()=>2*n+1),2,
    ...lines.map((_,i)=>i?11:12),1,...tiny.map(()=>1)])
  const seen=new Set()
  const column=i=>i%2?n+(i>>1):n-1-(i>>1)
  for(const {shell,holes} of g.faces.slice(1)){
    assert.equal(holes.length,0)
    const ids=g.walks[shell].map(d=>g.edges[d>>1].uses[0].source)
    assert.equal(ids.length,4)
    const [a,b]=ids.filter(i=>i<10).sort((x,y)=>x-y)
    const [c,d]=ids.filter(i=>i>10).map(i=>column(i-11)).sort((x,y)=>x-y)
    assert.equal(b,a+1)
    assert.equal(d,c+1)
    seen.add(9*c+a)
  }
  assert.equal(seen.size,cells)
  // 10*(2n+1) bridge spans, 2n*11+1 diagonal spans, 2 cap spans
  // and 19 uses on the detached arcs give 42n+32 = 131072 at n=3120.
  if(n===3120) await assert.rejects(computeAlgebraicNetwork([...rows,tip(u,t,true)]),
    e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})

test('a triple contact is charged once per source before expanding repeated lines',async()=>{
  const line=(x,y,u,v)=>({start:[x,y,0],end:[u,v,0],bulge:0})
  const rows=Array.from({length:1022},(_,i)=>i%2 ? line(64,0,-64,0) : line(-64,0,64,0))
  const bars=Array.from({length:127},(_,i)=>line(i-63,-1,i-63,1))
  const crown={...arc(0,Math.PI),center:[0,-.25,0],radius:.25}
  // The tangent and the middle vertical supply the same cut at (0,0).
  // 1022*128 + 127*2 + 2 = 131072 even with the reversed copies.
  const input=[...rows,...bars,crown]
  const g=await computeAlgebraicNetwork(input)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[385,384,1,1])
  assert.equal(g.edges.filter(e=>e.uses.length===1022).length,128)
  assert.equal(g.edges.reduce((sum,e)=>sum+e.uses.length,0),131072)
  await assert.rejects(computeAlgebraicNetwork([...input,crown]),
    e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})

test('a coincident lower half still costs a span beside 256 long upper sweeps',async()=>{
  const arcs=Array.from({length:256},(_,i)=>{
    const a=(4*Math.floor(i/2)+i%2+1)/256
    return arc(a+2/256,a)
  })
  // Each excluded interval contains exactly one other tip. Of the 514
  // circular intervals (512 tips and two seams), every ARC uses 512.
  const lower={start:[-1,0,0],end:[1,0,0],bulge:1}
  const g=await computeAlgebraicNetwork(arcs)
  assert.equal(g.edges.length,514)
  assert.equal(g.edges.reduce((sum,e)=>sum+e.uses.length,0),131072)
  await assert.rejects(computeAlgebraicNetwork([...arcs,lower]),
    e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})

test('a zero sweep on another circle takes precedence over the subdivision budget in either order',async()=>{
  // The 512 tips and two seams define 514 intervals. Each major ARC
  // omits just one, so the 256 sweeps require 256*513 = 131328 spans.
  const arcs=Array.from({length:256},(_,i)=>arc((2*i+2)/512,(2*i+1)/512))
  await assert.rejects(computeAlgebraicNetwork(arcs),
    e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')

  const zero={...arc(0,0),center:[4,0,0]}
  for(const input of [[...arcs,zero],[zero,...arcs]]){
    await assert.rejects(computeAlgebraicNetwork(input),e=>e.details?.code==='invalid_input')
  }
})
