import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork as plain,computeAuditedAlgebraicNetwork as audited} from '../packages/kjdraw-sdk/src/index.js'
import {chainWindow} from '../scripts/benchmarks/planar/algebraic-chain-clauses.mjs'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const options={angularWitness:'compact',angularContacts:'occupied',maxAngularBits:96,maxContactBranches:1}
const ranked={...options,contactRecovery:'ranked'}

function reverse(a){
  if ('bulge' in a) return {start:a.end,end:a.start,bulge:-a.bulge}
  if (!('startAngle' in a)) return {...a,clockwise:!a.clockwise}
  const {endAngleDegrees,...v}=a
  if (endAngleDegrees!==undefined) v.startAngleDegrees=endAngleDegrees
  return {...v,startAngle:a.endAngle,endAngle:a.startAngle,clockwise:!a.clockwise}
}

function fixture(kind,count){
  const base=chainWindow(2,[1.4],[],null).items.map(i=>i.raw)
  // The base already contains an exact quarter arc. A fixed lower
  // semicircle or full circle covers it and adds one or two more edges.
  const {center,radius:r}=base[4]
  if (kind==='bulge') base.push({start:[r,center[1],0],end:[-r,center[1],0],bulge:-1})
  if (kind==='circle') base.push({center,radius:r,clockwise:true})
  const ids=Array.from({length:count},(_,i)=>{
    if (i<base.length) return [i,false]
    if (kind==='one') return [0,false]
    // Alternate directions on each support, including the fixed sources.
    const j=kind==='many'?i%5:i%2?5:Math.floor(i/2)%5
    return [j,Math.floor(i/(kind==='many'?5:10))%2===1]
  })
  const rows=ids.map(([j,flip])=>structuredClone(flip?reverse(base[j]):base[j]))
  return {base,ids,rows}
}

// The independent pairwise oracles have small input limits. Check the
// quotient and then expand every use and angle certificate separately.
// Each copy must follow exactly its original path, in the chosen direction.
function expand(g,ids,rows){
  const bySource=g.sources.map(()=>[])
  for(const [k,e] of g.edges.entries()) for(const u of e.uses) bySource[u.source].push([k,u])
  const edges=g.edges.map(e=>({...e,uses:[]}))
  const angleBounds=[]
  for(const [source,[j,flip]] of ids.entries()){
    for(const [k,u] of bySource[j]){
      const use={...u,source,reverse:flip?!u.reverse:u.reverse}
      if(flip && 'half' in u) use.half=1-u.half
      edges[k].uses.push(use)
    }
    const a=g.angleBounds.find(t=>t.source===j)
    if(a) angleBounds.push(flip?
      {...a,source,start:a.end,end:a.start,startExact:a.endExact,endExact:a.startExact}:
      {...a,source})
  }
  return {...g,sources:rows,edges,angleBounds}
}

for(const [kind,count] of [['one',513],['one',1029],['many',1025],['bulge',1025],['circle',1025]]){
  test('ranked recovery counts geometry once and retains '+count+' sources ('+kind+')',async()=>{
    const {base,ids,rows}=fixture(kind,count)
    const saved=structuredClone(rows)
    const raw=base.map(a=>'bulge' in a?[a.start[0],a.start[1],a.bulge,a.end[0],a.end[1]]:a)
    const ref=JSON.parse(JSON.stringify(await plain(base,ranked)))
    assert.equal(checkNetwork(raw,ref,ranked).components,5)
    assert.equal(auditNetwork(raw,ref,ranked).uses,kind==='circle'?8:kind==='bulge'?7:5)
    await assert.rejects(plain(rows,options),e=>e.details?.contactSearch==='truncated'&&e.details.branchesTried===1)
    const {network,embedding,audit}=await audited(rows,ranked)
    assert.equal(embedding.components,5)
    assert.deepEqual(await plain(rows,ranked),network)
    assert.deepEqual(rows,saved)
    const expected=expand(ref,ids,saved)
    assert.equal(audit.uses,expected.edges.reduce((n,e)=>n+e.uses.length,0))
    assert.deepEqual(JSON.parse(JSON.stringify(network)),expected)
  })
}

