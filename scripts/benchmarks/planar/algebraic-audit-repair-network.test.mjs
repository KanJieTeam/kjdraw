import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditRounding} from './algebraic-audit-round.mjs'
import {repairSystem} from './algebraic-audit-repair-system.mjs'
import {verifySystem} from './algebraic-audit-repair-system-proof.mjs'
import {auditRepair,replayRepair} from './algebraic-audit-repair.mjs'

const point=(x,y,w=1)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
const source=row=>Array.isArray(row)?
  {start:[row[0],row[1],0],end:[row[3],row[4],0],bulge:row[2]}:structuredClone(row)
const edge=(from,to,source,use)=>({from,to,uses:[{source,reverse:false,...use}]})
const quarter={center:[0,0,0],radius:1,clockwise:false,startAngle:0,endAngle:Math.PI/2}
const half={center:[2,0,0],radius:1,clockwise:false,startAngle:Math.PI,endAngle:0}
const k=3730904090310553/2**53
const copy=value=>JSON.parse(JSON.stringify(value))

// Each step supplies one source, its next vertex in storage order and its use.
function chain(exponent,start,steps) {
  const raw=steps.map(([row])=>row),points=[start],angleBounds=[]
  const edges=steps.map(([row,end,use],i)=>{
    points.push(end)
    if (!Array.isArray(row)) angleBounds.push({source:i,bits:96,startExact:true,endExact:true,
      start:use.reverse?i+1:i,end:use.reverse?i:i+1})
    return edge(i,i+1,i,use)
  })
  const walk=[...edges.map((_,i)=>2*i),...edges.map((_,i)=>2*i+1).reverse()]
  return {raw,graph:{schema:'kjdraw.algebraic-network.v1',exponent,sources:raw.map(source),
    points,edges,angleBounds,walks:[walk],faces:[{shell:null,holes:[0]}]}}
}

function check({raw,graph},status,changes,reasons={},otherCounts={}) {
  const original=structuredClone({raw,graph})
  const {projection,tangents:{labels}}=auditRounding(raw,graph)
  const system=repairSystem(graph,projection,labels)
  const proof=auditRepair(raw,graph)
  const counts={impossible:0,unresolved:0,wider:0,adjacent:0,...otherCounts}
  if (status!=='unchanged') counts[status]=1
  assert.deepEqual(proof.result,{status,counts,reasons,changes})
  if (changes===null) assert.equal(proof.embedding,null)
  else assert.equal(proof.embedding.status,'certified')
  function replay(submitted) {
    assert.deepEqual(verifySystem(system,copy(submitted.records)),submitted.result)
    assert.deepEqual(replayRepair(raw,graph,copy(submitted)),submitted)
  }
  replay(proof)
  assert.deepEqual({raw,graph},original)
  function reject(edit,pattern) {
    const bad=copy(proof)
    edit(bad)
    assert.throws(()=>replayRepair(raw,graph,bad),pattern)
  }
  return {projection,labels,proof,replay,reject}
}

// In local units the x step is four. The two contacts at 3 and 13
// project to 4 and 12. Both quarters are stored backwards.
const x=2**28,unit=2**-26,X=BigInt(x/unit)
const reversed={half:1,reverse:true}
function bridge(clockwise,tail=[]) {
  return chain(-26,point(X,3),[
    [{...quarter,center:[x,0,0],radius:3*unit},point(X+3n,0),reversed],
    [{...half,center:[x+8*unit,0,0],radius:5*unit,clockwise},point(X+13n,0),{half:0}],
    [{...quarter,center:[x+16*unit,0,0],radius:3*unit,startAngle:Math.PI/2,endAngle:Math.PI},
      point(X+16n,3),reversed],
    ...tail,
  ])
}

