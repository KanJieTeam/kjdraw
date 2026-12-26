import assert from 'node:assert/strict'
import {test} from 'node:test'
import {binary} from './algebraic-audit-geometry.mjs'
import {polygonAttachments} from './algebraic-audit-sweep-polygon.mjs'

const dot=([x,y],[u,v])=>x*u+y*v
const det=([x,y],[u,v])=>x*v-y*u
const sub=([x,y],[u,v])=>[x-u,y-v]

// Lift the returned binary64 coordinates before subtracting. A small
// target box can hide a one-unit error in a 55-bit attachment model.
function grid(points) {
  const pairs=points.map(p=>p.map(binary))
  const e=Math.min(...pairs.flat().map(([,k])=>k))
  return pairs.map(p=>p.map(([m,k])=>m<<BigInt(k-e)))
}

function continuation(a,b,where) {
  assert.equal(det(a,b),0n,'broken alignment '+where)
  assert.ok(dot(a,b)>0n,'reversed or collapsed join '+where)
}

// Rotate each directed chord by -/+ 2 atan(p/q) at its two ends.
// Use the actual bulge so even a single lost bit affects the check.
function circuit(chords,bulges,where) {
  const arcs=chords.map(([x,y],i)=>{
    assert.ok(bulges[i]>0)
    const [m,e]=binary(bulges[i])
    const p=m<<BigInt(Math.max(e,0)),q=1n<<BigInt(Math.max(-e,0))
    const c=q*q-p*p,s=2n*p*q
    return {start:[c*x+s*y,c*y-s*x],end:[c*x-s*y,c*y+s*x]}
  })
  for (const [i,arc] of arcs.entries())
    continuation(arcs.at(i-1).end,arc.start,where+' at '+i)
  return arcs
}

function cycle(ids) {
  return ids.map((from,i)=>({from,to:ids[(i+1)%ids.length]}))
}

// The graph supplies only incidences. Use the same ordinary-scale
// target for every choice of contact vertices on a given pair of cycles.
function check(n,a,b) {
  const clip=b!==undefined
  const rim=Array.from({length:n},(_,i)=>i)
  const extra=clip?[a,b,n,n+1,n+2,n+3]:[a,n,n+1]
  const edges=[...cycle(rim),...cycle(extra)]
  const points=Array.from({length:n+(clip?4:2)},(_,i)=>[i,i%3-1])
  const paths=[rim.map(i=>2*i)]
  if (!clip) paths.push(extra.map((_,i)=>2*(n+i)))
  const turns=edges.map((_,i)=>clip && i>=n?0:1)
  let count=0
  for (const image of polygonAttachments({points,edges},{points},turns,paths)) {
    const tag=`n=${n} contacts=${clip?[a,b]:a} candidate=${count}`
    assert.equal(image.points.length,points.length,tag)
    assert.equal(image.bulges.length,edges.length,tag)
    const xy=grid(image.points)
    assert.equal(new Set(xy.map(String)).size,points.length,tag)
    const chords=edges.map(({from,to})=>sub(xy[to],xy[from]))
    const ring=circuit(chords.slice(0,n),image.bulges,tag+' rim')
    const side=chords.slice(n),bulges=image.bulges.slice(n)
    if (clip) {
      for (const k of bulges) assert.ok(k===0,tag+' curved side')
      // The split side runs from the last corner through A and B
      // to the first corner. Both crossings must stay transverse.
      continuation(side[5],side[0],tag+' A')
      continuation(side[0],side[1],tag+' B')
      for (const v of [a,b]) assert.notEqual(det(side[0],ring[v].start),0n,tag+' tangent cut '+v)
      for (let i=2;i<=5;i++) assert.equal(dot(side[i-1],side[i]),0n,tag+' corner '+i)
    } else {
      const other=circuit(side,bulges,tag+' triangle')
      // External and internal contacts can have opposite tangent senses.
      assert.equal(det(ring[a].start,other[0].start),0n,tag+' shared tangent')
    }
    count++
  }
  return count
}

// Every contact fits these two specific grids. Never drop an awkward
// pole or pair from the sweep to hide a precision loss.
for (const n of [15,17]) {
  test(`${n} arcs preserve both cuts of a split rectangle side`,()=>{
    let count=0
    for (let a=0;a<n;a++) for (let b=a+1;b<n;b++) {
      const found=check(n,a,b)
      assert.ok(found>=2,'missing a rectangle orientation')
      count+=found
    }
    assert.ok(count>=n*(n-1))
  })

  test(`${n} arcs preserve the tangent of an attached three-arc circle`,()=>{
    let count=0
    for (let a=0;a<n;a++) {
      const found=check(n,a)
      assert.ok(found>=3,'missing a nesting order')
      count+=found
    }
    assert.ok(count>=3*n)
  })
}