// The fixed lines create eight same-direction inequalities each, but
// their intersection needs only the strongest bound per tip and side.
// The full result exceeds the quadratic audit's incidence budget. Check
// each added crossing exactly and audit the remaining five arcs separately.
function checkComb(g,base,lines,sign){
  const n=lines.length
  assert.equal(g.points.length,10+3*n)
  assert.equal(g.edges.length,5+3*n)
  assert.deepEqual(g.faces,[{shell:null,holes:[0,1,2,3,4]}])
  assert.deepEqual(g.sources,[...base,...lines])
  const grid=x=>BigInt(x*2**(-g.exponent))
  const R=grid(base[4].radius),cy=grid(base[4].center[1])
  // Both ends of every short arc lie beyond all lines in y. On its
  // occupied quadrant y is monotone, so no interior hit is missing.
  const extreme=grid(lines[sign>0?0:n-1].start[1])
  for(const a of g.angleBounds)if(a.source<4){
    for(const id of [a.start,a.end]){
      const p=g.points[id]
      assert.ok(p.v==='0'&&(BigInt(p.y)-extreme*BigInt(p.w))*BigInt(sign)<0n)
    }
  }
  const walk=[],back=[],extra=new Set()
  for(let i=0;i<n;i++){
    // y increases down the list. On the lower quarter the first cut
    // along the arc is the last line. Mirroring reverses that order.
    const j=sign>0?n-1-i:i
    const k=5+n+2*j,l=g.edges[k],r=g.edges[k+1]
    assert.deepEqual(l.uses,[{source:5+j,reverse:false}])
    assert.deepEqual(r.uses,l.uses)
    assert.equal(l.to,r.from)
    assert.equal(g.edges[4+i].to,l.to)
    assert.equal(g.edges[5+i].from,l.to)
    const line=lines[j],y=grid(line.start[1])
    for(const [id,x] of [[l.from,line.start[0]],[r.to,line.end[0]]]){
      const p=g.points[id]
      assert.ok(p.u==='0'&&p.v==='0'&&BigInt(p.x)===grid(x)*BigInt(p.w)&&BigInt(p.y)===y*BigInt(p.w))
    }
    // A horizontal segment brackets the positive root of the quarter
    // circle. In the exact wire x = u sqrt(r)/w, with no rational part.
    const p=g.points[l.to],w=BigInt(p.w),u=BigInt(p.u)
    assert.ok(p.x==='0'&&p.v==='0'&&u>0n&&w>0n&&BigInt(p.y)===y*w)
    const d=y-cy,x2=R*R-d*d
    assert.ok(d*BigInt(sign)<0n&&grid(line.start[0])**2n<x2&&grid(line.end[0])**2n>x2)
    assert.equal(u*u*BigInt(p.r),x2*w*w)
    for(const id of [l.from,l.to,r.to]) extra.add(id)
    const left=[2*k+1,2*k],right=[2*k+2,2*k+3]
    walk.push(8+2*i,...(sign>0?right:left))
    back.push([...(sign>0?left:right),9+2*i])
  }
  assert.equal(extra.size,3*n)
  assert.deepEqual(g.walks[4],[...walk,8+2*n,9+2*n,...back.reverse().flat()])
  const points=[],map=[]
  for(const [i,p] of g.points.entries())if(!extra.has(i)){map[i]=points.length;points.push(p)}
  const edges=g.edges.slice(0,5).map((e,i)=>({...e,from:map[e.from],to:map[g.edges[i===4?i+n:i].to]}))
  for(const e of g.edges.slice(4,5+n))assert.deepEqual(e.uses,edges[4].uses)
  const angleBounds=g.angleBounds.map(a=>({...a,start:map[a.start],end:map[a.end]}))
  const reduced={...g,sources:base,points,edges,angleBounds,walks:[...g.walks.slice(0,4),[8,9]]}
  assert.equal(auditNetwork(base,reduced,ranked).uses,5)
  assert.equal(checkNetwork(base,reduced,ranked).components,5)
}

for(const sign of [1,-1]){
  test('ranked recovery preserves all 2050 fixed crossings on side '+sign,async()=>{
    const base=chainWindow(2,[1.4],[],null,sign).items.map(i=>i.raw)
    const R=base[4].radius
    const lines=Array.from({length:2050},(_,i)=>{
      const y=-sign*7e-21+1e-33*i
      return {start:[R-2,y,0],end:[R+2,y,0],bulge:0}
    })
    const {network,embedding,audit}=await audited([...base,...lines],ranked)
    assert.equal(embedding.components,5)
    assert.equal(audit.uses,6155)
    checkComb(JSON.parse(JSON.stringify(network)),base,lines,sign)
  })
}
