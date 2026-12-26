import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeAlgebraicNetwork, createKJDrawSDK, previewAlgebraicNetwork,
} from '../packages/kjdraw-sdk/src/index.js'
import {algebraicMath} from '../scripts/benchmarks/planar/algebraic-graph-check.mjs'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {angleNetworkCases} from '../scripts/benchmarks/planar/algebraic-arc-cases.mjs'

const arc=(startAngle,endAngle,clockwise=false)=>({
  center:[0,0,0],radius:1,startAngle,endAngle,clockwise,
})
const ring=(x,y,u,v)=>[x,y,0,u,v]
const api=raw=>raw.map(s=>Array.isArray(s)
  ? {start:[s[0],s[1],0],end:[s[3],s[4],0],bulge:s[2]} : s)
const reopen=data=>JSON.parse(JSON.stringify(data))
async function verify(raw) {
  const g=reopen(await computeAlgebraicNetwork(api(raw)))
  checkNetwork(raw,g)
  return g
}

test('native angle networks survive reversal, seam cuts and coincident intervals',async()=>{
  let checked=0
  for(const {id,raw,expected} of angleNetworkCases()){
    const g=await verify(raw)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length-1],expected,id)
    checked++
  }
  assert.equal(checked,284)
})

test('a subnormal sweep distinguishes intersections one subnormal unit apart',async()=>{
  const t=Number.MIN_VALUE
  const raw=[arc(0,t),ring(0,t,2,t),ring(0,2*t,2,2*t)]
  const g=await verify(raw)
  // 2*Math.PI is slightly smaller than the true full turn, so sin(2π*t/TAU)>t.
  assert.equal(g.points.length,7)
  assert.equal(g.edges.length,5)
  assert.equal(g.angleBounds.length,1)
  assert.equal(g.angleBounds[0].startExact,true)
  assert.equal(g.angleBounds[0].endExact,false)
  assert.ok(g.angleBounds[0].bits>=1536)
  const bad=structuredClone(g)
  bad.angleBounds[0].endExact=true
  assert.throws(()=>checkNetwork(raw,bad))
})

test('refining a later angle preserves prior line cuts and input identity',async()=>{
  const segment=ring(-2,0,2,0)
  // At 96 bits the angle enclosure straddles the cut by the last
  // horizontal line. Narrowing the interval separates the two.
  const a=2**-80
  const request=[segment,ring(0,-2,0,2),ring(0.5,a,2,a),arc(-1,a)]
  const frozen=structuredClone(request)
  const g=await verify(request)
  assert.deepEqual(request,frozen)
  assert.equal(g.edges.filter(e=>e.uses.some(u=>u.source===0)).length,3)
  assert.equal(g.edges.filter(e=>e.uses.some(u=>u.source===1)).length,2)
  assert.equal(g.edges.filter(e=>e.uses.some(u=>u.source===2)).length,2)
  const precision=({bits,startBits,endBits})=>[bits,startBits,endBits]
  assert.deepEqual(precision(g.angleBounds[0]),[96,96,192])
  const reverse=await verify([arc(a,-1,true),...request.slice(0,3)])
  assert.deepEqual(precision(reverse.angleBounds[0]),[96,192,96])
  assert.equal(reverse.exponent,g.exponent)
  assert.equal(reverse.points.length,g.points.length)
  // Different supporting pairs can encode the same radical point.
  const point=p=>Object.fromEntries(Object.entries(p).map(([k,v])=>[k,BigInt(v)]))
  for (const [i,p] of g.points.entries()) {
    assert.equal(algebraicMath.compare(point(p),point(reverse.points[i])),0)
  }
})

test('zero or incomplete angular sweeps never default to a full circle',async()=>{
  const a=arc(0,1)
  for(const item of [
    arc(0,2*Math.PI), arc(-Math.PI,Math.PI), arc(1,1), arc(0,Infinity),
    {center:a.center,radius:1,startAngle:0,clockwise:false},
    {...a,clockwise:0}, {...a,bulge:1},
  ]){
    await assert.rejects(computeAlgebraicNetwork([item]), e=>e.details?.code==='invalid_input')
  }
  const short=await verify([arc(Number.MAX_VALUE,-Number.MAX_VALUE)])
  assert.equal(short.faces.length,1)
})

