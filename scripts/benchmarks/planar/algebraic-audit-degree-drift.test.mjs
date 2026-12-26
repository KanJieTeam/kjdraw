import assert from 'node:assert/strict'
import test from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {replayRecord} from './algebraic-audit-replay.mjs'

const angle=69*Math.PI/180
const S=10n**50n, pi=314159265358979323846264338327950288419716939937510n // floor(pi*S)
const error=1000n
const abs=x=>x<0n?-x:x
const point=(x,y,w=1n,v=0n,r=0n)=>({
  x:String(x),y:String(y),w:String(w),u:'0',v:String(v),r:String(r),
})

// Independent Taylor bounds for these two first-quadrant turns. The argument
// loses <2 units of 1/S. Each term ratio is <1, so 25 successive truncations
// cost at most 1+...+25 units in the sum. The tail is <2^51/51! <1/S.
function reference(n,d) {
  const a=2n*pi*n/d
  assert.ok(n>0n && 4n*n<d && a*a<2n*S*S)
  function series(first) {
    let term=first?a:S, sum=term
    for (let k=first+2n;k<=50n;k+=2n) {
      term=-term*a*a/(S*S*k*(k-1n))
      sum+=term
    }
    return sum
  }
  const cos=series(0n),sin=series(1n)
  // tan(a/2) = sin(a)/(1+cos(a)) gives an exactly on-circle rational tip.
  const q=S+cos, x=q*q-sin*sin, y=2n*q*sin, w=q*q+sin*sin
  assert.equal(x*x+y*y,w*w)
  const ref={turn:[String(n),String(d)],cos,sin,tip:point(x,y,w)}
  checkDisk(ref,x,y,w,1n,1n<<93n)
  return ref
}

// Enclose all four corners of the reference box in a disk of radius r/t.
function checkDisk(ref,x,y,w,r,t) {
  const dx=abs(x*S-ref.cos*w)+error*w,dy=abs(y*S-ref.sin*w)+error*w
  assert.ok((dx*dx+dy*dy)*t*t<(r*S*w)**2n)
}

const degree=reference(23n,120n)
// Both binary64 values become integers exactly at this common scale.
const numerator=BigInt(angle*2**52),denominator=BigInt(2*Math.PI*2**52)
const radian=reference(numerator,denominator)

// All arcs lie above the x axis. The clockwise traversal labels this half 0.
const arcEdge=(from,to,half=1)=>({from,to,uses:[{source:0,half,reverse:false}]})
const lineEdge=(from,to)=>({from,to,uses:[{source:1,reverse:false}]})
function arc(fields,start,end) {
  const raw=[{center:[0,0,0],radius:1,clockwise:false,startAngle:0,endAngle:angle,...fields}]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources:structuredClone(raw),
    angleBounds:[{source:0,start:0,end:1,bits:96,startExact:raw[0].startAngle===0,endExact:false}],
    points:[start,end],edges:[arcEdge(0,1,raw[0].clockwise?0:1)],
    walks:[[0,1]],faces:[{shell:null,holes:[0]}]}
  return {raw,graph}
}
const fromZero=ref=>arc(ref===degree?{endAngleDegrees:69}:{},point(1,0),ref.tip)

function checkEvidence(evidence,ref) {
  assert.deepEqual(evidence.turn,ref.turn)
  assert.equal(evidence.degrees,ref===degree?69:undefined)
  assert.equal(evidence.exact,false)
  assert.equal(evidence.bits,96)
  const {cos,sin,precision,radius}=evidence.disk
  assert.equal(precision,120)
  assert.equal(radius,10)
  const w=1n<<BigInt(precision)
  checkDisk(ref,BigInt(cos),BigInt(sin),w,BigInt(radius),w)
}

test('69 degrees and its legacy radian value require different on-circle proxies',()=>{
  assert.equal(120n*numerator-23n*denominator,-40n)
  for (const [ref,other] of [[degree,radian],[radian,degree]]) {
    const {raw,graph}=fromZero(ref)
    checkEvidence(auditNetwork(raw,graph).angles[1].evidence,ref)
    // Even the x distance to the nearest side of the box exceeds 8 * 2^-96.
    const x=BigInt(other.tip.x),w=BigInt(other.tip.w)
    assert.ok((abs(x*S-ref.cos*w)-error*w)*(1n<<93n)>S*w)
    graph.points[1]=other.tip
    assert.throws(()=>auditNetwork(raw,graph),/angular proxy error/)
  }
})

test('identical radian fields delimit a nonzero mixed-unit arc in either direction',()=>{
  for (const clockwise of [false,true]) {
    const field=clockwise?'startAngle':'endAngle'
    const [a,b]=clockwise?[degree,radian]:[radian,degree]
    const {raw,graph}=arc({startAngle:angle,clockwise,[field+'Degrees']:69},a.tip,b.tip)
    const {angles}=auditNetwork(raw,graph)
    checkEvidence(angles[0].evidence,a)
    checkEvidence(angles[1].evidence,b)
    raw[0][field]=69/180*Math.PI
    assert.equal(raw[0][field]-angle,2**-52)
    graph.sources=structuredClone(raw)
    assert.throws(()=>auditNetwork(raw,graph),/degree\/radian mismatch/)
  }
})

test('a vertical segment between the two cosines cuts only the degree arc',()=>{
  const X=6455783056134973n,D=1n<<54n,x=Number(X)/Number(D)
  assert.ok((degree.cos+error)*D<X*S && X*S<(radian.cos-error)*D)
  for (const ref of [radian,degree]) {
    const {raw,graph}=fromZero(ref)
    raw.push([x,0,0,x,1])
    graph.sources.push({start:[x,0,0],end:[x,1,0],bulge:0})
    graph.points.push(point(X,0,D),point(X,D,D))
    graph.edges.push(lineEdge(2,3))
    graph.walks.push([2,3])
    graph.faces[0].holes.push(1)
    if (ref===radian) {
      assert.equal(auditNetwork(raw,graph).contacts,0)
      continue
    }
    assert.throws(()=>auditNetwork(raw,graph),/missing cross-support contact/)
    graph.points.push(point(X,0,D,1n,D*D-X*X))
    graph.edges=[arcEdge(0,4),arcEdge(4,1),lineEdge(2,4),lineEdge(4,3)]
    graph.walks=[[0,5,4,2,3,6,7,1]]
    graph.faces[0].holes=[0]
    const report=auditNetwork(raw,graph)
    assert.equal(report.contacts,1)
    assert.equal(report.tangencies,0)
  }
})

test('JSON replay rejects evidence transplanted between the two 69 degree interpretations',()=>{
  const rows=[degree,radian].map(ref=>{
    const {raw,graph}=fromZero(ref)
    const evidence=auditNetwork(raw,graph)
    const row=JSON.parse(JSON.stringify({raw,graph,evidence}))
    checkEvidence(replayRecord(row).angles[1].evidence,ref)
    return row
  })
  for (const [row,other] of [rows,rows.toReversed()]) {
    for (const key of ['turn','disk','degrees']) {
      const bad=structuredClone(row)
      const target=bad.evidence.angles[1].evidence,source=other.evidence.angles[1].evidence
      if (Object.hasOwn(source,key)) target[key]=source[key]
      else delete target[key]
      assert.throws(()=>replayRecord(bad),/evidence mismatch/)
    }
  }
})
