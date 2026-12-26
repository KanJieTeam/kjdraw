import assert from 'node:assert/strict'
import test from 'node:test'
import {certifyAngle} from './algebraic-audit-angle.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'

const turn=2*Math.PI
const point=(x,y,w=1n,u=0n,v=0n,r=0n)=>({x,y,w,u,v,r})
const unit=(angle,p,bits=96,exact=false)=>certifyAngle(angle,0n,0n,1n,p,bits,exact)
const abs=x=>x<0n?-x:x

// Check the integer brackets themselves. No floating-point trig or SDK predicates.
function sqrtFloor(n) {
  let x=1n<<BigInt(Math.ceil(n.toString(2).length/2))
  while (x*x>n) x=(x+n/x)/2n
  assert.ok(x*x<=n && n<(x+1n)**2n)
  return x
}

// For pi/8, 4 cos² = 2 + sqrt(2), 4 sin² = 2 - sqrt(2).
// Subtract the ceiling in the second expression to get both floors exactly.
function sixteenth(w) {
  const a=sqrtFloor(2n*w**4n)
  return [sqrtFloor(2n*w*w+a)/2n,sqrtFloor(2n*w*w-a-1n)/2n]
}

// The reference coordinates are within two units of 1/w. Enclose the
// entire reference box in the reported Euclidean disk, in integer units.
function checkDisk(disk,precision,x,y,w) {
  assert.equal(disk.precision,precision)
  assert.equal(disk.radius,10)
  assert.equal(typeof disk.cos,'string')
  assert.equal(typeof disk.sin,'string')
  const step=w>>BigInt(precision)
  assert.ok(step>0n && (step<<BigInt(precision))===w)
  const dx=abs(BigInt(disk.cos)*step-x)+2n, dy=abs(BigInt(disk.sin)*step-y)+2n
  assert.ok(dx*dx+dy*dy<=(BigInt(disk.radius)*step)**2n)
}

// Rational unit-circle point at twice the arctangent of k/q.
const tip=(k,q)=>point(q*q-k*k,2n*k*q,q*q+k*k)
const W=1n<<512n, [C,S]=sixteenth(W)
const base=tip(S,W+C)
const cx=11n,cy=-13n,R=7n
const placed=({x,y,w})=>point(cx*w+R*x,cy*w+R*y,w)

test('all exact octants survive translation, equivalent radicals and wrapped phases',()=>{
  const axes=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]]
  const fractions=['0/1','1/8','1/4','3/8','1/2','5/8','3/4','7/8']
  for (const [i,[dx,dy]] of axes.entries()) {
    const x=R*BigInt(dx),y=R*BigInt(dy)
    const p=i%2 ? point(4n*cx,4n*cy,4n,x,y,8n) : point(3n*(cx+x),3n*(cy+y),3n)
    const angle=(i-8)*(turn/8)
    const certify=q=>certifyAngle(angle,cx,cy,R,q,96,true)
    const {compareX,evidence}=certify(p)
    assert.deepEqual(evidence,{turn:fractions[i].split('/'),bits:96,exact:true,octant:i})
    const h=1n<<1100n
    const tie=i%2 ? point(2n*h*cx,0n,2n*h,h*x,0n,2n) : point(h*(cx+x),0n,h)
    assert.equal(compareX(tie),0)
    assert.equal(compareX({...tie,x:tie.x-1n}),1)
    assert.equal(compareX({...tie,x:tie.x+1n}),-1)
    for (const key of ['x','y'])
      assert.throws(()=>certify({...p,[key]:p[key]+1n}),/incorrect octant coordinates/)
  }
  for (const a of [-0,turn,turn*2**1021])
    assert.equal(unit(a,point(1n,0n),6144,true).evidence.octant,0)
})

test('signed sixteenths enclose both coordinates in every quadrant',()=>{
  const refs=[[C,S],[S,C],[-S,C],[-C,S]]
  for (const [i,[x,y]] of refs.entries()) for (const sign of [1,-1]) {
    const j=sign*(2*i+1), v=BigInt(sign)*y
    const {evidence}=unit(j*(turn/16),tip(v,W+x))
    assert.deepEqual(evidence.turn,[String((j+16)%16),'16'])
    assert.equal(evidence.exact,false)
    checkDisk(evidence.disk,120,x,v,W)
  }
})

test('higher endpoint precisions tighten the disk and reject a coarser proxy',()=>{
  for (const bits of [96,192,384,768,1536]) {
    const w=1n<<BigInt(bits+64),[x,y]=sixteenth(w)
    const {evidence}=unit(turn/16,tip(y,w+x),bits)
    assert.equal(evidence.bits,bits)
    checkDisk(evidence.disk,bits+24,x,y,w)
  }
  const coarse=tip(S+(W>>96n),W+C)
  unit(turn/16,coarse)
  assert.throws(()=>unit(turn/16,coarse,192),/angular proxy error/)
})

