import assert from 'node:assert/strict'
import {test} from 'node:test'
import {traceTrial,verifyTraceCover} from './algebraic-audit-sweep-trace-cover.mjs'
import {verifySeparation} from './algebraic-audit-sweep-hausdorff.mjs'
import {cutOrder,rootSign} from './algebraic-audit-sweep-nested.mjs'
import {segmentTrial,verifySegmentPieces} from './algebraic-audit-sweep-segment-cover.mjs'

const g={edges:[0,2,4].map(from=>({from,to:from+1}))}
const copy=x=>JSON.parse(JSON.stringify(x))
function radius(n,e) {
  const bit=n&-n
  return {mantissa:String(n/bit),exponent:e+bit.toString(2).length-1}
}

function images(y,e=0,reverse=false) {
  const tips=y?[[1,-1],[-1,1],[4,1],[2,-1]]:[[1,-1],[-1,1],[2,-1],[0,1]]
  const make=line=>({
    points:[...line,...tips].map(pt=>pt.map(x=>x*2**e)),
    bulges:[0,1,1],
  })
  const segment=[[1,y],[y?2.25:2.75,y]]
  return [make(reverse?segment.reverse():segment),make([tips[0],tips[0]])]
}

// At y=0 the two radius sqrt(2) circles centered at 0 and 1
// meet the limiting inner/outer bounds at x=sqrt(2)+1/2.
// At y=1 the centers are 0 and 3. The distances to the two arcs
// agree at x=3/2, giving sqrt(13)/2-sqrt(2). On each half the
// radius is monotone and both outermost tips have smaller error.
// For 0<=m/M<=1 two squarings give the integer comparison below.
function bracket(y,M) {
  if (!y) return [M/2n-1n,M/2n,M/2n+1n]
  let lo=0n,hi=M
  while (lo+1n<hi) {
    const m=(lo+hi)>>1n
    if ((5n*M*M-4n*m*m)**2n>=128n*m*m*M*M) lo=m
    else hi=m
  }
  return [lo,hi]
}

for (const y of [0,1]) test('irrational support, sharp '+(y?'quartic':'quadratic')+' join',()=>{
  for (const e of [-1072,-671,0,1021]) for (const reverse of [false,true]) {
    const pair=images(y,e,reverse)
    for (const side of [0,1]) {
      if (side) pair.reverse()
      for (const p of [100,500]) {
        const [m,...high]=bracket(y,1n<<BigInt(p)),low=radius(m,e-p)
        const miss=traceTrial(g,...pair,low)
        assert.equal(miss.status,'point')
        verifySeparation(g,...pair,copy(miss.witness),low)
        if (y) verifySeparation(g,...pair,{side,edge:0,numerator:reverse?1:-1,denominator:5},low)
        for (const n of high) {
          const out=traceTrial(g,...pair,radius(n,e-p))
          assert.equal(out.status,'covered')
          const record=copy(out.proof)
          verifyTraceCover(g,...pair,record)
          assert.ok(record.sides[side][0].pieces.some(p=>Array.isArray(p[2])))
          record.radius=low
          assert.throws(()=>verifyTraceCover(g,...pair,record),/unproved segment piece/)
        }
      }
    }
  }
})

test('both neighboring intervals constrain every coefficient of the exact join',()=>{
  const pair=images(0),proof=traceTrial(g,...pair,radius(1n,-1)).proof
  const corrupt=(edit,pattern)=>{
    const bad=copy(proof)
    edit(bad.sides[0][0].pieces[0][2])
    assert.throws(()=>verifyTraceCover(g,...pair,bad),pattern)
  }
  for (const j of [1,2,3]) for (const delta of [-1n,1n])
    corrupt(k=>k[j]=String(BigInt(k[j])+delta),/unproved segment piece/)
  for (const edit of [k=>k.pop(),k=>k[0]='2',k=>k[2]='0',k=>k[3]='-1',
    k=>k[1]='01',k=>k[3]=1,k=>k.splice(0,4,'1','-2','1','4')])
    corrupt(edit,/invalid (nested|segment integer)/)
  corrupt(k=>k[0]='-1',/invalid segment order/)
})

test('a diameter passes both ray tests but enters the forbidden inner disk',()=>{
  const graph={edges:[{from:0,to:1}]}
  const line={points:[[-1,1],[1,-1]],bulges:[0]}
  const forged={radius:radius(1n,0),sides:[[{pieces:[[0,'1','0','1','sweep']]}],[[[0,0]]]]}
  for (const k of [1,-1])
    assert.throws(()=>verifyTraceCover(graph,line,{...line,bulges:[k]},forged),/unproved segment piece/)
})