test('document selection maps ARC, LINE, CIRCLE and bulge spans back to source IDs',async()=>{
  const sdk=createKJDrawSDK(), doc=sdk.createDocument({units:'millimeter'})
  const half=arc(0,Math.PI)
  await doc.transact('Mixed network',tx=>{
    const {clockwise,...payload}=half
    tx.createEntity('ARC',payload,{id:'upper'})
    tx.createEntity('LINE',{start:[0,-3,0],end:[0,3,0]},{id:'axis'})
    tx.createEntity('CIRCLE',{center:[0,0,0],radius:2},{id:'rim'})
    tx.createEntity('LWPOLYLINE',{closed:false,vertices:[
      {point:[-1,0,0],bulge:1},{point:[1,0,0]},{point:[3,0,0]},
    ]},{id:'path'})
  })
  const before=[doc.serialize(),JSON.stringify(doc.history),doc.revision]
  const ids=['upper','axis','rim','path']
  const q={expectedRevision:doc.revision,ids}
  const promise=previewAlgebraicNetwork(doc,q)
  ids.reverse()
  const result=await promise
  assert.ok(Object.isFrozen(result.graph.angleBounds[0]))
  assert.deepEqual(result.sourceIds,['upper','axis','rim','path','path'])
  assert.deepEqual(result.segmentIndices,[0,0,0,0,1])
  assert.equal(result.units,'millimeter')
  // Two inner faces, three in the annulus, and the unbounded face.
  assert.equal(result.graph.faces.length,6)
  checkNetwork([half,ring(0,-3,0,3),{center:[0,0,0],radius:2,clockwise:false},
    [-1,0,1,1,0],ring(1,0,3,0)],reopen(result.graph))
  assert.deepEqual([doc.serialize(),JSON.stringify(doc.history),doc.revision],before)
  const opened=await sdk.readDocument(doc.serialize(),{format:'KJD'})
  ids.reverse()
  assert.deepEqual(await previewAlgebraicNetwork(opened,q),result)
  for (const ids of [[],['missing'],['axis','axis']]) {
    await assert.rejects(previewAlgebraicNetwork(doc,{...q,ids}))
  }
  const wasmUrl=new URL('../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url)
  const wait=assert.rejects(previewAlgebraicNetwork(doc,q,{wasmUrl}),/revision/i)
  await doc.transact('Concurrent edit',tx=>{tx.createEntity('ARC',arc(1,2),{id:'another'})})
  await wait
})

test('a 270 to 90 degree DXF arc uses the right half after import',async()=>{
  const sdk=createKJDrawSDK()
  const dxf=[0,'SECTION',2,'ENTITIES',0,'ARC',8,0,10,0,20,0,30,0,40,1,50,270,51,90,
    0,'LINE',8,0,10,-2,20,0,11,2,21,0,0,'ENDSEC',0,'EOF',''].join('\n')
  const doc=await sdk.readDocument(dxf,{format:'DXF'})
  const ids=['ARC','LINE'].map(type=>doc.listEntities({type})[0].id)
  const {graph}=await previewAlgebraicNetwork(doc,{expectedRevision:doc.revision,ids})
  const raw=[arc(3*Math.PI/2,Math.PI/2),ring(-2,0,2,0)]
  checkNetwork(raw,reopen(graph))
  assert.deepEqual([graph.points.length,graph.edges.length,graph.faces.length],[5,4,1])
})

test('dense coincident input retains every source, direction and semicircle',async()=>{
  for (const kind of ['line','circle','arc']) {
    const n=kind==='line' ? 1024 : 384
    const input=Array.from({length:n},(_,i)=>{
      const cw=!!(i%2)
      if (kind==='line') return cw ? ring(1,0,-1,0) : ring(-1,0,1,0)
      if (kind==='circle') return {center:[0,0,0],radius:1,clockwise:cw}
      return cw ? arc(5,0.1,true) : arc(0.1,5)
    })
    const axis=ring(0,-2,0,2)
    const compact=await verify([input[0],axis])
    const g=reopen(await computeAlgebraicNetwork(api([...input,axis])))
    const expected=kind==='line' ? [5,4,1] : kind==='circle' ? [6,7,3] : [7,7,2]
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],expected)
    assert.deepEqual(g.points,compact.points)
    assert.deepEqual(g.walks,compact.walks)
    assert.deepEqual(g.faces,compact.faces)
    for (const [i,{uses,from,to}] of g.edges.entries()) {
      const ref=compact.edges[i]
      assert.deepEqual([from,to],[ref.from,ref.to])
      const [u]=ref.uses
      if (u.source===1) assert.deepEqual(uses,[{source:n,reverse:false}])
      else {
        assert.equal(uses.length,n)
        for(const [source,use] of uses.entries()){
          const reverse=!!(source%2)
          const want={source,reverse}
          if (kind!=='line') want.half=u.half^(source%2)
          assert.deepEqual(use,want)
        }
      }
    }
    if(kind==='arc') for(const [i,b] of g.angleBounds.entries()) {
      const {start,end}=compact.angleBounds[0]
      assert.equal(b.source,i)
      assert.deepEqual([b.start,b.end], i%2 ? [end,start] : [start,end])
    }
  }
})

