import assert from 'node:assert/strict'
import test from 'node:test'
import {adjacentBulge,contactGrid,neighbor,verifyContactGrid} from './algebraic-audit-recovery-contact.mjs'
import {classifyContact} from './algebraic-audit-round-contact.mjs'
import {auditRecovery,replayRecovery} from './algebraic-audit-recovery.mjs'

const tiny=Number.MIN_VALUE,normal=2**-1022,max=Number.MAX_VALUE,gap=2**971
const lo=1-2**-53,hi=1+2**-52
const point=(x,y)=>({x:String(x),y:String(y),u:'0',v:'0',r:'0',w:'1'})
const pair=[0,1],separate={edges:[{from:0,to:1},{from:2,to:3}]}

// Expected neighborhoods are explicit, independent of neighbor and choices.
function fullGrid(base,left,right,graph=separate) {
  const rows=contactGrid(graph,base,pair)
  const expected=left.flatMap(k=>right.map(l=>[k,l]))
  assert.ok(Array.isArray(rows))
  assert.equal(rows.length,expected.length)
  assert.deepEqual(rows.map(row=>row.bulges).sort(),expected.sort())
  const copy=JSON.parse(JSON.stringify(rows)).reverse()
  assert.equal(verifyContactGrid(graph,base,pair,copy),true)
  for (const row of copy) row.bulges.reverse()
  assert.equal(verifyContactGrid(graph,base,[1,0],copy),true)
  return rows
}

test('coordinate steps cross zero and use the correct spacing on either side of a power of two',()=>{
  for (const zero of [0,-0]) {
    assert.equal(neighbor(zero,-1),-tiny)
    assert.equal(neighbor(zero,1),tiny)
  }
  for (const [a,b,c] of [[0,tiny,2*tiny],[normal-tiny,normal,normal+tiny],
    [lo,1,hi],[max-2*gap,max-gap,max],[max-gap,max,Infinity]]) {
    for (const s of [-1,1]) {
      assert.equal(neighbor(s*b,-s),s*a || 0)
      assert.equal(neighbor(s*b,s),s*c)
    }
  }
})

test('representable bulges preserve straightness and turn and exclude overflow and two-step moves',()=>{
  for (const [k,allowed,forbidden] of [
    [0,[0,-0],[tiny,-tiny]],
    [tiny,[tiny,2*tiny],[0,-tiny,3*tiny]],
    [normal,[normal-tiny,normal,normal+tiny],[normal-2*tiny,normal+2*tiny]],
    [1,[lo,1,hi],[1-2**-52,1+2**-51]],
    [max,[max-gap,max],[max-2*gap,Infinity]],
  ]) for (const s of [-1,1]) {
    for (const b of allowed) assert.doesNotThrow(()=>adjacentBulge(s*k,s*b))
    for (const b of forbidden) assert.throws(()=>adjacentBulge(s*k,s*b))
    if (k) assert.throws(()=>adjacentBulge(s*k,-s*k))
    for (const b of [NaN,null,String(s*k)]) assert.throws(()=>adjacentBulge(s*k,b))
  }
})

test('opposing arcs cover every pair, including the unique tangent at the smallest two magnitudes',()=>{
  for (const [h,k,l,left,right] of [
    [lo,1,1,[lo,1,hi],[lo,1,hi]],
    [tiny,tiny,tiny,[tiny,2*tiny],[tiny,2*tiny]],
    [tiny,tiny,2*tiny,[tiny,2*tiny],[tiny,2*tiny,3*tiny]],
    [max-gap,max,max,[max-gap,max],[max-gap,max]],
  ]) {
    // Unit half-chords at -h and h have facing tips at a-h and h-b.
    // Both reach the midline. Only a=b=h leaves a single common point.
    const base={points:[[1,-h],[-1,-h],[1,h],[-1,h]],bulges:[k,-l]}
    const rows=fullGrid(base,left,right.map(b=>-b))
    for (const {bulges:[a,b],point:p} of rows) {
      const kind=a===h && b===-h?'tangent':'crossing'
      assert.deepEqual(classifyContact([1,-h,a,-1,-h],[1,h,b,-1,h],p),
        {kind,interior:[true,true]})
    }
  }
})