for (const clockwise of [false,true]) test('both ends of a semicircle force repairs, clockwise='+clockwise,()=>{
  const changes=[{edge:0,bulge:-0.5},{edge:2,bulge:-0.5}]
  const {projection,labels,proof,reject}=check(bridge(clockwise),'wider',changes)
  const seed=clockwise?-1:1
  assert.deepEqual(projection,{points:[[x,3*unit],[x+4*unit,0],[x+12*unit,0],[x+16*unit,3*unit]],
    bulges:[-k,seed,-k]})
  // Outgoing chords (-4,3) and (4,3) with turns +1/2 and -1/2
  // both give (0,25) after clearing denominators. The semicircle
  // leaves both tips south when CCW and north when CW.
  assert.deepEqual(labels.before,[1,2,-2*seed,4,-4*seed,6])
  assert.deepEqual(labels.after,[1,2,3,4,5,6])
  const [{seed:anchor,trials}]=proof.records
  assert.equal(anchor,1)
  assert.deepEqual(trials[0],{values:[seed,-0.5,-0.5],step:2,why:null})
  assert.deepEqual(trials.slice(1).map(t=>t.why.kind),['non-dyadic','non-dyadic'])
  reject(p=>p.records[0].trials.pop(),/incomplete repair trials/)
  reject(p=>p.records[0].trials[0].values[1]=0.5,/edge type or turn/)
  reject(p=>p.records[0].trials[0].values[2]=-k,/forced direction/)
  reject(p=>p.result.changes.pop(),/repair evidence/)
  reject(p=>p.embedding.extra.mantissa='0',/repair evidence/)
})

test('a second tangent component blocks partial changes in the same connected drawing',()=>{
  // The next quarter starts vertically, independent of the preceding
  // horizontal tangent. Its other end needs sqrt(2)-1 against the line.
  const last={...quarter,center:[x+20*unit,3*unit,0],radius:4*unit,startAngle:Math.PI/2,endAngle:Math.PI}
  const drawing=bridge(false,[
    [last,point(X+20n,7),reversed],
    [[x+20*unit,7*unit,0,x+24*unit,7*unit],point(X+24n,7)],
  ])
  const {proof,reject}=check(drawing,'impossible',null,{irrational:1},{wider:1})
  assert.deepEqual(proof.records.map(r=>r.seed),[1,4])
  reject(p=>p.records.reverse(),/wrong repair anchor/)
  reject(p=>p.records.pop(),/component count/)
})

for (const [j,status] of [[0n,'unchanged'],[1n,'adjacent'],[2n,'wider']])
  test('a fixed vertical tangent gives '+status+' for bulge 1 - '+j+' * 2^-53',()=>{
    // Rational tip at half-angle parameter j/d. Both coordinates
    // round to (1,8). The sweep bulge sqrt(1+(j/d)^2)-j/d rounds
    // to 1-j/d, but the vertical line requires exactly 1.
    const d=1n<<53n,w=d*d+j*j
    const tip=point(d*d-j*j,8n*w+2n*d*j,w)
    const arc={...quarter,center:[0,8,0],startAngle:Number(j)*2**-52,endAngle:Math.PI}
    const drawing=chain(0,tip,[[arc,point(-1,8),{half:1}],[[-1,8,0,-1,7],point(-1,7)]])
    drawing.graph.angleBounds[0].startExact=j===0n
    const {projection,proof,reject}=check(drawing,status,j?[{edge:0,bulge:1}]:[])
    assert.deepEqual(projection,{points:[[1,8],[-1,8],[-1,7]],bulges:[1-Number(j)*2**-53,0]})
    assert.deepEqual(proof.records,j?[{seed:1,trials:[{values:[0,1],step:1,why:null}]}]:[])
    assert.deepEqual(proof.embedding.extra,j?{mantissa:'1',exponent:j===1n?-53:-52}:
      {mantissa:'0',exponent:0})
    if (j) reject(p=>p.records[0].trials[0].values[0]=0.25,/edge type or turn/)
  })