test('overlap compression preserves the limit on expanded uses',async()=>{
  const repeats=Array.from({length:1024},()=>ring(-20,0,20,0))
  const lines=Array.from({length:16},(_,i)=>ring(i,-1,i,1))
  const g=await computeAlgebraicNetwork(api([...repeats,...lines]))
  assert.equal(g.edges.length,49)
  assert.equal(g.edges.filter(e=>e.uses.length===1024).length,17)
  assert.equal(g.faces.length,1)
  const dense=Array.from({length:128},(_,i)=>ring(i/8,-1,i/8,1))
  await assert.rejects(computeAlgebraicNetwork(api([...repeats,...dense])),e=>
    e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget')
})

test('bulge arcs and opposite directed ARC halves share contact cuts',async()=>{
  const raw=[arc(0,Math.PI),[-1,0,-1,1,0],arc(Math.PI,0,true),
    {center:[0,0,0],radius:1,clockwise:true},ring(0,-2,0,2)]
  const g=await verify(raw)
  const upper=g.edges.filter(e=>e.uses.some(u=>u.source===0))
  assert.equal(upper.length,2)
  for(const edge of upper)assert.deepEqual(edge.uses,[
    {source:0,half:1,reverse:false},{source:1,reverse:true},
    {source:2,half:0,reverse:true},{source:3,half:0,reverse:true},
  ])
})

test('one ulp on either side of internal tangency changes the face graph',async()=>{
  for (const [d,expected] of [[1-2**-53,[4,2,2,1]],[1,[5,4,1,1]],[1+2**-52,[6,6,2,2]]]) {
    const g=await verify([{...arc(.1,2.9),radius:2},{...arc(.1,2.9),center:[0,d,0]}])
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],expected)
  }
})

test('236 concentric arcs crossing both diameter seams form separate trees',async()=>{
  const raw=Array.from({length:236},(_,i)=>({...arc(1.1,.7),radius:i+1}))
  const g=await verify(raw)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[944,708,236,1])
  assert.equal(g.faces[0].holes.length,236)
})

test('708 separated trims of one circle preserve both ends and all detached walks',async()=>{
  const n=708
  const raw=Array.from({length:n},(_,i)=>i%2
    ? arc((i+.5)/1024,i/1024,true) : arc(i/1024,(i+.5)/1024))
  const g=reopen(await computeAlgebraicNetwork(raw))
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[2*n,n,n,1])
  assert.equal(g.faces[0].holes.length,n)
  const tips=new Set()
  for(const {from,to,uses} of g.edges){
    assert.equal(uses.length,1)
    const {source,reverse}=uses[0]
    const bounds=g.angleBounds[source]
    assert.equal(bounds.start,reverse?to:from)
    assert.equal(bounds.end,reverse?from:to)
    tips.add(from); tips.add(to)
  }
  assert.equal(tips.size,2*n)
  for(const walk of g.walks){
    assert.equal(walk.length,2)
    assert.equal(walk[0]^1,walk[1])
  }
})