test('dependent radicals cancel exactly, including a negative coefficient inside the root',()=>{
  const M=1n<<2148n
  for (const z of [2n,-2n]) {
    const a=z/2n,t={x:0n,w:1n,u:1n,r:3n,z,q:2n}
    // sqrt(3 +/- 2 sqrt(2)) = sqrt(2) +/- 1
    for (const j of [-1n,0n,1n]) {
      const p={x:a*M+j,w:M,u:1n,r:2n*M*M}
      assert.equal(cutOrder(p,t),Number(j))
      assert.equal(cutOrder(t,p),Number(-j))
      assert.equal(rootSign(t,j-a*M,0n,M,-M,2n),Number(j))
    }
  }
})

// Enclose each root separately using only integer bisection. No sign
// elimination or symbolic cut ordering is used for this comparison.
test('independent dyadic enclosures for mixed radical signs',()=>{
  const M=1n<<96n
  function floorRoot(n) {
    let a=0n,b=M*128n
    while (a+1n<b) {
      const m=(a+b)>>1n
      if (m*m<=n) a=m
      else b=m
    }
    assert.ok(a*a<=n && n<b*b)
    return a
  }
  const scale=(c,[x,y])=>c>=0n?[c*x,c*y]:[c*y,c*x]
  const bounds=x=>[x,x+1n]
  let count=0
  for (let i=1n;i<=1200n;i++) {
    const q=2n+i%19n,z=i%11n-5n,r=i%37n+1n,S=i%23n+1n
    const A=i%29n-14n,B=i%7n-3n,C=i%17n-8n,D=i%13n-6n
    const [a,b]=scale(z,bounds(floorRoot(q*M*M)))
    const lo=r*M+a,hi=r*M+b
    if (lo<=0n) continue
    let low=A*M,high=A*M
    for (const [l,h] of [scale(B,[lo,hi]),scale(C,[floorRoot(lo*M),floorRoot(hi*M)+1n]),
      scale(D,bounds(floorRoot(S*M*M)))]) {
      low+=l
      high+=h
    }
    if (low<=0n && high>=0n) continue
    assert.equal(rootSign({q,z,r},A,B,C,D,S),low>0n?1:-1)
    count++
  }
  assert.ok(count>1000)
})

test('mixed oblique major and minor arcs, replay against the original bulge images',()=>{
  let seed=2683
  const next=n=>(seed=(seed*48271)%2147483647)%n
  const row=(a,b,c,d)=>({a:BigInt(a),b:BigInt(b),c:BigInt(c),d:BigInt(d),dx:BigInt(c-a),dy:BigInt(d-b)})
  let covered=0,point=0,checks=0,sector=0,nested=0
  for (let i=0;i<1200;i++) {
    const x=next(41)-20,y=next(41)-20,u=next(41)-20,v=next(41)-20
    const line=row(x,y,u,v)
    const src={points:Array.from({length:3},()=>[[x,y],[u,v]]).flat(),bulges:[0,0,0]}
    const targets=[],dst={points:[],bulges:[]}
    for (let j=0;j<3;j++) {
      const k=[-3,-2,-1,-.5,0,.5,1,2,3][next(9)],a=next(21)-10,b=next(21)-10
      const F=4*(1+next(3)),h=2*Math.abs(k)*F
      const [p,q]=[[1,1],[2,1],[1,-2],[-2,3],[3,1]][next(5)]
      const target=k?row(a-p*h,b-q*h,a+p*h,b+q*h):row(a,b,next(41)-20,next(41)-20)
      if (k) {
        const cy=Math.sign(k)*(1-k*k)*F
        target.circle={w:1n,x:BigInt(a-q*cy),y:BigInt(b+p*cy),
          ax:BigInt(-p*h+q*cy),ay:BigInt(-q*h-p*cy),bx:BigInt(p*h+q*cy),by:BigInt(q*h-p*cy),
          rr:BigInt((p*p+q*q)*((1+k*k)*F)**2),s:BigInt(Math.sign(k)),major:Math.abs(k)>1}
      }
      targets.push(target)
      dst.points.push([Number(target.a),Number(target.b)],[Number(target.c),Number(target.d)])
      dst.bulges.push(k)
    }
    const n=BigInt(next(26)+1)
    const t=segmentTrial(line,targets,n)
    if (t.pieces) {
      verifySegmentPieces(line,targets,n,copy(t))
      if (t.pieces.some(p=>typeof p[4]==='string')) sector++
      if (t.pieces.some(p=>Array.isArray(p[2]))) nested++
      // Complementary spot checks only. The interval proof is above.
      for (let m=-16;m<=16;m++) {
        const witness={side:0,edge:0,numerator:m,denominator:16}
        assert.throws(()=>verifySeparation(g,src,dst,witness,radius(n*1024n+1n,-10)),/unproved separation/)
        checks++
      }
      covered++
    } else {
      assert.ok(t.point)
      verifySeparation(g,src,dst,{side:0,edge:0,...t.point},radius(n,0))
      point++
    }
  }
  assert.deepEqual({covered,sector,nested,point,checks},{covered:464,sector:188,nested:14,point:736,checks:15312})
})