test('a single escaping corner defeats the grid even when every single-arc move still hits',()=>{
  // With the lower chord reversed, both bulges are negative. Moving its
  // height down one step changes the tip comparison to a-1 >= lo-b.
  // Only (lo,lo) fails. Adding the chord offsets in binary64 hides the gap.
  const base={points:[[-1,-1],[1,-1],[1,lo],[-1,lo]],bulges:[-1,-1]}
  const misses=[]
  for (const a of [lo,1,hi]) for (const b of [lo,1,hi])
    if (a-1<lo-b) misses.push([-a,-b])
  assert.deepEqual(misses,[[-lo,-lo]])
  assert.equal(contactGrid(separate,base,pair),null)
  const touching={...base,points:[[-1,-lo],[1,-lo],[1,lo],[-1,lo]]}
  const rows=fullGrid(touching,[-lo,-1,-hi],[-lo,-1,-hi])
  assert.throws(()=>verifyContactGrid(separate,base,pair,rows))
})

test('the apex on a vertical line witnesses exactly two finite choices at either bulge limit',()=>{
  // From (1,0) to (-1,0) the unique point of the arc on x=0 is (0,k).
  for (const s of [-1,1]) for (const [k,other,e] of [[tiny,2*tiny,-1074],[max,max-gap,971]]) {
    const base={points:[[1,0],[-1,0],[0,0],[0,s*max]],bulges:[s*k,0]}
    fullGrid(base,[s*k,s*other],[0])
    const rows=[k,other].map(b=>({bulges:[s*b,0],point:{
      ...point(0,s*b/2**e),exponent:e,
    }}))
    assert.equal(verifyContactGrid(separate,base,pair,rows),true)
    // Both shorter probes hit the baseline apex only. At MIN stop there,
    // at MAX use the tangent beyond the reach of the smaller arc.
    const probe=k===tiny?[[0,0],[0,s*k]]:[[-1,s*k],[1,s*k]]
    const limited={...base,points:[[1,0],[-1,0],...probe]}
    assert.equal(contactGrid(separate,limited,pair),null)
    assert.throws(()=>verifyContactGrid(separate,limited,pair,rows))
  }
})

test('a shared vertex alone is legal while second hits and endpoint-to-interior contacts count',()=>{
  const shared={edges:[{from:0,to:1},{from:0,to:2}]}
  const base={points:[[1,0],[-1,0],[-1,2]],bulges:[1,0]}
  const rows=fullGrid(base,[lo,1,hi],[0],shared)
  // The line x+y=1 meets the semicircle at (1,0) and (0,1).
  const endpoint={...point(1,0),exponent:0}
  const bad=rows.map(row=>({...row,point:endpoint}))
  assert.throws(()=>verifyContactGrid(shared,base,pair,bad),/endpoints/)
  const onlyTip={...base,points:[[1,0],[-1,0],[2,0]]}
  assert.equal(contactGrid(shared,onlyTip,pair),null)
  fullGrid({points:[[-1,0],[1,0],[0,0],[0,1]],bulges:[0,0]},[0],[0])
  fullGrid({points:[[-1,0],[1,0],[0,-1],[0,1]],bulges:[0,0]},[0],[0])
})

test('one adjacent pair with coincident circles prevents a complete contact proof',()=>{
  // The lower unit semicircle contains the second arc's start. Its other
  // endpoint lies on the same circle, so changing hi to 1 merges supports.
  const base={points:[[-1,0],[1,0],[0,-1],[0,1]],bulges:[1,hi]}
  const p={...point(0,-1),exponent:0}
  const lower=[-1,0,1,1,0],right=k=>[0,-1,k,0,1]
  assert.deepEqual(classifyContact(lower,right(hi),p),{kind:'crossing',interior:[true,false]})
  assert.throws(()=>classifyContact(lower,right(1),p),/coincident/)
  assert.equal(contactGrid(separate,base,pair),null)
})