test('one difficult angular tip does not raise precision on unrelated endpoints',async()=>{
  const tiny=Number.MIN_VALUE
  const raw=[arc(tiny,.33),arc(.33,.45),{...arc(.13,.91),center:[40,0,0]},arc(.42,tiny,true)]
  const g=await verify(raw)
  const [a,b,c,d]=g.angleBounds
  assert.equal(a.start,d.end)
  assert.equal(a.end,b.start)
  assert.equal(a.startBits,1536)
  assert.equal(a.endBits,96)
  assert.equal(a.bits,96)
  assert.equal(d.endBits,1536)
  assert.equal(d.startBits,96)
  assert.equal(c.bits,96)
  for (const corrupt of [
    r=>{r.bits=1536}, r=>{r.endBits=1536}, r=>{delete r.startBits},
    r=>{r.startBits=6144}, r=>{r.endBits=192;r.bits=192},
  ]) {
    const bad=structuredClone(g)
    corrupt(bad.angleBounds[0])
    assert.throws(()=>checkNetwork(raw,bad))
  }
})

test('a near-contact retry leaves separate supports at their original precision',async()=>{
  const t=2**-48
  const raw=[arc(2*t,Math.PI/4),{...arc(.1,1.2),center:[-20,7,0]},
    {...arc(Math.PI/2+2*t,3*Math.PI/4),center:[1,t,0],radius:t}]
  for(const input of [raw,raw.toReversed()]){
    const g=await verify(input)
    assert.deepEqual(g.angleBounds.map(b=>b.source),[0,1,2])
    assert.deepEqual(g.angleBounds.map(b=>b.bits),[192,96,192])
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[6,3,1])
  }
})

test('subdividing shared angular supports preserves later contacts with unlike sources',async()=>{
  const raw=[arc(.01,2.7),arc(2.9,.45,true),arc(.65,1.9),arc(1.9,2.2),
    arc(.01,1.2),arc(1.2,2.7),ring(-1,0,1,0),ring(-2,.5,2,.5),
    {...arc(-.4,3),center:[.5,0,0]}, {center:[0,0,0],radius:1,clockwise:false}]
  const a=await verify(raw),b=await verify(raw.toReversed())
  for(const key of ['points','edges','faces','walks']) assert.equal(a[key].length,b[key].length)
})

test('isolating a line contact preserves other phases on the same circle',async()=>{
  for(const [k,expected] of [[80,192],[150,384],[350,768],[750,1536]]){
    const t=2**-k
    const arcs=[arc(.9,1.2),arc(t,.55),arc(.55,t,true),arc(.55,.9)]
    const before=await verify(arcs)
    for(const input of [[...arcs,ring(0,t,2,t)],[ring(2,t,0,t),...arcs]]){
      const after=await verify(input)
      const [stable,forward,back,bridge]=after.angleBounds
      assert.equal(stable.bits,96)
      assert.equal(bridge.bits,96)
      assert.equal(stable.start,bridge.end)
      assert.equal(bridge.start,forward.end)
      assert.equal(forward.start,back.end)
      assert.equal(forward.end,back.start)
      assert.deepEqual([forward.startBits,forward.endBits],[expected,96])
      assert.deepEqual([back.endBits,back.startBits],[expected,96])
      for(const [i,keys] of [[0,['start','end']],[1,['end']],[3,['start','end']]]){
        for(const key of keys){
          const a=before.points[before.angleBounds[i][key]],b=after.points[after.angleBounds[i][key]]
          for(const c of ['x','y']){
            const x=BigInt(a[c])*BigInt(b.w)<<BigInt(-after.exponent)
            const y=BigInt(b[c])*BigInt(a.w)<<BigInt(-before.exponent)
            assert.equal(x,y)
          }
        }
      }
    }
  }
})

