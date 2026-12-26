import assert from 'node:assert/strict'
import {isDeepStrictEqual as same} from 'node:util'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {suites} from './algebraic-audit-suites.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {auditRecovery,replayRecovery,inspectRecoveryImage,restoreBulges} from './algebraic-audit-recovery.mjs'
import {radiusVerified,replayRadiusRecovery} from './algebraic-audit-recovery-wide.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {verifyRadius} from './algebraic-audit-recovery-radius.mjs'
import {tangentLabels,projectedLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyTangentLabels} from './algebraic-audit-tangent-proof.mjs'
import {neighbor,choices} from './algebraic-audit-recovery-contact.mjs'
import {checkSpanExchange} from './algebraic-span-readback.mjs'
import {exactFrame} from './algebraic-span-frame.mjs'

// This offline search keeps the topology-only radius evidence intact.
// Try a single changed bulge, then one or two displaced vertices. For a
// crowded axial chain use a collinear construction with a counting bound.

const key=p=>p.join('/')
const changed=(array,i,value)=>array.with(i,value)
function* sparse(base,initial) {
  for (let i=0;i<initial.length;i++) if(base.bulges[i]) {
    for(const k of choices(base.bulges[i])) if(k!==initial[i])
      yield {points:base.points,bulges:changed(initial,i,k)}
  }
  const axis=x=>[x,neighbor(x,-1),neighbor(x,1)].filter(Number.isFinite)
  const sites=base.points.map(([x,y])=>axis(x).flatMap(u=>axis(y)
    .filter(v=>u!==x || v!==y).map(v=>[u,v])))
  for (let count=1;count<=2;count++)
    for (const [i,values] of sites.entries()) for (const p of values) {
      const points=changed(base.points,i,p)
      if(count===1) yield {points,bulges:initial}
      else for(let j=i+1;j<sites.length;j++) for(const q of sites[j])
        yield {points:changed(points,j,q),bulges:initial}
    }
}

// n distinct collinear vertices in the same rounded cell need at least n
// distinct x sites or, for a vertical line, n distinct y sites. Each axis
// offers at most 2*r+1 finite sites even at a binade boundary.
function* straight(raw,graph,network,base,bulges,before) {
  const tip=h=>graph.edges[h>>1][h&1?'to':'from']
  for(const {source,path} of network.correspondence.routes) {
    if(!Array.isArray(raw[source]) || raw[source][2] || path.length<3) continue
    assert.ok(path.every(h=>bulges[h>>1]===0))
    const ids=[...path.map(tip),tip(path.at(-1)^1)]
    assert.equal(new Set(ids).size,ids.length)
    for(let i=1;i<path.length;i++) {
      assert.equal(tip(path[i-1]^1),ids[i])
      assert.equal(before[path[i-1]^1],-before[path[i]])
    }
    const chain=ids.slice(1,-1),home=base.points[chain[0]]
    if(!chain.every(i=>same(base.points[i],home))) continue
    const a=base.points[ids[0]],b=base.points[ids.at(-1)]
    const axis=a[0]===b[0]?1:0
    if(a[1-axis]!==b[1-axis] || a[axis]===b[axis]) continue
    const dir=Math.sign(b[axis]-a[axis]),lower=Math.floor(chain.length/2)
    const points=structuredClone(base.points)
    for(const [index,i] of chain.entries()) {
      const rank=index-lower+Number(!(chain.length%2) && index>=lower)
      let x=home[axis]
      for(let j=0;j<Math.abs(rank);j++) x=neighbor(x,dir*Math.sign(rank))
      points[i][axis]=x
    }
    if(points.every(p=>p.every(Number.isFinite)))
      yield {points,bulges,linearBound:{source,chain,lower}}
  }
}

