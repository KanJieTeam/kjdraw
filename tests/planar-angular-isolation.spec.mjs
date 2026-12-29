import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {
  computeAlgebraicNetwork,computeAuditedAlgebraicNetwork,computeAlgebraicNetworkRegion,
} from '../packages/kjdraw-sdk/src/index.js'
import {adaptiveHalfAngleInterval,halfAngleInterval,contactHalfAngleInterval} from '../packages/kjdraw-sdk/src/geometry/angular-interval.js'

test('contact grid encloses the exact square-root half angle with bounded output',()=>{
  const f=contactHalfAngleInterval
  for(const args of [[1n,2n,49152],[1n,2n,393217],[1n,2n,NaN],[-1n,2n,98304],[1n,0n,98304],[3n,2n,98304]])
    assert.throws(()=>f(...args),RangeError)
  const bits=49153,d=1n<<BigInt(bits)
  assert.deepEqual(f(0n,2n,bits),{lo:0n,hi:0n})
  assert.deepEqual(f(2n,2n,bits),{lo:d,hi:d})
  const {lo,hi}=f(1n,2n,bits)
  assert(lo>0n && hi<d && hi-lo<=4n)
  assert((lo+d)**2n<2n*d*d && (hi+d)**2n>2n*d*d)
})

const arc=(startAngle,endAngle,clockwise=false)=>({center:[0,0,0],radius:1,startAngle,endAngle,clockwise})
const capped=e=>e.details?.code==='precision_exhausted'&&e.details.status==='refused'
const t=2**-740
const raw=[arc(.5,1),arc(t,t+2**-792)]
const large={maxAngularBits:24576}

test('network isolation budget is local, captured before await and never a minimum',async()=>{
  const ordinary=await computeAlgebraicNetwork(raw)
  assert.deepEqual(ordinary.angleBounds.map(b=>b.bits),[96,1536])
  const mutable={maxAngularBits:1536}
  const good=computeAuditedAlgebraicNetwork(raw,mutable)
  mutable.maxAngularBits=96
  const [audit,,expanded]=await Promise.all([good,
    assert.rejects(computeAlgebraicNetwork(raw,{maxAngularBits:768}),capped),
    computeAlgebraicNetwork(raw,large)])
  assert.deepEqual(audit.network,ordinary)
  assert.deepEqual(expanded,ordinary)
  await assert.rejects(computeAuditedAlgebraicNetwork([arc(0,t)],mutable),capped)
  assert.deepEqual(await computeAlgebraicNetwork(raw),ordinary)
})

