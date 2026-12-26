import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditRounding} from './algebraic-audit-round.mjs'
import {repairSystem,solveSystem} from './algebraic-audit-repair-system.mjs'
import {verifySystem} from './algebraic-audit-repair-system-proof.mjs'

function neighbors(k) {
  const number=new Float64Array([k]),bits=new BigUint64Array(number.buffer)
  const center=bits[0],options=[]
  for (const delta of [-1n,0n,1n]) {
    bits[0]=center+delta
    if (Number.isFinite(number[0]) && Math.sign(number[0])===Math.sign(k)) options.push(number[0])
  }
  return options
}

function fraction(x) {
  let d=1n
  while (!Number.isInteger(x)) {
    x*=2
    d<<=1n
  }
  return [BigInt(x),d]
}

// Invert the circle about the outgoing endpoint. The inverted chord tip
// and arc midpoint lie on a line parallel to the tangent, in that order.
// For chord D and midpoint M the ray is M/|M|² - D/|D|².
function ray([ax,ay],[bx,by],k) {
  // Each coordinate difference here is a small integer or a subnormal.
  const [u,a]=fraction(bx-ax),[v,b]=fraction(by-ay),[p,q]=fraction(k)
  const x=u*b,y=v*a
  const mx=q*x+p*y,my=q*y-p*x // 2q M
  const s=2n*q*(x*x+y*y),t=mx*mx+my*my
  return [s*mx-t*x,s*my-t*y]
}

function preserves(edges,points,values,pairs) {
  function outgoing(h) {
    const e=h>>1,{from,to}=edges[e]
    return h&1?ray(points[to],points[from],-values[e]):ray(points[from],points[to],values[e])
  }
  return pairs.every(([h,j,sense])=>{
    const [x,y]=outgoing(h),[u,v]=outgoing(j)
    return x*v===y*u && BigInt(sense)*(x*u+y*v)>0n
  })
}

const point=(x,y,w=1n)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})

// The fixtures specify all incident pairs and their senses in source order.
// Reverse storage independently for each edge, including its walk entries.
function check({raw,points,starts,exact,walk,pairs,magnitudes},mask,status,count) {
  const flip=h=>h^((mask>>(h>>1))&1)
  const angleBounds=starts.map((start,source)=>({source,start,end:source+1,bits:96,
    startExact:true,endExact:exact[source]}))
  const edges=angleBounds.map(({source,start,end})=>{
    const reverse=!!(flip(2*source)&1),half=Number(raw[source].startAngle===0)
    return {from:reverse?end:start,to:reverse?start:end,uses:[{source,reverse,half}]}
  })
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources:raw,points,angleBounds,
    edges,walks:[walk.map(flip)],faces:[{shell:null,holes:[0]}]}
  const {projection,tangents}=auditRounding(raw,graph)
  const {bulges}=projection
  assert.deepEqual(bulges,magnitudes.map((k,i)=>raw[i].clockwise===edges[i].uses[0].reverse?k:-k))
  assert.equal(tangents.counts.incidentPairs,pairs.length)
  const required=pairs.map(([h,j,sense])=>[flip(h),flip(j),sense])
  for (const [h,j,sense] of required)
    assert.equal(tangents.labels.before[h],sense*tangents.labels.before[j])

  const valid=values=>preserves(edges,projection.points,values,required)
  const [first,second,third]=bulges.map(neighbors),solutions=[]
  for (const a of first) for (const b of second) for (const c of third)
    if (valid([a,b,c])) solutions.push([a,b,c])
  assert.equal(solutions.length,count)
  assert.equal(valid(bulges),status==='unchanged')

  const system=repairSystem(graph,projection,tangents.labels)
  const records=JSON.parse(JSON.stringify(solveSystem(system)))
  const result=verifySystem(system,records)
  assert.equal(['adjacent','unchanged'].includes(result.status),solutions.length>0)
  assert.equal(result.status,status)
  if (status==='unresolved') assert.ok(valid(bulges.map(Math.sign))) // all semicircles work
  if (status==='impossible' || status==='unresolved') return assert.equal(result.changes,null)
  const repaired=bulges.slice()
  for (const {edge,bulge} of result.changes) {
    assert.ok(Number.isFinite(bulge))
    assert.equal(Math.sign(bulge),Math.sign(bulges[edge]))
    repaired[edge]=bulge
  }
  assert.ok(valid(repaired))
  assert.equal(solutions.some(row=>row.every((k,i)=>k===repaired[i])),status!=='wider')
  return repaired.map(Math.abs)
}