test('a fixed line constrains the damaged join through the intact end of a semicircle',()=>{
  const steps=[[quarter,point(1,0),reversed],[half,point(3,0),{half:0}]]
  // Without a line the primitive chord lengths are sqrt(2) and 1.
  const free=check(chain(0,point(0,1),steps),'impossible',null,{'irrational chord ratio':1})
  assert.deepEqual(free.proof.records[0].proof,{kind:'irrational chord ratio',floor:'1'})
  // At (3,0) the vertical line fixes the semicircle at 1. Its other
  // end then forces the irrational quarter bulge at (1,0).
  const fixed=chain(0,point(0,1),[...steps,[[3,0,0,3,2],point(3,2)]])
  const {labels,proof,reject}=check(fixed,'impossible',null,{irrational:1})
  assert.deepEqual(labels.before,[1,2,-2,4,-4,6])
  assert.deepEqual(labels.after,[1,2,3,4,-4,6])
  assert.deepEqual(proof.records,[{seed:2,trials:[{values:[0,1],step:1,why:{kind:'irrational'}}]}])
  reject(p=>p.records=free.proof.records,/wrong repair anchor/)
})

test('consecutive quarters admit either actual parity witness on replay',()=>{
  // The positive magnitudes a,b would need (a+b)/(1-ab)=1.
  // Both are below one, so clearing reduced dyadic denominators
  // gives an even numerator and an odd denominator.
  const steps=[
    [quarter,point(0,1),{half:1}],
    [{...quarter,startAngle:Math.PI/2,endAngle:Math.PI},point(-1,0),{half:1}],
    [{...quarter,startAngle:Math.PI,endAngle:3*Math.PI/2},point(0,-1),{half:0}],
  ]
  for (const n of [2,3]) {
    const drawing=chain(0,point(1,0),steps.slice(0,n))
    const {proof,replay,reject}=check(drawing,'impossible',null,{'dyadic parity':1})
    assert.deepEqual(proof.records,[{seed:0,step:0,proof:{kind:'dyadic parity',u:'1',v:'1'}}])
    reject(p=>p.records[0].proof.v='2',/invalid half angle/)
    reject(p=>p.records[0].step=n-1,/invalid repair pair/)
    if (n===3) {
      const alternate=copy(proof)
      alternate.records[0].step=1
      replay(alternate)
    }
  }
})

test('three failed free seeds exclude only the adjacent neighborhood',()=>{
  // The projected outgoing chord (-20,21) has length 29. For a
  // vertical target it needs 20/(29+21)=2/5, outside binary64.
  const drawing=chain(-26,point(X,21),[
    [{...quarter,center:[x,0,0],radius:21*unit},point(X+21n,0),reversed],
    [{...half,center:[x+24*unit,0,0],radius:3*unit},point(X+27n,0),{half:0}],
  ])
  const {proof,reject}=check(drawing,'unresolved',null)
  const [{seed,trials}]=proof.records
  assert.equal(seed,1)
  assert.deepEqual(trials.map(t=>t.values),[[1],[1-2**-53],[1+2**-52]])
  assert.deepEqual(trials[0].why,{kind:'non-dyadic',numerator:'2',denominator:'5'})
  reject(p=>p.records[0].trials[1].why=p.records[0].trials[0].why,/tangent direction/)
  reject(p=>p.result.status='impossible',/repair evidence/)
})

test('the cut at (1,-1/3) breaks a straight continuation with no adjustable edge',()=>{
  const raw=[[1,-2,0,1,2],[0,0,0,3,-1]]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources:raw.map(source),
    points:[point(1,-2),point(1,2),point(0,0),point(3,-1),point(3,-1,3)],
    edges:[edge(0,4,0),edge(4,1,0),edge(2,4,1),edge(4,3,1)],
    walks:[[0,5,4,2,3,6,7,1]],faces:[{shell:null,holes:[0]}]}
  const {proof,labels,reject}=check({raw,graph},'impossible',null,{'fixed line':1})
  assert.deepEqual(labels.before,[1,2,-2,4,5,6,-6,8])
  assert.deepEqual(labels.after,[1,2,-2,4,5,6,7,8])
  assert.deepEqual(proof.records,[{seed:2,trials:[{values:[0],step:0,why:{kind:'fixed line'}}]}])
  reject(p=>p.records[0].trials[0].why.kind='cycle conflict',/false repair conflict/)
})