test('only network options are stripped before loading the native backend',async()=>{
  for(const maxAngularBits of [0,95,97,192.5,6145,24577,49152,Infinity,NaN,'96',null])
    await assert.rejects(computeAlgebraicNetwork(raw,{maxAngularBits}),
      e=>e.details?.code==='invalid_input'&&e.details.reason==='invalid maxAngularBits')
  for(const bad of [null,false,[]]) await assert.rejects(computeAlgebraicNetwork(raw,bad))
  await assert.rejects(computeAlgebraicNetwork(raw,{...large,unknown:true}),/backend options/)
  const wasmBytes=readFileSync(new URL('../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url))
  const small=[arc(0,Math.PI/4)]
  const base=await computeAlgebraicNetwork(small)
  for(const maxAngularBits of [96,192,384,768,1536,3072,6144,12288,24576])
    assert.deepEqual(await computeAlgebraicNetwork(small,{wasmBytes,maxAngularBits}),base)
})

test('support incidence and filled networks obey the same endpoint ceiling',async()=>{
  const a=2**-64
  const line={start:[0,a,0],end:[2,a,0],bulge:0}
  const curves=[arc(0,a),line]
  assert.equal((await computeAlgebraicNetwork([curves[0]])).angleBounds[0].bits,96)
  for(const run of [computeAlgebraicNetwork,computeAuditedAlgebraicNetwork])
    await assert.rejects(run(curves,{maxAngularBits:96}),capped)
  const g=await computeAlgebraicNetwork(curves,{maxAngularBits:192})
  assert.equal(g.angleBounds[0].bits,192)
  assert.equal(g.points.length,5)
  const input={operation:'union',operands:[
    {fillRule:'nonzero',curves:[arc(0,t),arc(t,0)]},
    {fillRule:'nonzero',curves:[{center:[3,0,0],radius:1,clockwise:false}]},
  ]}
  await assert.rejects(computeAlgebraicNetworkRegion(input,{maxAngularBits:96}),capped)
  assert.deepEqual(await computeAlgebraicNetworkRegion(input,large),await computeAlgebraicNetworkRegion(input))
})

test('extended half-angle intervals bracket an algebraic root without relaxing legacy limits',()=>{
  assert.throws(()=>halfAngleInterval(1n,2n,6145),RangeError)
  for(const bits of [12288,24576]){
    const s=1n<<BigInt(bits)
    const {lo,hi}=adaptiveHalfAngleInterval(1n,2n,bits)
    assert.ok((s+lo)**2n<2n*s*s&&(s+hi)**2n>2n*s*s&&hi-lo<=2n)
  }
  assert.throws(()=>adaptiveHalfAngleInterval(1n,2n,24577),RangeError)
})

const compactOptions={angularWitness:'compact'}

test('compact angular witnesses isolate true contacts sooner while keeping dyadic defaults',async()=>{
  for(const x of [null,false,'compact ','DYA','']){
    await assert.rejects(computeAlgebraicNetwork(raw,{angularWitness:x}),
      e=>e.details?.code==='invalid_input'&&e.details.reason==='invalid angularWitness')
  }
  const a=2**-64
  const data=[arc(0,a),{start:[0,a,0],end:[2,a,0],bulge:0}]
  const dyadic=await computeAlgebraicNetwork(data)
  assert.deepEqual(await computeAlgebraicNetwork(data,{angularWitness:'dyadic'}),dyadic)
  assert.equal(dyadic.angleBounds[0].bits,192)
  const {network:g}=await computeAuditedAlgebraicNetwork(data,{...compactOptions,maxAngularBits:96})
  assert.deepEqual(g,await computeAlgebraicNetwork(data,compactOptions))
  const {bits,end}=g.angleBounds[0],p=g.points[end]
  assert.equal(bits,96)
  assert.ok(BigInt(p.w)<=(2n<<192n))
  assert.equal(BigInt(p.x)**2n+BigInt(p.y)**2n,(BigInt(p.w)<<64n)**2n)
  assert.ok(BigInt(p.y)>BigInt(p.w))
  assert.deepEqual(g.edges,dyadic.edges)
  assert.deepEqual(g.walks,dyadic.walks)
  assert.deepEqual(g.faces,dyadic.faces)
  assert.deepEqual(await computeAlgebraicNetwork([arc(0,Math.PI/4)],compactOptions),
    await computeAlgebraicNetwork([arc(0,Math.PI/4)]))
})

test('ultraclose oblique contact on either side can retain a 96-bit compact witness',async()=>{
  const r=2**28,t=2**-90
  for(const [A,B,hit] of [[3253009844555151,2316192401292623,false],[1472325034410046,1048317779499309,true]]){
    const input=[{...arc(0,t),center:[-r,0,0],radius:r},
      {start:[-A/2**52,r*t,0],end:[B/2**25,(r+1)*t,0],bulge:0}]
    const cap={...compactOptions,maxAngularBits:96}
    const {network:small}=await computeAuditedAlgebraicNetwork(input,cap)
    assert.deepEqual(small,await computeAlgebraicNetwork(input,cap))
    assert.equal(small.angleBounds[0].bits,96)
    assert.ok(BigInt(small.points[small.angleBounds[0].end].w)<=(2n<<192n))
    // The dyadic point is below each line. Only the no-hit tip has
    // that same sign. A single fresh pass can prove this at 96 bits.
    for(const maxAngularBits of [96,192]) {
      const dyadic={maxAngularBits}
      if(hit) {
        for(const run of [computeAlgebraicNetwork,computeAuditedAlgebraicNetwork])
          await assert.rejects(run(input,dyadic),capped)
      } else {
        const {network:kept}=await computeAuditedAlgebraicNetwork(input,dyadic)
        assert.deepEqual(kept,await computeAlgebraicNetwork(input,dyadic))
        assert.equal(kept.angleBounds[0].bits,maxAngularBits)
        if(maxAngularBits===96) {
          const p=kept.points[kept.angleBounds[0].end]
          const radius=BigInt(r)<<BigInt(-kept.exponent)
          assert.equal(BigInt(p.y)<<96n,32n*(2n*radius*BigInt(p.w)+BigInt(p.x)))
        }
        for(const key of ['edges','walks','faces']) assert.deepEqual(kept[key],small[key])
      }
    }
    const {network:g}=await computeAuditedAlgebraicNetwork(input,{...compactOptions,maxAngularBits:192})
    assert.equal(g.angleBounds[0].bits,192)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],hit?[5,4,1]:[4,2,1])
    const legacy=await computeAlgebraicNetwork(input)
    assert.equal(legacy.angleBounds[0].bits,384)
    assert.deepEqual(small.edges,legacy.edges)
    assert.deepEqual(small.walks,legacy.walks)
    assert.deepEqual(small.faces,legacy.faces)
    assert.deepEqual(g.edges,legacy.edges)
    assert.deepEqual(g.walks,legacy.walks)
    assert.deepEqual(g.faces,legacy.faces)
  }
})

