// Optional refinement for an already certified sweep. Compare directly
// with the input strokes, before subdivision and nearest projection.
// This concerns the whole network trace (including for a region), not
// just a selected face. Repeated strokes have no effect on a union.
import assert from 'node:assert/strict'
import {binary} from './algebraic-audit-geometry.mjs'
import {replayHausdorff,verifySeparation} from './algebraic-audit-sweep-hausdorff.mjs'
import {traceCover,traceTrial,verifyTraceCover} from './algebraic-audit-sweep-trace-cover.mjs'

function ticks(v) {
  const [m,e]=binary(v)
  return m<<BigInt(e+1074)
}

function number(n) {
  if (!n) return 0
  const bit=n&-n,odd=n/bit
  if (odd<=-(1n<<53n) || odd>=(1n<<53n)) return null
  const x=Number(odd)*2**(bit.toString(2).length-1075)
  return Number.isFinite(x) && ticks(x)===n?x:null
}

function axis(c,key) {
  const d=c[key+'AngleDegrees']
  const step=ticks(d===undefined?Math.PI/2:90)
  const n=ticks(d??c[key+'Angle'])
  if (n%step) return null
  return Number((n/step%4n+4n)%4n)
}

function frame(raw,graph,candidate) {
  const original=[],image=[]
  for (const c of raw) {
    if (Array.isArray(c)) {
      const [x,y,k,u,v]=c
      // A discarded zero-length input has no trace in the network.
      if (x===u && y===v) continue
      original.push([ticks(x),ticks(y),k,ticks(u),ticks(v)])
      continue
    }
    const x=ticks(c.center[0]),y=ticks(c.center[1]),r=ticks(c.radius)
    const tips=[[x+r,y],[x,y+r],[x-r,y],[x,y-r]]
    if (!('startAngle' in c)) {
      original.push([...tips[0],1,...tips[2]],[...tips[2],1,...tips[0]])
    } else {
      const a=axis(c,'start'),b=axis(c,'end')
      if (a===null || b===null || (a+2)%4!==b) return null
      original.push([...tips[a],c.clockwise?-1:1,...tips[b]])
    }
  }
  if (!original.length) return null
  for (const [i,{from,to}] of graph.edges.entries()) {
    image.push([...candidate.points[from].map(ticks),candidate.bulges[i],...candidate.points[to].map(ticks)])
  }
  // Both images get identical disconnected indices. Pad the shorter
  // list with duplicates of a whole stroke, never a connecting segment.
  const edges=Array.from({length:Math.max(original.length,image.length)},(_,i)=>({from:2*i,to:2*i+1}))
  const [x,y]=original[0]
  function decode(rows) {
    const points=[],bulges=[]
    for (let i=0;i<edges.length;i++) {
      const [a,b,k,c,d]=rows[i%rows.length]
      const coords=[a-x,b-y,c-x,d-y].map(number)
      if (coords.includes(null)) return null
      points.push(coords.slice(0,2),coords.slice(2))
      bulges.push(k)
    }
    return {points,bulges}
  }
  const a=decode(original),b=decode(image)
  return a && b?[{edges},a,b]:null
}

function unit(d) {return BigInt(d.mantissa)<<BigInt(8192+d.exponent)}
function dyadic(n) {
  if (!n) return {mantissa:'0',exponent:0}
  const bit=n&-n
  return {mantissa:String(n/bit),exponent:bit.toString(2).length-8193}
}

function setup(raw,graph,proof,interval,options) {
  replayHausdorff(raw,graph,proof,interval,options)
  return frame(raw,graph,proof.candidate)
}

// Reuse a separating parameter on the candidate only. A point of
// the original projection need not belong to the original trace.
export function refineOriginal(raw,graph,proof,interval,options) {
  const images=setup(raw,graph,proof,interval,options)
  if (!images) return null
  const {witness}=interval.separation
  let lower=unit(interval.lower),upper=unit(interval.upper)
  let separation=null,cover=null
  function separates(point,radius) {
    try {
      verifySeparation(...images,point,radius)
      return true
    } catch (err) {
      if (!(err instanceof assert.AssertionError && err.message==='unproved separation')) throw err
      return false
    }
  }
  // Bound the held parameter first. A failed test only changes the
  // cursor. It cannot bound the maximum over the rest of the trace.
  if (witness?.side===1) {
    let cursor=upper
    for (let i=0;i<24 && cursor-lower>1n;i++) {
      const mid=(lower+cursor)>>1n,radius=dyadic(mid)
      if (!separates(witness,radius)) { cursor=mid; continue }
      separation={witness,radius}
      lower=mid
    }
  }
  // The chosen parameter may not be optimal. Search for a two-sided
  // cover independently. No failed cover becomes a lower bound.
  let cursor=lower,point
  for (let i=0;i<28 && upper-cursor>1n;i++) {
    const mid=(cursor+upper)>>1n,radius=dyadic(mid)
    const trial=traceTrial(...images,radius)
    if (trial.status==='covered') { cover=trial.proof; upper=mid }
    else {
      cursor=mid
      if (trial.status==='point') point={witness:trial.witness,radius}
    }
  }
  // A new witness may belong to either side of this frame. In particular
  // its edge index on the raw side must not be read in the old subdivision.
  if (point) {
    verifySeparation(...images,point.witness,point.radius)
    separation=point
    lower=unit(point.radius)
  }
  // Try the dyadic boundary at the first differing bit. The trial
  // becomes an exact value only with both a realizing point and a
  // two-sided cover of the entire input and candidate at that radius.
  if (separation && cover && lower<upper) {
    const bit=BigInt((lower^upper).toString(2).length-1)
    const mid=(upper>>bit)<<bit,radius=dyadic(mid)
    if (separates(separation.witness,radius)) {
      const exact=traceCover(...images,radius)
      if (exact) return {separation:{witness:separation.witness,radius},cover:exact,lower:radius,upper:radius}
    }
  }
  if (!cover && !separation) return null
  return {separation,cover,lower:dyadic(lower),upper:dyadic(upper)}
}

export function replayOriginal(raw,graph,proof,interval,record,options) {
  const images=setup(raw,graph,proof,interval,options)
  assert.ok(images,'unsupported original frame')
  const {separation,cover}=record
  let lower=interval.lower,upper=interval.upper
  if (separation!==null) {
    const {witness,radius}=separation
    assert.deepEqual(separation,{witness,radius})
    verifySeparation(...images,witness,radius)
    assert.ok(unit(radius)>unit(lower),'no improvement to original lower')
    lower=radius
  }
  if (cover!==null) {
    const radius=verifyTraceCover(...images,cover)
    assert.ok(unit(radius)<unit(upper),'no improvement to original upper')
    upper=radius
  }
  assert.ok((cover || separation) && unit(lower)<=unit(upper),'invalid original enclosure')
  assert.deepEqual(record,{separation,cover,lower,upper})
  return record
}