// Leave (0,32) heading north. Use tan((pi-sweep)/2) = 1/q as a rational
// proxy. The tip rounds to (2x,32) and the magnitude two steps below 1.
function almostHalf(x) {
  const q=1n<<52n,w=q*q+1n,radius=Math.abs(x),clockwise=x>0
  const arc={center:[x,32,0],radius,clockwise,startAngle:clockwise?Math.PI:0,
    endAngle:clockwise?2**-51:Math.PI-2**-51}
  return {arc,tip:point(2n*BigInt(x)*q*q,32n*w+2n*BigInt(radius)*q,w)}
}

function chain(upper,quarter=false) {
  const first=almostHalf(-1)
  const tip=quarter?point(-1,33):first.tip
  const raw=[
    quarter?{...first.arc,endAngle:Math.PI/2}:first.arc,
    {center:[2,32,0],radius:2,clockwise:false,startAngle:Math.PI,endAngle:0},
    {center:[7,32,0],radius:3,clockwise:upper,startAngle:Math.PI,endAngle:0},
  ]
  return {raw,points:[point(0,32),tip,point(4,32),point(10,32)],starts:[0,0,2],
    exact:[quarter,true,true],walk:[0,1,2,4,5,3],pairs:[[0,2,-1],[3,4,upper?-1:1]],
    magnitudes:[quarter?0.41421356237309503:1-2**-52,1,1]}
}

test('a unique one-step repair propagates through the intact end of the middle arc',()=>{
  for (let mask=0;mask<8;mask++) {
    const repaired=check(chain(true),mask,'adjacent',1)
    assert.deepEqual(repaired,Array(3).fill(1-2**-53))
  }
})

test('the same first join needs a wider repair when the last two rays agree',()=>{
  // The last magnitudes must now be reciprocals. Matching the first join
  // locally at 1-2^-53 would require a non-dyadic third magnitude.
  for (let mask=0;mask<8;mask++) check(chain(false),mask,'wider',0)
})

test('a diagonal quarter chord against a diameter has no adjacent solution',()=>{
  check(chain(true,true),5,'impossible',0)
})

const northFan={starts:[0,0,0],exact:[false,false,false],walk:[0,1,2,3,4,5],
  pairs:[[0,2,1],[0,4,1],[2,4,1]]}

test('three nearly semicircular arcs admit a solution beyond every adjacent seed',()=>{
  // Opposite chords require reciprocal magnitudes. All adjacent magnitudes
  // are strictly below 1, but moving two steps to 1 restores all three rays.
  const arcs=[-1,-2,3].map(almostHalf)
  const raw=arcs.map(a=>a.arc),points=[point(0,32),...arcs.map(a=>a.tip)]
  check({...northFan,raw,points,magnitudes:Array(3).fill(1-2**-52)},2,'unresolved',0)
})

function fan(steps) {
  // Three nested circles leave (1,0) heading north. Rational half-angle
  // parameters n/2^1073 put the projected tips on the same vertical line.
  const q=1n<<1073n,points=[point(1,0)],min=Number.MIN_VALUE
  const raw=steps.map((n,i)=>{
    const r=BigInt(i+1),p=BigInt(n),w=q*q+p*p
    points.push(point(w-2n*r*p*p,2n*r*p*q,w))
    return {center:[-i,0,0],radius:i+1,clockwise:false,startAngle:0,endAngle:4*n*min}
  })
  return {...northFan,raw,points,magnitudes:steps.map(n=>n*min)}
}

test('both signs of the minimum subnormal have just one nonzero neighbor',()=>{
  for (const mask of [2,5]) {
    check(fan([1,1,1]),mask,'unchanged',2)
    check(fan([1,1,2]),mask,'adjacent',2)
    const repaired=check(fan([1,2,3]),mask,'adjacent',1)
    assert.deepEqual(repaired,Array(3).fill(2*Number.MIN_VALUE))
    check(fan([1,2,4]),mask,'wider',0)
  }
})