// Rotate the proxy by a second rational rotation. The chord is exactly
// 2k/sqrt(q²+k²). The original projection error is below 8/W.
const boundary=1n<<67n
function shifted(k) {
  const {x,y,w}=tip(k,1n<<161n) // 2k/q = 8 * 2^-96 at the boundary
  return point(base.x*x-base.y*y,base.x*y+base.y*x,base.w*w)
}

// All the shifted points are on the circle and inside the coordinate box.
// C,S are floors. Add one grid unit for an upper distance bound or
// subtract one for a lower bound, then compare squared Euclidean distances.
function checkShift(p,inside) {
  assert.equal(p.x*p.x+p.y*p.y,p.w*p.w)
  const dx=abs(W*p.x-C*p.w),dy=abs(W*p.y-S*p.w),limit=(W>>93n)*p.w
  assert.ok(dx>p.w && dy>p.w && dx+p.w<limit && dy+p.w<limit)
  const margin=inside?p.w:-p.w
  const d2=(dx+margin)**2n+(dy+margin)**2n
  assert.ok(inside ? d2<limit*limit : d2>limit*limit)
}

test('the strict chord bound refines on both sides of the uncertainty band',()=>{
  // One step either side changes the chord by about 2^-160. At k itself
  // the denominator shortens the chord by about 2^-282, still inside.
  for (const [k,precision] of [[boundary-1n,240],[boundary,480]]) {
    const p=shifted(k)
    checkShift(p,true)
    checkDisk(unit(turn/16,p).evidence.disk,precision,C,S,W)
  }
  const outside=shifted(boundary+1n)
  checkShift(outside,false)
  assert.throws(()=>unit(turn/16,outside),/angular proxy error/)
})

test('successively closer quadratic cuts refine x order independently of the proxy disk',()=>{
  // Rotate a little farther into the first quadrant. The proxy lies to
  // the left of both cuts, but the true endpoint lies between them.
  const proxy=shifted(boundary/2n)
  const {compareX,evidence}=unit(turn/16,proxy)
  assert.equal(compareX(proxy),1)
  assert.equal(compareX(point(1n,0n)),-1)
  assert.equal(evidence.orderDisk,undefined)
  for (const bits of [160n,320n]) {
    // floor(2^bits cos(pi/8)) +/- sqrt(2) strictly brackets the scaled cosine.
    const x=C>>(512n-bits),w=1n<<bits
    assert.equal(compareX(point(x,0n,w,-1n,0n,2n)),1)
    assert.equal(compareX(point(x,0n,w,1n,0n,2n)),-1)
    checkDisk(evidence.orderDisk,bits===160n?240:480,C,S,W)
    checkDisk(evidence.disk,120,C,S,W)
  }
  assert.deepEqual(JSON.parse(JSON.stringify(evidence)),evidence)
})

test('fifths and tenths have exact x ties even though the endpoint is inexact',()=>{
  // For each vertex of the upper half-decagon, 4 cos = a + b sqrt(5)
  // and 4 sin = sqrt(10 - 2ab sqrt(5)). Reflect for the lower half.
  const root=sqrtFloor(5n*W**4n)
  const vertices=[[1n,1n],[-1n,1n],[1n,-1n],[-1n,-1n]]
  for (const [i,[a,b]] of vertices.entries()) for (const sign of [1,-1]) {
    const j=sign*(i+1),n=j<0?10+j:j
    const x=(a*W+b*(root/W))/4n
    const y=BigInt(sign)*sqrtFloor(10n*W*W-2n*a*b*root)/4n
    const p=placed(tip(y,W+x))
    // 2^1023 mod 5 = 3. Include a phase whose integer part dwarfs its remainder.
    const angle=j===-4 ? (turn/5)*2**1023 : j*(turn/10)
    const {compareX,evidence}=certifyAngle(angle,cx,cy,R,p,96,false)
    assert.deepEqual(evidence.turn,n%2?[String(n),'10']:[String(n/2),'5'])
    checkDisk(evidence.disk,120,x,y,W)
    // Rewrite sqrt(5) as sqrt(45)/3. Both neighbours round to the same double.
    const h=1n<<1100n,w=12n*h
    const cut=delta=>point(cx*w+3n*h*R*a+delta,0n,w,h*R*b,0n,45n)
    assert.equal(compareX(cut(0n)),0)
    assert.equal(compareX(cut(-1n)),1)
    assert.equal(compareX(cut(1n)),-1)
    assert.equal(evidence.orderDisk,undefined)
  }
})

