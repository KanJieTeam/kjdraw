import {test} from 'node:test'
import assert from 'node:assert/strict'
import {gridOptions,verifyGridOptions,semicircleGap,verifySemicircleGap}
  from './algebraic-audit-repair-grid.mjs'
import {solveSystem} from './algebraic-audit-repair-system.mjs'
import {verifySystem} from './algebraic-audit-repair-system-proof.mjs'

// Reflection about x gives an included angle of 2 atan(u/v).
function pair(u,v=1n) {
  return [{x:v,y:-u,turn:-1},{x:v,y:u,turn:1}]
}
function check(u,v,values) {
  const record={u:String(u),v:String(v),values}
  const [a,b]=pair(u,v)
  const move=({x,y,turn},s)=>({x:s*(3n*x-4n*y),y:s*(4n*x+3n*y),turn})
  for (const [p,q] of [[a,b],[b,a],[move(a,7n),move(b,11n)]]) {
    assert.deepEqual(gridOptions(p,q),record)
    assert.equal(verifyGridOptions(p,q,structuredClone(record)),true)
    for (const bad of [{...record,u:'0'+u},{...record,v:String(2n*v),u:String(2n*u)},
      {...record,values:values.concat(0)},{...record,extra:true}])
      assert.throws(()=>verifyGridOptions(p,q,bad))
    assert.throws(()=>verifyGridOptions(p,{...q,turn:p.turn},record))
  }
}

test('a complete list includes both orders, including a major arc',()=>{
  // For t=2 at least one magnitude is in {1/2,1,3/2}. The partners
  // are respectively 3/4,1/3,1/8. Only the middle one is not dyadic.
  const expected=[0.125,0.5,0.75,1.5]
  check(2n,1n,expected)
  check(7n,3n,[]) // 1 and 2 give respectively 2/5 and 1/17
  check(3n,1n,[0.5,1]) // 1 and 2 give 1/2 and 1/7
  const row=gridOptions(...pair(2n))
  for (const values of [expected.slice(1),[0.125,0.5,0.75,1.5+Number.EPSILON],
    [0.125,0.5,0.5,1.5],expected.slice().reverse()])
    assert.throws(()=>verifyGridOptions(...pair(2n),{...row,values}))
})

test('a solution on the subnormal grid disappears as the forced partner drops below it',()=>{
  for (const i of [5n,17n,100n,358n,359n,1074n,1075n]) {
    const u=1n<<i
    // (1/u+1/u³)/(1-1/u^4) = u/(u²-1). Only 1/u is on the
    // coarse grid between zero and this half-angle.
    check(u,u*u-1n,i<=358n?[2**(-3*Number(i)),2**-Number(i)]:[])
  }
})

test('an unsearched domain cannot be certified empty by supplying no values',()=>{
  for (const u of [130n,1n<<158n]) {
    assert.equal(gridOptions(...pair(u)),null)
    assert.throws(()=>verifyGridOptions(...pair(u),{u:String(u),v:'1',values:[]}))
  }
  check(1n<<159n,1n,[])
  check(1n<<1075n,1n,[])
  const [a,b]=pair(2n)
  assert.equal(gridOptions(a,{...b,turn:a.turn}),null)
  assert.equal(gridOptions(a,{...b,y:-3n}),null)
  assert.equal(gridOptions(a,{...b,x:2n}),null)
})

test('a complete grid decision accounts for forced failures beyond the first join',()=>{
  const [a,b]=pair(2n)
  // Make edge zero outgoing on its reverse end. The first join allows
  // four assignments. At the other end of edge one, an opposite chord
  // requires the reciprocal magnitude. Only powers of two survive.
  const system={bulges:[0.4,0.8,-0.7],
    directions:[null,a,b,{x:1n,y:0n,turn:-1},null,{x:-1n,y:0n,turn:1}],
    components:[{seed:0,links:[[1,2],[3,5]]}]}
  const proof=solveSystem(system)
  assert.deepEqual(proof[0].grid.values,[0.125,0.5,0.75,1.5])
  assert.deepEqual(proof[0].trials.map(t=>t.why?.kind),['non-dyadic','non-dyadic',undefined,undefined])
  const result=verifySystem(system,structuredClone(proof))
  assert.equal(result.status,'wider')
  assert.deepEqual(result.changes.map(e=>e.bulge),[0.75,0.5,-2])
  for (const damage of [
    r=>r.trials.pop(),r=>r.trials.reverse(),r=>r.grid.values.pop(),
    r=>r.trials[2].values[2]=-1,r=>r.grid.u='3',
  ]) {
    const forged=structuredClone(proof)
    damage(forged[0])
    assert.throws(()=>verifySystem(system,forged))
  }
})

test('the near-semicircle gap is conditional on both the angle and the exact dyadic grid',()=>{
  const u=4194304000000000n,[a,b]=pair(u)
  const proof={u:String(u),v:'1',bits:16}
  assert.deepEqual(semicircleGap(a,b),proof)
  assert.equal(verifySemicircleGap(a,b,proof),true)
  for (const bits of [0,15,26,Infinity,'16'])
    assert.throws(()=>verifySemicircleGap(a,b,{...proof,bits}))
  assert.throws(()=>verifySemicircleGap(a,{...b,y:u+1n},proof))
  // k=1, l=1-2^-20 give t=2^21-1. Magnitude 1 cannot be excluded.
  const t=(1n<<21n)-1n
  assert.equal(semicircleGap(...pair(t)),null)
  assert.throws(()=>verifySemicircleGap(...pair(t),{u:String(t),v:'1',bits:8}),
    /possible semicircle partner/)
})