async function solve(raw,graph,network) {
  const original=auditRecovery(raw,graph,{preferTangents:false})
  const wide=original.result.status==='crowded'?radiusVerified(raw,graph,network,original):null
  const old=wide?.image??{points:original.assignment.points,bulges:original.bulges}
  const labels=tangentLabels(raw,graph,network,old)
  verifyTangentLabels(raw,graph,network,old,labels)
  assert.ok(!same(labels.before,labels.after))
  const base=original.base,initial=restoreBulges(raw,graph,base)
  const distance=verifyRecoveryBase(raw,graph,network,base)
  const vertices=base.points.map((_,i)=>i)
  const check=image=>inspectRecoveryImage(raw,graph,network,base,image,distance,initial)
  const budget=image=>verifyRadius(base.points,image.points,vertices).upper
  const candidates=wide ? straight(raw,graph,network,base,initial,labels.before) : sparse(base,initial)
  let count=0
  for(const {points,bulges,linearBound} of candidates) {
    count++
    if(new Set(points.map(key)).size!==points.length)continue
    const candidate={points,bulges}
    if(!same(projectedLabels(graph,candidate),labels.before))continue
    const result=check(candidate)
    if(result.status!=='certified' || result.tangents!=='preserved')continue
    if(wide) {
      const measured=budget(candidate)
      assert.equal(linearBound.lower,measured)
      const widened={...wide.result,...result,upper:measured}
      replayRadiusRecovery(raw,graph,{recovery:original,image:candidate,result:widened})
    } else {
      const submission={...original,assignment:{kind:'assigned',points},bulges,
        result:{...result,fixed:result.moved?original.result.fixed:'certified'}}
      replayRecovery(raw,graph,submission)
    }
    // A one-bit subnormal can prevent exact division by two in the
    // input frame. Try the adjacent even word and re-audit every edge.
    const image=exactFrame(points)?candidate:{points:points.map(p=>p.map(x=>
      x/2*2===x?x:neighbor(x,Math.sign(x)))),bulges}
    const final=check(image)
    assert.equal(final.status,'certified')
    assert.equal(final.tangents,'preserved')
    const exchange=await checkSpanExchange(graph,image)
    return {count,candidate,geometricRadius:budget(candidate),linearBound,
      image,exchangeRadius:budget(image),final,exchange}
  }
  return null
}

// Freeze both source orders. The second column gives the radius of the
// exchange witness, which need not minimize displacement in general.
const cases = {
  circles: [['inner-y-gap',1], ['shells-seam',6]],
  angles: [
    ['angle/support/hidden/near-turn',1], ['angle/support/hidden/micro-gap',1],
    ['angle/support/large/near-turn',2], ['angle/support/large/micro-gap',2],
    ['angle/contact/subulp/y/in/-1/disk',0],
  ],
}

test('alternative exchange witnesses retain the tangent labels of 14 recovered networks', async () => {
  let spans=0
  for (const [suite,requests] of Object.entries(cases)) {
    const pending=new Map(requests.flatMap(([id,r])=>[[id,r],[id+'/reverse',r]]))
    for (const {id,raw} of suites[suite][0]()) {
      if (!pending.has(id)) continue
      const sources=raw.map(a=>Array.isArray(a)?
        {start:[a[0],a[1],0],end:[a[3],a[4],0],bulge:a[2]}:structuredClone(a))
      const graph=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(sources)))
      const evidence=await solve(raw,graph,auditNetwork(raw,graph))
      assert.ok(evidence,id)
      assert.equal(evidence.exchangeRadius,pending.get(id),id)
      assert.ok(evidence.count<=65,id)
      if (evidence.linearBound) {
        assert.equal(evidence.linearBound.chain.length,12)
        assert.equal(evidence.linearBound.lower,6)
      }
      if (evidence.exchangeRadius===2) {
        assert.equal(evidence.geometricRadius,1)
        assert.equal(exactFrame(evidence.candidate.points),null)
      }
      spans+=evidence.exchange.spans
      pending.delete(id)
    }
    assert.deepEqual([...pending.keys()],[])
  }
  assert.equal(spans,80)
})
