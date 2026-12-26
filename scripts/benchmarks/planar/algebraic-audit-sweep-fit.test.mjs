import assert from 'node:assert/strict'
import {test} from 'node:test'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {fitTranslation} from './algebraic-audit-sweep-fit.mjs'

const zero={mantissa:'0',exponent:0}
const cycle=points=>({points,edges:points.map((_,i)=>({from:i,to:(i+1)%points.length}))})

function compare(a,b) {
  const e=Math.min(a.exponent,b.exponent)
  return (BigInt(a.mantissa)<<BigInt(a.exponent-e))-(BigInt(b.mantissa)<<BigInt(b.exponent-e))
}

// Enumerate the final position of vertex 0 on the unit grid. All fixtures
// have small integral differences and an edge incident to vertex 0.
// For endpoint shifts u,v a line charges at least |u|_1. Both arc bounds
// charge at least (|u+v|_1 + |u-v|_1)/2 >= |u|_1. Thus aligning vertex 0
// gives a feasible score whose closed L1 ball contains EVERY minimizer.
function check(base,candidate,graph=cycle(base.points)) {
  const [a,b]=candidate.points[0],[cx,cy]=base.points[0]
  const at=(x,y)=>({points:candidate.points.map(([u,v])=>[u-a+x,v-b+y]),bulges:candidate.bulges})
  const score=(x,y)=>recoveryDrift(graph,base,at(x,y),zero).extra
  let best=score(cx,cy)
  const radius=Number(BigInt(best.mantissa)<<BigInt(best.exponent))
  const anchors=[]
  for (let x=cx-radius;x<=cx+radius;x++) {
    const r=radius-Math.abs(x-cx)
    for (let y=cy-r;y<=cy+r;y++) {
      const extra=score(x,y),order=compare(extra,best)
      if (order>0n) continue
      if (order<0n) {
        best=extra
        anchors.length=0
      }
      anchors.push([x,y])
    }
  }

  const fit=fitTranslation(graph,base,structuredClone(candidate),0)
  assert.ok(fit)
  assert.equal(fit.gridExponent,0)
  assert.deepEqual(fit.extra,best)
  assert.ok(fit.image.points.flat().every(Number.isSafeInteger))
  const [x,y]=fit.image.points[0]
  assert.ok(anchors.some(([u,v])=>u===x && v===y),`[${x},${y}] outside ${JSON.stringify(anchors)}`)
  assert.deepEqual(fit.image,at(x,y))
  return anchors
}

test('a straight loop has four tied grid optima around a half-integral center',()=>{
  const bulges=[0,0,0,0]
  const base={points:[[-3,2],[1,2],[1,6],[-3,6]],bulges}
  const candidate={points:[[4,-5],[7,-5],[7,-2],[4,-2]],bulges}
  assert.deepEqual(check(base,candidate),[[-3,2],[-3,3],[-2,2],[-2,3]])
})

test('mixed loops match exhaustive drift minima for both turns and both chord expansions',()=>{
  const p=[[0,0],[5,1],[4,5],[-1,3]],q=[[0,0],[3,0],[3,3],[0,3]]
  for (const [before,after,count] of [
    [[0,0.25,0,0],[0,0.5,0,0],1], // a straight edge limits the optimum
    [[0,0.25,1,-0.5],[0,1,0.5,-0.25],1],
    [[0,2,0,-2],[0,2,0,-2],1],
    [[2,0,-3,0],[3,0,-2,0],1],
    [[0,-2,0,3],[0,-3,0,2],5]
  ]) for (const sign of [-1,1]) {
    const turn=k=>k?sign*k:0
    const base={points:p,bulges:before.map(turn)},candidate={points:q,bulges:after.map(turn)}
    assert.equal(check(base,candidate).length,count)
    assert.equal(check(candidate,base).length,count)
  }
})

test('moving the shared tip across a 5 by 5 grid while both arcs cross the semicircle threshold',()=>{
  const base={points:[[-3,-2],[2,-1],[0,2]],bulges:[0,0.75,-1.5]}
  for (let x=-2;x<=2;x++) for (let y=0;y<=4;y++) {
    check(base,{points:[[-2,-1],[1,-2],[x,y]],bulges:[0,1.25,-0.5]})
  }
})

test('disconnected line and major arc must share a single translation',()=>{
  const points=[[0,0],[0,1],[8,0],[9,0]],bulges=[0,-2]
  const graph={points,edges:[{from:0,to:1},{from:2,to:3}]}
  const candidate={points:[[0,0],[0,1],[4,2],[5,2]],bulges}
  assert.deepEqual(check({points,bulges},candidate,graph),[[1,-2],[2,-1],[3,0]])
})

test('a half-subnormal arc charge breaks an apparent unit-grid tie',()=>{
  const k=Number.MIN_VALUE
  const base={points:[[0,0],[2,0],[0,1]],bulges:[0,0,k]}
  const points=[[0,0],[3,0],[0,1]]
  assert.deepEqual(check(base,{points,bulges:base.bulges}),[[-1,0],[0,0]])
  // At (-1,0) the unit vertical chord now costs 1 + 2^-1075.
  assert.deepEqual(check(base,{points,bulges:[0,0,2*k]}),[[0,0]])
})

test('a common fractional offset is removable but a fractional coordinate difference is not',()=>{
  const points=[[0,0],[2,0],[0,1]],graph=cycle(points)
  const base={points,bulges:[0,1,-2]}
  const moved=points.map(([x,y])=>[x+0.5,y-0.25])
  assert.deepEqual(check(base,{...base,points:moved}),[[0,0]])
  for (const p of [[0,0.75],[0.5,1]])
    assert.equal(fitTranslation(graph,base,{...base,points:moved.with(2,p)},0),null)
})