test('overlapping supports and hits outside the selected spans cannot prove a grid',()=>{
  const origin={...point(0,0),exponent:0}
  for (const [points,bulges,p] of [
    [[[-2,0],[2,0],[-1,0],[1,0]],[0,0],origin],
    [[[-2,0],[2,0],[0,1],[0,2]],[0,0],origin],
    [[[1,0],[-1,0],[0,-2],[0,0]],[1,0],{...point(0,-1),exponent:0}],
  ]) {
    const base={points,bulges}
    assert.equal(contactGrid(separate,base,pair),null)
    const rows=(bulges[0]?[1,lo,hi]:[0]).map(k=>({bulges:[k,0],point:p}))
    assert.throws(()=>verifyContactGrid(separate,base,pair,rows),/coincident|outside/)
  }
})

test('replay checks row coverage even when every arc passes through the supplied point',()=>{
  // (1,0) is an arc endpoint strictly inside the line for every nonzero k.
  const base={points:[[1,0],[-1,0],[0,0],[2,0]],bulges:[1,0]}
  const rows=fullGrid(base,[lo,1,hi],[0])
  const p={...point(1,0),exponent:0}
  const replay=proof=>verifyContactGrid(separate,base,pair,proof)
  const row=bulges=>({bulges,point:p})
  const first=[row([lo,0]),row([1,0])]
  assert.equal(replay([...first,row([hi,0])]),true)
  for (const bad of [null,first,[...rows,rows[0]],[...first,row([1,0])]])
    assert.throws(()=>replay(bad))
  for (const bad of [row([hi]),row([hi,0,0]),row([hi,tiny]),row([-hi,0]),row([0,0]),
    row([1+2**-51,0]),{...row([hi,0]),extra:1},{bulges:[hi,0]},
    {bulges:[hi,0],point:{...p,w:'0'}},{bulges:[hi,0],point:{...p,x:'-1'}}])
    assert.throws(()=>replay([...first,bad]))
})

test('recovery replays either analytic secant root for each neighboring bulge and rejects a borrowed root',()=>{
  // At x=1.5 the spacing is four units. The radius-six disk misses y=7,
  // but its diameter tips tie outward to +/-8 on nearest-even rounding.
  const unit=2**-54,C=3n<<53n
  const disk={center:[1.5,0,0],radius:6*unit,clockwise:false}
  const line=[1.5-4*unit,7*unit,0,1.5+4*unit,7*unit]
  const raw=[disk,line]
  const arc=half=>({from:half,to:1-half,uses:[{source:0,half,reverse:false}]})
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:-54,
    sources:[disk,{start:[line[0],line[1],0],end:[line[3],line[4],0],bulge:0}],
    points:[point(C-6n,0),point(C+6n,0),point(C-4n,7),point(C+4n,7)],
    edges:[arc(0),arc(1),{from:2,to:3,uses:[{source:1,reverse:false}]}],
    walks:[[0,2],[1,3],[4,5]],faces:[{shell:null,holes:[1,2]},{shell:0,holes:[]}]}
  const proof=auditRecovery(raw,graph)
  assert.equal(proof.result.fixed,'no adjacent')
  assert.deepEqual(replayRecovery(raw,graph,structuredClone(proof)),proof)

  // The poles are 8k and -8/k. At height 7 the horizontal offset
  // satisfies X²=(8k-7)(8/k+7), strictly between 0 and 16.
  function root(k,side) {
    const d=1n<<53n,n=BigInt(k*2**53),w=n*d
    const r=(8n*n-7n*d)*(8n*d+7n*n)*w
    assert.ok(0n<r && r<16n*w*w)
    return {...point(C*w,7n*w),u:String(side),r:String(r),w:String(w),exponent:-54}
  }
  const edges=[2,1],upper=[1.5+8*unit,0,1,1.5-8*unit,0]
  for (const side of [-1,1]) {
    const witness={...proof.witness,edges,atoms:[line,upper],point:root(1,side)}
    const rows=[hi,lo,1].map(k=>({bulges:[0,k],point:root(k,-side)}))
    const block={kind:'adjacent contacts',edges,rows}
    const alternate={...proof,witness,block}
    assert.deepEqual(replayRecovery(raw,graph,alternate),alternate)
    rows[0].point=rows[1].point
    assert.throws(()=>replayRecovery(raw,graph,alternate),/off contact support/)
  }
})