const compactAxis={angularWitness:'compact',maxAngularBits:96}

test('two oblique roots leave no rational witness at the 96-bit cap',async()=>{
  const r=2**28,t=2**-90
  const part={...arc(0,t),center:[-r,0,0],radius:r}
  const [a,b]=[[3253009844555151,2316192401292623],[1472325034410046,1048317779499309]]
    .map(([A,B])=>({start:[-A/2**52,r*t,0],end:[B/2**25,(r+1)*t,0],bulge:0}))
  for(const input of [[part,a,b],[b,a,part]]) {
    for(const run of [computeAlgebraicNetwork,computeAuditedAlgebraicNetwork])
      await assert.rejects(run(input,compactAxis),capped)
    const {network}=await computeAuditedAlgebraicNetwork(input)
    assert.deepEqual(network,await computeAlgebraicNetwork(input))
  }
})

test('strict compact axis bounds keep infinitesimal tips on both sides of a tangent',async()=>{
  const tangent={start:[1,-1,0],end:[1,1,0],bulge:0}
  for(const width of [116,185,287,351,700,1074]){
    const t=2**-width, data=[arc(-t,t),arc(t,-t,true),tangent]
    await assert.rejects(computeAlgebraicNetwork(data,{maxAngularBits:96}),capped)
    const {network:g}=await computeAuditedAlgebraicNetwork(data,compactAxis)
    assert.deepEqual(g,await computeAlgebraicNetwork(data,compactAxis))
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[5,4,1])
    const [a,b]=g.angleBounds
    assert.equal(a.start,b.end)
    assert.equal(a.end,b.start)
    assert.equal(a.bits,96)
    const d=1n<<96n
    for(const [id,num,sign] of [[a.start,d-1n,-1n],[a.end,1n,1n]]){
      const {x,y,w}=g.points[id]
      assert.equal(BigInt(w),d*d+num*num)
      assert.ok(BigInt(y)*sign>0n)
      assert.ok(BigInt(x)<BigInt(w))
      assert.equal(BigInt(x)**2n+BigInt(y)**2n,BigInt(w)**2n)
    }
    const base=await computeAlgebraicNetwork(data)
    assert.deepEqual(g.walks,base.walks)
    assert.deepEqual(g.faces,base.faces)
    assert.deepEqual(g.edges.map(e=>e.uses),base.edges.map(e=>e.uses))
  }
})

