// Disjoint ARC strips on different large circles. All full supporting
// circles have overlapping boxes. Their trimmed x intervals are disjoint.
// Node only; no SDK dependency in the analytic generator or verifier.
import assert from 'node:assert/strict'

import {phase,trig,integer,checkPrecision,checkDistance,allowed} from './algebraic-phase-check.mjs'

const R=2**26,step=2**-31
function layout(n,{alternate=true,far=false,duplicate=false,tilt='same'}={}){
  assert.ok(Number.isInteger(n)&&n>=1&&n+Number(duplicate)<=131072)
  assert.ok([alternate,far,duplicate].every(v=>typeof v==='boolean'))
  assert.ok(['same','cycle','unique'].includes(tilt))
  return {n,alternate,duplicate,tilt,o:far?2**29:0}
}
function source(s,{n,alternate,tilt,o}){
  const i=s%n
  const shift=tilt==='same'?0:tilt==='cycle'?2*(i%7-3)*step:(i+1)*2**-52
  const mid=Math.PI/2+shift
  const clockwise=s===n||(alternate&&i%2===1)
  return {center:[o+4*i,0-o,0],radius:R,clockwise,
    startAngle:mid+(clockwise?step:-step),endAngle:mid+(clockwise?-step:step)}
}
export function stripArcInput(n,options){
  const q=layout(n,options)
  return Array.from({length:n+Number(q.duplicate)},(_,i)=>source(i,q))
}
export function stripArcCounts(n,options){
  const {duplicate}=layout(n,options)
  const sources=n+Number(duplicate)
  // Every phase is within 7*step of the upper pole. Multiplying by
  // mathematical 2*pi / binary64 tau enlarges this by a factor < 2.
  // Since |sin(t)|<=|t|, the entire arc is within 7/16 of its centre
  // in x. Centre spacing is 4. There are no seams or interior events.
  return {sources,vertices:2*n,edges:n,uses:sources,components:n,bridges:n,
    arcs:n,walks:n,faces:1,boundedFaces:0,supportPairs:n*(n-1)/2}
}

const index=(i,n)=>Number.isInteger(i)&&i>=0&&i<n

function verifyTip(p,exponent,c,trigBox,precision){
  // All angles in this family are strictly off exact eighth turns.
  // Non-octant endpoint proxies are rational points on the true circle.
  const w=integer(p.w)<<BigInt(Math.max(0,-exponent))
  const shift=BigInt(Math.max(0,exponent))
  const x=(integer(p.x)<<shift)-BigInt(c[0])*w
  const y=(integer(p.y)<<shift)-BigInt(c[1])*w
  const radius=BigInt(R)*w
  assert.ok(integer(p.u)===0n&&integer(p.v)===0n&&integer(p.r)===0n&&w>0n)
  assert.ok(x*x+y*y===radius*radius&&x>-w&&x<w&&y>0n,'wrong circle or strip')
  checkDistance(x,y,radius,precision,trigBox)
  return {x,w}
}

export function checkStripArc(n,g,options){
  const q=layout(n,options),counts=stripArcCounts(n,options)
  const {sources:S,vertices:V}=counts
  assert.equal(g.schema,'kjdraw.algebraic-network.v1')
  assert.ok(Number.isInteger(g.exponent)&&Math.abs(g.exponent)<=4096)
  for(const [a,size] of [[g.sources,S],[g.angleBounds,S],[g.points,V],[g.edges,n],[g.walks,n],[g.faces,1]])
    assert.ok(Array.isArray(a)&&a.length===size,'invalid network size')
  const cache=new Map()
  function enclosure(angle,precision){
    const k=angle+':'+precision
    if(cache.has(k))return cache.get(k)
    const box=trig(phase(angle),precision)
    if(q.tilt!=='unique')cache.set(k,box)
    return box
  }
  const starts=new Int32Array(S).fill(-1),ends=new Int32Array(S)
  const owners=new Int32Array(V).fill(-1)
  for(const b of g.angleBounds){
    const s=b.source
    assert.ok(index(s,S)&&starts[s]===-1&&allowed.has(b.bits),'bad angle metadata')
    assert.ok(b.startExact===false&&b.endExact===false)
    checkPrecision(b)
    const c=source(s,q)
    assert.deepEqual(g.sources[s],c)
    function tip(i,angle,precision){
      assert.ok(index(i,V))
      assert.ok(owners[i]===-1||owners[i]===s%n,'vertices shared across disjoint strips')
      owners[i]=s%n
      return verifyTip(g.points[i],g.exponent,c.center,enclosure(angle,precision),precision)
    }
    const a=tip(b.start,c.startAngle,b.startBits??b.bits)
    const z=tip(b.end,c.endAngle,b.endBits??b.bits)
    const dx=a.x*z.w-z.x*a.w
    assert.ok(c.clockwise?dx<0n:dx>0n,'non-monotone horizontal projection')
    starts[s]=b.start;ends[s]=b.end
  }
  assert.ok(!owners.includes(-1),'extra event')
  if(q.duplicate)assert.ok(starts[n]===ends[0]&&ends[n]===starts[0],'split duplicate')
  const assigned=new Uint8Array(S)
  for(const {from,to,uses} of g.edges){
    assert.ok(index(from,V)&&index(to,V)&&from!==to)
    const k=owners[from]
    assert.ok(owners[to]===k&&Array.isArray(uses)&&uses.length===1+Number(q.duplicate&&k===0))
    for(const {source:s,half,reverse} of uses){
      assert.ok(index(s,S)&&!assigned[s]&&s%n===k&&typeof reverse==='boolean')
      assert.equal(half,Number(!g.sources[s].clockwise),'wrong horizontal half')
      assert.equal(reverse?to:from,starts[s],'misdirected source')
      assert.equal(reverse?from:to,ends[s],'misdirected source')
      assigned[s]=1
    }
  }
  assert.ok(!assigned.includes(0))
  const {shell,holes}=g.faces[0]
  assert.ok(shell===null&&Array.isArray(holes)&&holes.length===n)
  const walked=new Uint8Array(n)
  for(const id of holes){
    assert.ok(index(id,n))
    const w=g.walks[id]
    assert.ok(Array.isArray(w)&&w.length===2&&index(w[0],2*n)&&w[1]===(w[0]^1))
    const edge=w[0]>>1
    assert.ok(!walked[edge],'missing component or reused walk')
    walked[edge]=1
  }
  assert.ok(!walked.includes(0))
  return counts
}
