import assert from 'node:assert/strict'
import {test} from 'node:test'
import {solveSystem} from './algebraic-audit-repair-system.mjs'
import {verifySystem} from './algebraic-audit-repair-system-proof.mjs'

const ray=(x,y,turn)=>({x:BigInt(x),y:BigInt(y),turn})
const eps=2**-52
const anchored=(values,step,why=null)=>[{seed:3,trials:[{values,step,why}]}]

function check(system,expected,status,changes,reason) {
  const original=structuredClone(system)
  const records=solveSystem(system)
  assert.deepEqual(records,expected)
  const counts={impossible:0,unresolved:0,wider:0,adjacent:0}
  counts[status]=1
  assert.deepEqual(verifySystem(system,JSON.parse(JSON.stringify(records))),{
    status,counts,reasons:reason?{[reason]:1}:{},changes,
  })
  assert.deepEqual(system,original)
}

// Chords already include the original label signs. Traverse edges 3,0,2,1,4,
// entering edge 2 backwards. Clearing positive denominators gives these
// outgoing tangents at half-edges 0..5 for stored bulges 1/2, 2, -1:
// (25,0), (7,-24), (7,-24), (25,0), (14,-48), (14,-48).
function path() {
  return {
    directions:[
      ray(3,4,1),ray(-3,-4,-1),
      ray(3,4,1),ray(-3,-4,-1),
      ray(-24,-7,-1),ray(24,7,1),
      ray(1,0,0),ray(-1,0,0),
      ray(1,0,0),ray(-1,0,0),
    ],
    bulges:[0.5+eps/2,2-eps,-1-eps,0,0],
    components:[{seed:3,links:[[6,0],[1,5],[4,2],[3,8]]}],
  }
}

const repaired=anchored([0,0.5,-1,2,0],4)
const changes=[{edge:0,bulge:0.5},{edge:1,bulge:2},{edge:2,bulge:-1}]

test('a fixed line forces three stored bulges through both ends to a second line',()=>{
  const system=path()
  check(system,repaired,'adjacent',changes)
  // The middle arc is already exact. Only the last arc needs two ulps.
  system.bulges[2]=-1
  system.bulges[1]=2-2*eps
  check(system,repaired,'wider',changes.slice(0,2))
})

test('replay rejects changed lines, swapped roots, a lost reversal and a one-ulp miss',()=>{
  const system=path()
  for (const values of [
    [1,0.5,-1,2,0], [0,0.5,-1,2,-1],
    [0,2,-1,0.5,0], [0,0.5,1,2,0],
    [0,0.5,-1,2-eps,0], [0,0.5,-1,2,0,0],
  ]) assert.throws(()=>verifySystem(system,anchored(values,4)))
  // Even a true exact root cannot certify a refusal at the third link.
  const exact={kind:'exact',numerator:'2',denominator:'1',value:2}
  assert.throws(()=>verifySystem(system,anchored([0,0.5,-1],2,exact)))
})

test('the far line can invalidate the entire path even when it is still parallel',()=>{
  const failure=anchored([0,0.5,-1,2],3,{kind:'fixed line'})
  assert.throws(()=>verifySystem(path(),failure))
  const system=path()
  system.directions[8]=ray(-1,0,0)
  check(system,failure,'impossible',null,'fixed line')
  assert.throws(()=>verifySystem(system,repaired))
})

// Close the same three arcs across the two ends of line 3. Both branches
// force their values before the final link compares edges 2 and 1.
function cycle() {
  const system=path()
  system.directions.length=8
  system.bulges.length=4
  system.directions[7]=ray(1,0,0)
  system.components[0].links=[[7,0],[6,3],[1,5],[4,2]]
  return system
}

test('a back edge checks the already assigned arc without assigning it twice',()=>{
  const system=cycle()
  const closed=anchored([0,0.5,2,-1],4)
  const conflict=anchored([0,0.5,2,-1],3,{kind:'cycle conflict'})
  check(system,closed,'adjacent',changes)
  assert.throws(()=>verifySystem(system,conflict))
  assert.throws(()=>verifySystem(system,anchored([0,0.5,2,-1,2],4)))

  // Flip just h4's label. The spanning tree still succeeds, but the last
  // two tangents are now (-7,24) and (7,-24), with zero determinant.
  system.directions[4]=ray(24,7,-1)
  check(system,conflict,'impossible',null,'cycle conflict')
  assert.throws(()=>verifySystem(system,closed))
  assert.throws(()=>verifySystem(system,anchored([0,0.5,2,-1],3,{kind:'fixed line'})))
})