test('compact cap changes the endpoint side only after separating the fixed root',async()=>{
  const R=2**28
  for(const [j,A,B,hit] of [[84,3253009844555150,2316192401292623,true],[93,203313115284699,144762025080789,false]]){
    const t=2**-j,center=[-R,0,0]
    const line={start:[-A/2**52,R*t,0],end:[B/2**25,(R+1)*t,0],bulge:0}
    const part={...arc(0,t),center,radius:R}
    const rev={...arc(t,0,true),center,radius:R}
    const y=R*t*(hit?1+2**-40:1)
    const barrier={start:[-1,y,0],end:[1,y,0],bulge:0}
    for(const input of [[part,line],[line,rev],[rev,part,line]]){
      const {network:g}=await computeAuditedAlgebraicNetwork(input,compactAxis)
      assert.deepEqual(g,await computeAlgebraicNetwork(input,compactAxis))
      assert.equal(g.points.length,hit?5:4)
      assert.equal(g.edges.length,hit?4:2)
      assert.ok(g.angleBounds.every(b=>b.bits===96))
      if(input.length===3)assert.equal(g.angleBounds[0].start,g.angleBounds[1].end)
      const high=await computeAlgebraicNetwork(input)
      assert.deepEqual(g.edges,high.edges)
      assert.deepEqual(g.walks,high.walks)
      assert.deepEqual(g.faces,high.faces)
      // A coarse cell endpoint crosses the second line. A bounded
      // interior fraction exists, and both orders must find one.
      for(const rows of [[...input,barrier],[barrier,...input]]){
        const {network:small}=await computeAuditedAlgebraicNetwork(rows,compactAxis)
        assert.deepEqual(small,await computeAlgebraicNetwork(rows,compactAxis))
        assert.ok(small.angleBounds.every(b=>b.bits===96))
        const reference=await computeAlgebraicNetwork(rows)
        for(const field of ['edges','walks','faces'])assert.deepEqual(small[field],reference[field])
      }
    }
  }
})

test('joint compact placement keeps unequal degree and radian tips even when the doubles coincide',async()=>{
  const r=4672280761719414*2**-146, degrees=8365686510834121*2**-141
  assert.equal(degrees*Math.PI/180,r)
  for(const sign of [1,-1]) {
    const d=sign*degrees
    const tiny={...arc(sign*r,sign*r,sign<0),startAngleDegrees:d}
    const back={...arc(sign*r,sign*r,sign>0),endAngleDegrees:d}
    const long=arc(0,sign*r,sign<0)
    for(const input of [[tiny],[tiny,back,long],[long,back,tiny]]) {
      const {network:g}=await computeAuditedAlgebraicNetwork(input,compactAxis)
      assert.deepEqual(g,await computeAlgebraicNetwork(input,compactAxis))
      const ref=await computeAlgebraicNetwork(input)
      assert.equal(g.points.length,input.length===1?2:3)
      assert.ok(g.angleBounds.every(b=>b.bits===96 && b.start!==b.end))
      for(const field of ['edges','walks','faces'])assert.deepEqual(g[field],ref[field])
    }
  }
})

test('joint placement rechecks a fixed intersection after a redirected tip crosses its neighbor',async()=>{
  const t=2**-84,R=2**28
  const a={...arc(t,t+t*2**-52),center:[-R,0,0],radius:R}
  const l={start:[-3253009844555150/2**52,R*t,0],end:[2316192401292623/2**25,(R+1)*t,0],bulge:0}
  for(const input of [[a,l],[l,a]]) {
    const {network:g}=await computeAuditedAlgebraicNetwork(input,compactAxis)
    assert.deepEqual(g,await computeAlgebraicNetwork(input,compactAxis))
    assert.deepEqual([g.points.length,g.edges.length],[4,2])
    const ref=await computeAlgebraicNetwork(input)
    for(const field of ['edges','walks','faces'])assert.deepEqual(g[field],ref[field])
  }
})

test('compact interior tips respect both ranked axis frontiers and preserve true refusals',async()=>{
  const R=2**28
  for(const bits of [96,192,384,768]) for(const sign of [1,-1]) {
    const options={angularWitness:'compact',maxAngularBits:bits}
    for(const feasible of [true,false]) {
      const j=bits-Number(sign>0)+Number(!feasible), t=sign*2**-j
      const a={...arc(t*2**-20,t,sign<0),center:[-R,0,0],radius:R}
      const l={start:[-203313115284699/2**52,R*t,0],end:[144762025080789/2**25,(R+1)*t,0],bulge:0}
      for(const input of [[a,l],[l,{...a,startAngle:t,endAngle:a.startAngle,clockwise:sign>0}]]) {
        const reference=await computeAlgebraicNetwork(input,{...options,maxAngularBits:bits*2})
        assert.deepEqual([reference.points.length,reference.edges.length],[4,2])
        if(!feasible) {
          for(const run of [computeAlgebraicNetwork,computeAuditedAlgebraicNetwork])
            await assert.rejects(run(input,options),capped)
          continue
        }
        const {network:g}=await computeAuditedAlgebraicNetwork(input,options)
        assert.deepEqual(g,await computeAlgebraicNetwork(input,options))
        assert.equal(g.angleBounds[0].bits,bits)
        for(const key of ['edges','walks','faces'])assert.deepEqual(g[key],reference[key])
      }
    }
  }
})