for(const path of ['one short arc','two arc starts']){
  test(`same-circle endpoint precision stays local for ${path}`,async ctx=>{
    const t=2**-740, u=t+2**-792
    const stable=arc(.9,1.2)
    const control=await verify([stable])
    const ref=control.angleBounds[0]
    assert.equal(ref.bits,96)
    const split=path==='two arc starts'
    const close=split ? [arc(t,.35),arc(u,.55)] : [arc(t,u)]
    for(const reverse of [false,true]) for(const swap of [false,true]){
      await ctx.test(`${reverse?'reversed':'forward'}, ${swap?'swapped':'original'} order`,async()=>{
        const arcs=[stable,...close].map(a=>reverse ? arc(a.endAngle,a.startAngle,true) : a)
        const g=await verify(swap ? arcs.toReversed() : arcs)
        const [other,a,b]=swap ? g.angleBounds.toReversed() : g.angleBounds
        const start=reverse?'end':'start', end=reverse?'start':'end'
        assert.notEqual(a[start],split ? b[start] : a[end])
        const bits=(bound,key)=>bound[key+'Bits']??bound.bits
        assert.deepEqual([bits(other,start),bits(other,end)],[96,96])
        for(const [key,tip] of [['start',start],['end',end]]){
          const p=control.points[ref[key]],q=g.points[other[tip]]
          for(const c of ['x','y']){
            const x=BigInt(p[c])*BigInt(q.w)<<BigInt(-g.exponent)
            const y=BigInt(q[c])*BigInt(p.w)<<BigInt(-control.exponent)
            assert.equal(x,y)
          }
        }
        if(split){
          for(const bound of [a,b]) assert.deepEqual([bits(bound,start),bits(bound,end)],[1536,96])
        }else{
          assert.deepEqual([bits(a,start),bits(a,end)],[1536,1536])
        }
      })
    }
  })
}

test('an adjacent-float sweep keeps its line cut and local precision across nested chains',async()=>{
  const t=2**-740, u=t+2**-792, stable=arc(.9,1.2)
  const control=await verify([stable])
  const rows=[stable,arc(t,u),arc(u,.55)]
  // Both families touch (1,0). The first three large circles and the
  // first small circle also cross above it. The remaining halves omit
  // those crossings, even though their supporting circles intersect.
  for(let i=1;i<=61;i++){
    if(i>1) rows.push({...arc(0,Math.PI,i>3),center:[1-i,0,0],radius:i})
    if(i<=3) rows.push({
      ...(i===1?arc(0,Math.PI):arc(Math.PI,0)),center:[1,i*t,0],radius:i*t,
    })
  }
  const lower=rows.length
  rows.push(ring(.875,t,1.125,t),ring(.875,u,1.125,u))
  const g=await verify(rows)
  assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[94,108,18,17])
  const [other,short,next]=g.angleBounds
  assert.equal(short.end,next.start)
  assert.deepEqual([short.bits,next.startBits,next.endBits],[1536,1536,96])
  assert.deepEqual([other.startBits??other.bits,other.endBits??other.bits],[96,96])
  for(const key of ['start','end']){
    const p=control.points[control.angleBounds[0][key]],q=g.points[other[key]]
    for(const c of ['x','y']){
      assert.equal(BigInt(p[c])*BigInt(q.w)<<BigInt(-g.exponent),
        BigInt(q[c])*BigInt(p.w)<<BigInt(-control.exponent))
    }
  }
  // sin(2π*t/TAU) is just above t but below u, and sin(2π*u/TAU)
  // exceeds u. Only the higher horizontal line crosses the tiny arc.
  const incident=g.points.map(()=>[])
  for(const {from,to,uses} of g.edges) for(const {source} of uses){
    incident[from].push(source)
    incident[to].push(source)
  }
  const cuts=incident.filter(ids=>ids.filter(id=>id===1).length===2)
  assert.equal(cuts.length,1)
  assert.deepEqual(cuts[0].sort((a,b)=>a-b),[1,1,lower+1,lower+1])
})

test('a compressed semicircular ARC still certifies endpoint order on another circle',async()=>{
  const t=2**-48
  const small={center:[1,t,0],radius:t}
  const copies=[[1-t,t,1,1+t,t],[1+t,t,-1,1-t,t],
    {...small,clockwise:false},{...small,clockwise:true}]
  const stable=arc(.9,1.2)
  // The contact near 2*t lies on the upper half. The lower ARC must still
  // supply its full supporting circle after compression.
  for(const reverse of [false,true]){
    const near=reverse ? arc(Math.PI/4,2*t,true) : arc(2*t,Math.PI/4)
    const lower={...(reverse ? arc(0,-Math.PI,true) : arc(-Math.PI,0)),...small}
    for(const copy of copies){
      for(const pair of [[copy,lower],[lower,copy]]){
        const g=await verify([near,stable,...pair])
        const [tip,other,half]=g.angleBounds
        assert.equal(tip.bits,192)
        assert.deepEqual([other.startBits??other.bits,other.endBits??other.bits],[96,96])
        assert.equal(half.bits,96)
        assert.deepEqual([g.points.length,g.edges.length,g.faces.length],
          Array.isArray(copy) ? [6,3,1] : [6,4,2])
      }
    }
  }
})