test('a forced fourth arc cannot use a rounded root or the antiparallel exact root',()=>{
  // For chord (4,3), an eastward tangent requires 3-8k-3k²=0.
  // At k=1/3 the x component is positive, at k=-3 it is negative.
  for (const [value,why] of [
    [1/3,{kind:'non-dyadic',numerator:'1',denominator:'3'}],
    [-3,{kind:'wrong turn'}],
  ]) {
    const system=path(),turn=Math.sign(value)
    system.directions[8]=ray(4,3,turn)
    system.directions[9]=ray(-4,-3,-turn)
    system.bulges[4]=value
    check(system,anchored([0,0.5,-1,2],3,why),'impossible',null,why.kind)
    assert.throws(()=>verifySystem(system,anchored([0,0.5,-1,2,value],4)))
    assert.throws(()=>verifySystem(system,anchored([0,0.5,-1,2],3,{kind:'irrational'})))
  }
})

// Equal aligned chords force equal outgoing bulges, alternating the
// stored sign at each link. All four underlying chords point east.
function freePath() {
  return {
    directions:[
      ray(1,0,-1),ray(-1,0,1),
      ray(-1,0,1),ray(-1,0,-1),
      ray(-1,0,-1),ray(-1,0,1),
      ray(-1,0,1),ray(-1,0,-1),
    ],
    bulges:[-1,1+2*eps,-1-eps,1],
    components:[{seed:0,links:[[1,2],[3,4],[5,6]]}],
  }
}

test('only the last negative anchor trial is adjacent on the entire free path',()=>{
  const system=freePath(),next=1+eps
  const trials=[1,1-eps/2,next].map(k=>({values:[-k,k,-k,k],step:3,why:null}))
  check(system,[{seed:0,trials}],'adjacent',[
    {edge:0,bulge:-next},{edge:1,bulge:next},{edge:3,bulge:next},
  ])
  for (const bad of [trials.slice(0,2),[trials[0],trials[1],trials[0]]])
    assert.throws(()=>verifySystem(system,[{seed:0,trials:bad}]))
})

test('a pair obstruction on the third link is bound to that link and its direction',()=>{
  const system=freePath(),kind='opposite half-planes'
  const record={seed:0,step:2,proof:{kind}}
  assert.throws(()=>verifySystem(system,[record]))
  system.directions[6]=ray(1,0,1)
  check(system,[record],'impossible',null,kind)
  assert.throws(()=>verifySystem(system,[{...record,step:1}]))
})

test('one impossible component suppresses valid changes from the other path',()=>{
  const system=path(),other=freePath()
  other.directions[6]=ray(1,0,1)
  system.directions.push(...other.directions)
  system.bulges.push(...other.bulges)
  system.components.push({seed:5,links:[[11,12],[13,14],[15,16]]})
  const obstruction={seed:5,step:2,proof:{kind:'opposite half-planes'}}
  const records=solveSystem(system)
  assert.deepEqual(records,[...repaired,obstruction])
  assert.deepEqual(verifySystem(system,records),{
    status:'impossible',counts:{impossible:1,unresolved:0,wider:0,adjacent:1},
    reasons:{'opposite half-planes':1},changes:null,
  })
  for (const bad of [repaired,[obstruction,...repaired],[...repaired,...repaired]])
    assert.throws(()=>verifySystem(system,bad))
})

test('three non-dyadic terminal reciprocals leave a free path unresolved',()=>{
  const system=freePath()
  system.directions[6]=ray(1,0,-1)
  system.directions[7]=ray(-1,0,1)
  system.bulges=[-1.5,1.5,-1.5,-0.5]
  // Opposite chords and opposite turns require -1/k on the last edge.
  // The seed magnitude 2 would work, outside the three tested values.
  const d=2**52,n=1.5*d
  const trials=[[3,2],[n-1,d],[n+1,d]].map(([p,q])=>({
    values:[-p/q,p/q,-p/q],step:2,
    why:{kind:'non-dyadic',numerator:String(-q),denominator:String(p)},
  }))
  check(system,[{seed:0,trials}],'unresolved',null)
  const forged=structuredClone(trials)
  forged[1].why=forged[2].why
  assert.throws(()=>verifySystem(system,[{seed:0,trials:forged}]))
})