test('compact axis ranks preserve distinct cuts, repeated phases and storage order',async()=>{
  for(const sign of [1,-1]) for(const t of [sign*2**-116,sign*Number.MIN_VALUE]){
    const tiny=arc(0,t,sign<0),other=arc(t,2*t,sign<0)
    for(const input of [[tiny,other],[other,tiny],[other,tiny,tiny]]) {
      const {network:g}=await computeAuditedAlgebraicNetwork(input,compactAxis)
      assert.deepEqual(g,await computeAlgebraicNetwork(input,compactAxis))
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[3,2,1])
      const a=g.angleBounds[input.indexOf(tiny)],b=g.angleBounds[input.indexOf(other)]
      assert.equal(a.end,b.start)
      assert.notEqual(a.end,b.end)
      if(input.length===3) assert.equal(g.angleBounds[2].end,a.end)
      const d=1n<<96n
      for(const [id,q] of [[a.end,d],[b.end,d-1n]]){
        const n=sign>0?1n:q-1n
        assert.equal(BigInt(g.points[id].w),q*q+n*n)
      }
    }
  }
})

test('a foreign root cannot be skipped by a joint search over overlapping hulls',async()=>{
  for(const sign of [1,-1]) {
    const t=sign*2**-116
    const arcs=Array.from({length:8},(_,i)=>arc(i*t,(i+1)*t,sign<0))
    const cut={start:[0,16*t,0],end:[2,16*t,0],bulge:0}
    for(const input of [[...arcs,cut],[cut,...arcs.reverse()]]) {
      for(const run of [computeAlgebraicNetwork,computeAuditedAlgebraicNetwork])
        await assert.rejects(run(input,compactAxis),capped)
      const {network:g}=await computeAuditedAlgebraicNetwork(input,{...compactAxis,maxAngularBits:192})
      assert.deepEqual([g.points.length,g.edges.length],[11,9])
    }
  }
})

test('an axis witness cannot hide an intervening cut',async()=>{
  for(const sign of [1,-1]){
    const t=sign*2**-116, tiny=arc(0,t,sign<0)
    const cut={start:[0,2*t,0],end:[2,2*t,0],bulge:0}
    for(const input of [[tiny,cut],[cut,tiny]]) {
      for(const run of [computeAlgebraicNetwork,computeAuditedAlgebraicNetwork])
        await assert.rejects(run(input,compactAxis),capped)
      const normal=await computeAlgebraicNetwork(input,{...compactAxis,maxAngularBits:192})
      assert.equal(normal.angleBounds[0].bits,192)
      assert.equal(normal.edges.length,2)
      assert.equal(normal.points.length,4)
    }
  }
})

test('subnormal endpoint stays beyond a true near-axis cut for either turn direction',async()=>{
  for(const sign of [1,-1]) for (const j of [116,287,1074]){
    const t=sign*2**-j
    const data=[arc(0,t,sign<0),{start:[0,t,0],end:[2,t,0],bulge:0}]
    const {network:g}=await computeAuditedAlgebraicNetwork(data,compactAxis)
    assert.deepEqual(g,await computeAlgebraicNetwork(data,compactAxis))
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[5,4,1])
    const {start,end,bits}=g.angleBounds[0]
    assert.equal(bits,96)
    const path=g.edges.filter(e=>e.uses.some(u=>u.source===0))
    assert.equal(path.length,2)
    assert.equal(path[0].from,start)
    assert.equal(path[1].to,end)
    assert.equal(path[0].to,path[1].from)
    assert.ok(g.edges.some(e=>e.uses[0].source===1&&e.to===path[0].to))
    const p=g.points[path[0].to]
    assert.equal(BigInt(p.y),BigInt(sign)*BigInt(p.w))
    assert.equal(BigInt(p.v),0n)
    assert.equal(g.exponent,-j)
  }
})