test('a coaxial pencil certifies a tip even when every other ARC misses both roots',async()=>{
  // Each center c=(p-q)/2^49 and radius R=(p+q)/2^49 satisfies
  // R²-c² = 1-2^-96. Both common contacts have y=0, outside all
  // the upper semicircles with c>0. Only the probe has c<0.
  const product=(1n<<96n)-1n
  const divisors=new Set([1n])
  for(const f of [3n,3n,5n,7n,13n,17n,97n,193n,241n,257n,673n,65537n,22253377n]){
    for(const a of [...divisors]) divisors.add(a*f)
  }
  const t=2**-48
  const probe={...arc(t,Math.PI/4),center:[0,-t,0]}
  const raw=[probe]
  for(const p of divisors){
    const q=product/p
    if(p<=q || p+q>=1n<<54n) continue
    assert.equal(p*q,product)
    // Both sums are even, so each coordinate is exact in binary64.
    raw.push({...arc(0,Math.PI),center:[0,Number(p-q)*2**-49,0],radius:Number(p+q)*2**-49})
    if(raw.length===512) break
  }
  assert.equal(raw.length,512)
  const base=await computeAlgebraicNetwork([probe])
  assert.equal(base.angleBounds[0].bits,96)
  for(const input of [raw.slice(0,511),raw,raw.toReversed()]){
    const g=await computeAlgebraicNetwork(input), n=input.length
    const b=g.angleBounds[input.indexOf(probe)]
    assert.equal(b.bits,192)
    // sin(t * truePi / Math.PI) exceeds t for this tiny t.
    assert.ok(BigInt(g.points[b.start].y)>0n)
    assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[2*n,n,n,1])
    assert.equal(g.faces[0].holes.length,n)
  }
})

test('DXF and SDK angles one grid step apart survive signed reversal',async()=>{
  const stable=arc(.9,1.2), base=await verify([stable])
  const d=132543442047433n, r=2313319465654n
  // The reduced turn ratio (2*Math.PI)/360 gives the two grid scales.
  assert.equal(r*10133099161583616n-d*176855943800711n,1n)
  for(const sign of [1,-1]){
    const t=sign*2**-1074, degrees=Number(d)*t, radians=Number(r)*t
    assert.equal(degrees*Math.PI/180,radians)
    const forward={...arc(radians,radians,sign<0),startAngleDegrees:degrees}
    const back={...arc(radians,radians,sign>0),endAngleDegrees:degrees}
    const g=await verify([stable,forward,back])
    const [other,a,b]=g.angleBounds
    assert.notEqual(a.start,a.end)
    assert.deepEqual([b.start,b.end],[a.end,a.start])
    assert.deepEqual([a.bits,b.bits],[1536,1536])
    assert.equal(g.exponent,base.exponent)
    for(const key of ['start','end']){
      assert.equal(other[key+'Bits']??other.bits,96)
      assert.deepEqual(g.points[other[key]],base.points[base.angleBounds[0][key]])
    }
  }
})

test('a single long LINE or ARC crossing two separated fans keeps every contact',async()=>{
  const n=64
  for (const vertical of [false,true]) for(const circular of [false,true]){
    const xy=(x,y)=>vertical?[0-y,x]:[x,y]
    const line=(x,y,u,v)=>[...xy(x,y),0,...xy(u,v)]
    const rays=[]
    for(let i=0;i<n;i++) for(const x of [0,40]) rays.push(line(x,0,x+10,40+i))
    // Both hubs are inside the disk and all far ends are above it.
    // Rotating the upper ARC introduces a diameter seam in the gap.
    const start=vertical?Math.PI/2:0
    const bridge=circular
      ? {...arc(start,start+Math.PI),center:[...xy(25,0),0],radius:32}
      : line(-1,.5,51,.5)
    for(const first of [true,false]){
      const raw=first?[bridge,...rays]:[...rays,bridge]
      const g=await verify(raw)
      const seam=Number(vertical&&circular)
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[4*n+4+seam,6*n+1+seam,2*n-1])
      const counts=raw.map(()=>0)
      for(const e of g.edges) for(const u of e.uses) counts[u.source]++
      assert.equal(counts.splice(first?0:2*n,1)[0],2*n+1+seam)
      assert.ok(counts.every(c=>c===2))
    }
  }
})

