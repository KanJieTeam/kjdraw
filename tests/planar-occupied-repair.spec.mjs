import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork as plain,computeAuditedAlgebraicNetwork as audit} from '../packages/kjdraw-sdk/src/index.js'

// The mixed degree/radian tips are distinct despite their identical
// rounded radian values. Both lie in the gap (1/q,1/(q-1)) along with
// the support contact. See algebraic-contact-walls.py for the Arb check.
const R=2**28,r=5334481812020185*2**-147,q=66887831986320740963243483615n
const A={center:[-R,-2*R*r,0],radius:R,startAngle:r,endAngle:r,
  endAngleDegrees:4775676464344631*2**-141,clockwise:false}
const B={center:[-R,6.2576854555107035e-37,0],radius:R,startAngle:-r,endAngle:-Math.PI/2,clockwise:true}
const wall=n=>({start:[-n/2**90,-R*r,0],end:[1e15/2**35,0,0],bulge:0})
const one=wall(1404464416989400),two=wall(1404464416989900),lower=wall(1404464416988540)
const support={angularWitness:'compact',angularContacts:'support',maxAngularBits:96}
const occupied={...support,angularContacts:'occupied'}

test('occupied retry distinguishes an unvisited alternative from precision refusal',async()=>{
  for(const run of [plain,audit]){
    for(const limit of [null,0,-1,1.5,NaN,Infinity,2**53,true,'1','infinite',{}]){
      await assert.rejects(run([A,B,one],{...occupied,maxContactBranches:limit}),
        e=>e.details?.code==='invalid_input'&&e.details.reason==='invalid maxContactBranches')
    }
    for(const maxContactBranches of [1,2,Number.MAX_SAFE_INTEGER,'all']){
      const opts={...occupied,maxContactBranches}
      await assert.rejects(run([A,B,one,lower],opts),e=>{
        const d=e.details
        assert.equal(d.code,'precision_exhausted')
        assert.equal(d.contactSearch,maxContactBranches===1?'truncated':undefined)
        assert.equal(d.branchesTried,maxContactBranches===1?1:undefined)
        assert.equal(d.pendingDepth,maxContactBranches===1?1:undefined)
        return true
      })
      assert.deepEqual(await run([A,B,one],opts),await run([A,B,one],occupied))
    }
  }
})

function component(i,near=false){
  const deg=4775676464344631*2**-141
  const s=2**(-i)
  const arcs=[
    {center:[0,-2*R*r,0],radius:R,startAngle:r,endAngle:r,endAngleDegrees:deg,clockwise:false},
    {center:[0,6.257685455511072e-37,0],radius:R,startAngle:-r,endAngle:-r,endAngleDegrees:-deg,clockwise:true},
    {center:[0,near?6.257685455511518e-37:6.257685455513745e-37,0],radius:R,startAngle:-Math.PI/2,endAngle:0,clockwise:false},
    {center:[-1.3328245969406797e-78,-2*R*r,0],radius:R,startAngle:r,endAngle:0.5,clockwise:false}
  ]
  return arcs.map(c=>({...c,radius:c.radius*s,center:c.center.map(v=>v*s)}))
}

test('releasing two owners at different rounds preserves the earlier alternative',async()=>{
  const input=Array.from({length:32},(_,i)=>component(i)).flat()
  for(const rows of [input,[...input].reverse()]){
    const {network:g}=await audit(rows,{...occupied,maxContactBranches:1})
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[288,192,1])
    assert.deepEqual(await plain(rows,{...occupied,maxContactBranches:'all'}),g)
  }
})

test('a fixed contact must precede the fallback choice in every input order',async()=>{
  const opts={...occupied,maxContactBranches:1}
  function* permutations(items){
    if(!items.length)yield []
    for(const i of items)for(const suffix of permutations(items.filter(j=>j!==i)))yield [i,...suffix]
  }
  for(const order of permutations([0,1,2,3])){
    const arcs=component(0,true),rows=order.map(i=>arcs[i])
    const {network:g}=await audit(rows,opts)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[8,4,1])
    assert.deepEqual(new Set(g.edges.flatMap(e=>[e.from,e.to])).size,8)
    assert.deepEqual(g.edges.map(e=>e.uses[0].source).sort(),[0,1,2,3])
    assert.deepEqual(await plain(rows,opts),g)
  }
})

test('mixed independent circles recheck all roots at 96 bits',async()=>{
  const rows=Array.from({length:32},(_,i)=>component(i,i%2===1)).flat()
  const opts={...occupied,maxContactBranches:1}
  const [g,{network:h}]=await Promise.all([plain(rows,opts),audit(rows,opts)])
  assert.deepEqual(g,h)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[272,160,1])
  const uses=Array(rows.length).fill(0)
  for(const edge of g.edges){
    assert.equal(edge.uses.length,1)
    uses[edge.uses[0].source]++
  }
  assert.deepEqual(uses,rows.map((_,i)=>i%8===2||i%8===3?2:1))
})

async function refuse(input,options){
  for(const run of [plain,audit])await assert.rejects(run(input,options),
    e=>e.details?.status==='refused'&&e.details.code==='precision_exhausted')
}

async function verify(input,options){
  const g=await plain(input,options)
  assert.deepEqual((await audit(input,options)).network,g)
  assert.equal(g.angularContacts,options.angularContacts==='occupied'?'occupied':undefined)
  const cut=input.includes(lower)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],cut?[8,6,1]:[6,3,1])
  const ids=input.map(()=>new Set())
  for(const edge of g.edges)for(const {source} of edge.uses)ids[source].add(edge.from).add(edge.to)
  // The walls share their far endpoint. Only the lower wall cuts B.
  for(let i=0;i<input.length;i++)for(let j=i+1;j<input.length;j++){
    const pair=[input[i],input[j]]
    const expected=pair.includes(lower)&&!pair.includes(A)
    assert.equal([...ids[i]].filter(id=>ids[j].has(id)).length,Number(expected))
  }
  return g
}

function aboveContact(g,source){
  const tip=g.angleBounds.find(t=>t.source===source)
  assert.equal(tip.startBits??tip.bits,96)
  const p=g.points[tip.start]
  assert.equal(BigInt(p.u),0n)
  // x = -2 R t²/(1+t²) on both physical quarters. Test both sides
  // of the empty rational gap directly from homogeneous coordinates.
  const d=-BigInt(p.x),w=2n*BigInt(R)*BigInt(p.w)<<BigInt(-g.exponent)
  if(d*(q*q+1n)<=w)return false
  assert.ok(d*((q-1n)**2n+1n)>=w)
  return true
}

for(const [label,rows,moveA] of [
  ['the second arc can clear the root',[A,B,one],false],
  ['the lower wall forces the first arc to clear the root',[A,B,two,lower],true],
]){
  test('occupied contact repair when '+label,async()=>{
    for(const input of [rows,[...rows].reverse()]){
      const g=await verify(input,occupied)
      assert.equal(aboveContact(g,input.indexOf(A)),moveA)
      assert.equal(aboveContact(g,input.indexOf(B)),!moveA)
      await refuse(input,support)
      for(const policy of [support,occupied])await verify(input,{...policy,maxAngularBits:192})
    }
  })
}

test('occupied repair refuses when neither arc can clear the root at the limit',async()=>{
  for(const input of [[A,B,one,lower],[lower,one,B,A]]){
    for(const policy of [support,occupied]){
      await refuse(input,policy)
      await verify(input,{...policy,maxAngularBits:192})
    }
  }
})