// The SDK embeds a binary64 turn exactly. The true sine exceeds a by
// less than one upward ULP. The old grid midpoint has sine just below a.
test('a tighter dyadic motion keeps the original point on both safe sides',async()=>{
  for(const bits of [96,192,384,768]) {
    const D=1n<<BigInt(bits), a=4*2**-bits, opts={maxAngularBits:bits}
    const input=y=>[arc(0,a),{start:[0,y,0],end:[2,y,0],bulge:0}]
    for(const run of [computeAlgebraicNetwork,computeAuditedAlgebraicNetwork])
      await assert.rejects(run(input(a),opts),capped)
    for(const [y,hit] of [[a-a*2**-53,true],[a+a*2**-52,false]]) {
      const curves=input(y)
      const {network:g}=await computeAuditedAlgebraicNetwork(curves,opts)
      assert.deepEqual(await computeAlgebraicNetwork(curves,opts),g)
      assert.equal(g.angleBounds[0].bits,bits)
      const p=g.points[g.angleBounds[0].end]
      const r=1n<<BigInt(-g.exponent)
      // Inverse chart y/(r+x) must still equal 2/D.
      assert.equal(BigInt(p.y)*D,2n*(r*BigInt(p.w)+BigInt(p.x)))
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length],hit?[5,4,1]:[4,2,1])
      const reference=await computeAlgebraicNetwork(curves)
      for(const key of ['edges','walks','faces']) assert.deepEqual(g[key],reference[key])
    }
  }
})

test('adjacent motion cells can separate without merging their dyadic tips',async()=>{
  for(const bits of [96,192,384,768]) {
    const u=2**-bits,opts={maxAngularBits:bits}
    for (const c of [arc(4.5*u,6.5*u),arc(-4.5*u,-5.5*u,true)]) {
      const {network:g}=await computeAuditedAlgebraicNetwork([c],opts)
      assert.deepEqual(g,await computeAlgebraicNetwork([c],opts))
      assert.equal(g.angleBounds[0].bits,bits)
      assert.notEqual(g.angleBounds[0].start,g.angleBounds[0].end)
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[2,1,1])
    }
    for(const run of [computeAlgebraicNetwork,computeAuditedAlgebraicNetwork])
      await assert.rejects(run([arc(4.5*u,5*u)],opts),capped)
  }
})

test('only ambiguous dyadic orders at the first ceiling retry once for the whole network',async t=>{
  const {AngularCuts,RetryDyadicOrder}=await import('../packages/kjdraw-sdk/src/geometry/angular-cuts.js')
  const original=AngularCuts.prototype.order
  let retries=0
  t.mock.method(AngularCuts.prototype,'order',function(...args) {
    try { return original.apply(this,args) }
    catch(e) {
      if(e instanceof RetryDyadicOrder) retries++
      throw e
    }
  })
  const a=4*2**-96,opts={maxAngularBits:96}
  function fixture(count,y) {
    return Array.from({length:count},(_,i)=>[
      {...arc(0,a),center:[4*i,0,0]},
      {start:[4*i,y,0],end:[4*i+2,y,0],bulge:0},
    ]).flat()
  }
  const near=fixture(12,a+a*2**-52),far=fixture(12,2*a)
  for(const run of [computeAlgebraicNetwork,computeAuditedAlgebraicNetwork]) {
    retries=0
    await run(far,opts)
    await run(near)
    await run(near,{...opts,angularWitness:'compact'})
    assert.equal(retries,0)
    for(const angularContacts of ['support','occupied']) {
      retries=0
      const result=await run(near,{...opts,angularContacts})
      assert.equal(retries,1)
      const g=result.network??result
      assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[48,24,1])
      retries=0
      await assert.rejects(run(fixture(12,a),{...opts,angularContacts}),capped)
      assert.equal(retries,1)
    }
  }
})