test('a twelfth-turn line contact and a mixed 69-degree tip survive overlap compression',async()=>{
  // The unannotated radians are just below 69/360 turn. The last
  // interval is real even though its two binary64 radians are equal.
  const b=69*Math.PI/180
  for(const degrees of [30,60]){
    const a=degrees*Math.PI/180
    const forward={...arc(a,b),startAngleDegrees:degrees,endAngleDegrees:69}
    const back={...arc(b,a,true),startAngleDegrees:69,endAngleDegrees:degrees}
    const tail={...arc(b,b),endAngleDegrees:69}
    const line=degrees===30 ? ring(0,.5,2,.5) : ring(.5,0,.5,2)
    for(const raw of [[forward,back,tail,line],[line,tail,back,forward]]){
      const g=await verify(raw)
      assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[5,4,1,1])
      const bound=s=>g.angleBounds.find(t=>t.source===raw.indexOf(s))
      const p=bound(forward),q=bound(back),t=bound(tail)
      assert.ok(p.startExact && q.endExact)
      assert.deepEqual([q.end,q.start,t.end],[p.start,p.end,p.end])
      assert.notEqual(t.start,t.end)
      const point=Object.fromEntries(Object.entries(g.points[p.start]).map(([k,v])=>[k,BigInt(v)]))
      const exact=degrees===30 ? {x:0n,y:1n,u:1n,v:0n,r:3n,w:2n}
        : {x:1n,y:0n,u:0n,v:1n,r:3n,w:2n}
      const scale=1n<<BigInt(-g.exponent)
      assert.equal(algebraicMath.compare({...point,w:point.w*scale},exact),0)
      const atTip=g.edges.filter(e=>e.from===p.start || e.to===p.start)
      assert.equal(atTip.length,3)
      assert.equal(atTip.filter(e=>e.uses.some(u=>u.source===raw.indexOf(line))).length,2)
      const last=g.edges.find(e=>e.uses.some(u=>u.source===raw.indexOf(tail)))
      assert.equal(last.uses.length,3)
      for(const {source,reverse,half} of last.uses){
        const flipped=raw[source]===back
        assert.equal(half,flipped?0:1)
        assert.equal(reverse,(last.from===t.end)!==flipped)
      }
    }
  }
})

test('429 degrees and its next binary64 value bracket the same stored radian phase',async()=>{
  const lo=429,hi=429.00000000000006,t=lo*Math.PI/180
  assert.equal(hi*Math.PI/180,t)
  for(const cw of [false,true]){
    const [a,b]=cw?['end','start']:['start','end']
    const left={...arc(t,t,cw),[a+'AngleDegrees']:lo}
    const right={...arc(t,t,cw),[b+'AngleDegrees']:hi}
    const back={...arc(t,t,!cw),[b+'AngleDegrees']:lo,[a+'AngleDegrees']:hi}
    for(const raw of [[left,right,back],[back,right,left]]){
      const g=await verify(raw)
      assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length],[3,2,1,1])
      const bound=s=>g.angleBounds[raw.indexOf(s)]
      const p=bound(left)[a],q=bound(left)[b],r=bound(right)[b]
      assert.deepEqual([bound(right)[a],bound(back)[b],bound(back)[a]],[q,p,r])
      // On the upper semicircle x decreases strictly from lo through t to hi.
      const x=i=>BigInt(g.points[i].x),w=i=>BigInt(g.points[i].w)
      for(const [u,v,part] of [[p,q,left],[q,r,right]]){
        assert.ok(x(u)*w(v)>x(v)*w(u))
        const e=g.edges.find(e=>e.from===u&&e.to===v||e.from===v&&e.to===u)
        assert.deepEqual(e.uses.map(use=>use.source),raw.flatMap((s,i)=>s===part||s===back?[i]:[]))
        assert.notEqual(e.uses[0].reverse,e.uses[1].reverse)
      }
    }
  }
})