test('subnormal turns stay on opposite sides of zero and square radicals cancel',()=>{
  // The binary64 turn is 884279719003555 * 2^-47.
  const d=884279719003555n<<1027n
  for (const sign of [1,-1]) {
    const p=tip(BigInt(sign),1n<<1075n)
    const root=p.w,r=root*root
    const proxy=point(p.x-root,p.y+root,p.w,1n,-1n,r)
    const {evidence}=unit(sign*Number.MIN_VALUE,proxy)
    assert.deepEqual(evidence.turn,[String(sign>0?1n:d-1n),String(d)])
    checkDisk(evidence.disk,120,W,0n,W)
    assert.throws(()=>unit(sign*Number.MIN_VALUE,{...proxy,v:0n}),/angular proxy error/)
    assert.throws(()=>unit(sign*Number.MIN_VALUE,{...proxy,r:r+1n}),/irrational angular proxy/)
  }
})

test('invalid precision, circle, point and octant claims fail explicitly',()=>{
  for (const a of [NaN,Infinity,-Infinity,'0'])
    assert.throws(()=>unit(a,base),/invalid angle or circle bound/)
  for (const bits of [0,95,96.5,128,6145,12288,'96'])
    assert.throws(()=>unit(turn/16,base,bits),/invalid angle or circle bound/)
  for (const circle of [[0,0n,1n],[0n,0,1n],[0n,0n,1],[0n,0n,0n],[0n,0n,-1n]])
    assert.throws(()=>certifyAngle(turn/16,...circle,base,96,false),/invalid angle or circle bound/)
  const {compareX}=unit(turn/16,base)
  for (const p of [null,{...base,x:0},{...base,w:0n},{...base,w:-1n},{...base,r:-1n}]) {
    assert.throws(()=>unit(turn/16,p),/invalid algebraic point/)
    assert.throws(()=>compareX(p),/invalid algebraic point/)
  }
  assert.throws(()=>unit(0,point(1n,0n)),/incorrect octant exactness/)
  assert.throws(()=>unit(turn/16,base,96,true),/incorrect octant exactness/)
})

// Hand-built upper arc, or its claimed collapse to a single vertex.
function auditArc(startAngle,endAngle,startExact,endExact,tips) {
  const raw=[{center:[Number(cx),Number(cy),0],radius:Number(R),clockwise:false,startAngle,endAngle}]
  const points=tips.map(p=>Object.fromEntries(Object.entries(placed(p)).map(([k,v])=>[k,String(v)])))
  const end=points.length-1
  const g={schema:'kjdraw.algebraic-network.v1',exponent:0,sources:structuredClone(raw),points,
    angleBounds:[{source:0,bits:96,start:0,end,startExact,endExact}],
    edges:end?[{from:0,to:1,uses:[{source:0,half:1,reverse:false}]}]:[],
    walks:end?[[0,1]]:[],faces:[{shell:null,holes:end?[0]:[]}]}
  return auditNetwork(raw,g)
}

test('an on-circle tip inside both coordinate bounds can still miss the error disk',()=>{
  const audit=p=>auditArc(0,turn/16,true,false,[point(1n,0n),p])
  const report=audit(shifted(boundary-1n))
  checkDisk(report.angles[1].evidence.disk,240,C,S,W)
  assert.deepEqual(report.displacement.unionUpper,{mantissa:'7',exponent:-93})
  const p=shifted(boundary*17n/16n)
  checkShift(p,false)
  assert.throws(()=>audit(p),/angular proxy error/)
  assert.throws(()=>audit({...base,y:-base.y}),/wrong angular half/)
  assert.throws(()=>audit({...base,x:base.x+1n}),/wrong angular half/)
})

test('a full turn and distinct tiny phases sharing a proxy both give degenerate arcs',()=>{
  assert.throws(()=>auditArc(0,turn,true,true,[point(1n,0n)]),/zero angular span/)
  const p=tip(1n,1n<<161n)
  for (const angle of [2**-160,2**-159]) unit(angle,p)
  assert.throws(()=>auditArc(2**-160,2**-159,false,false,[p]),/zero angular span/)
})

// Opt in with KJDRAW_SLOW_ANGLE_AUDIT=1. The full 24576-bit rotation
// takes tens of seconds. Use the same proof to exercise both sides of the cap.
test('maximum precision separates a nearby cut, then refuses an unresolved one',
  {skip:process.env.KJDRAW_SLOW_ANGLE_AUDIT!=='1'},()=>{
    const w=1n<<24640n,[x,y]=sixteenth(w)
    for (const bits of [3072,6144]) {
      const {evidence}=unit(turn/16,tip(y,w+x),bits)
      checkDisk(evidence.disk,bits+24,x,y,w)
    }
    const {compareX,evidence}=unit(turn/16,base)
    assert.equal(compareX(point(x+(w>>20000n),0n,w)),-1)
    checkDisk(evidence.orderDisk,24576,x,y,w)
    assert.throws(()=>compareX(point(x,0n,w)),/angular separation budget exhausted/)
  })
