import assert from 'node:assert/strict'
import {test} from 'node:test'
import {traceTrial,verifyTraceCover} from './algebraic-audit-sweep-trace-cover.mjs'
import {verifySeparation} from './algebraic-audit-sweep-hausdorff.mjs'

const graph={edges:[{from:0,to:1},{from:2,to:3}]}
const radius=(n,e=0)=>({mantissa:String(n),exponent:e})
const drawing=(...points)=>({points,bulges:[0,0]})
const copy=value=>JSON.parse(JSON.stringify(value))

// The gap midpoint has signed chord parameter -2/5. None of the dyadic
// cells can put a cut there. Even down at 2^-1174 on the distance grid,
// the endpoint challenge and its opposite must be distinguished.
test('448 strict comparisons around a non-dyadic join, from subnormal to near overflow',()=>{
  let positive=0,negative=0
  for (const e of [-1074,-600,-99,0,200,780,1019]) for (const sign of [1,-1])
    for (const side of [0,1]) {
      const h=sign*2**e
      const line=(...x)=>drawing(...x.map(v=>[v*h,0]))
      const a=line(0,10,4,10),b=line(0,2,4,10),pair=side?[b,a]:[a,b]
      for (const bits of [29,30,31,32,33,40,50,100]) {
        const n=1n<<BigInt(bits)
        const high=radius(n+1n,e-bits),low=radius(n-1n,e-bits)
        const accept=traceTrial(graph,...pair,high)
        assert.equal(accept.status,'covered')
        assert.deepEqual(verifyTraceCover(graph,...pair,copy(accept.proof)),high)
        positive++
        const reject=traceTrial(graph,...pair,low)
        assert.equal(reject.status,'point')
        assert.equal(reject.witness.side,side)
        verifySeparation(graph,...pair,copy(reject.witness),low)
        negative++
      }
    }
  assert.deepEqual([positive,negative],[224,224])
})

// The centerline is [0,10]. For x=3 both (0,4) and (7,3) are five
// units away. For 0<=x<=3 the first point suffices, for 3<=x<=10 the
// second segment suffices. All the reverse distances are <=4.
const full=drawing([0,0],[10,0],[8,0],[10,0])
const gap=drawing([0,4],[0,4],[7,3],[10,3])
const shift=1n<<100n
const trial=r=>traceTrial(graph,full,gap,r)

test('different radical boundaries enclose a gap too narrow for a safe-integer fraction',()=>{
  const less=radius(5n*shift-1n,-100),more=radius(5n*shift+1n,-100)
  const {witness}=trial(less)
  const {numerator,denominator}=witness
  assert.equal(typeof numerator,'string')
  assert.ok(BigInt(denominator)>BigInt(Number.MAX_SAFE_INTEGER))
  verifySeparation(graph,full,gap,copy(witness),less)
  assert.throws(()=>verifySeparation(graph,full,gap,witness,more),/unproved separation/)
  for (const [n,d] of [[Number(numerator),denominator],[numerator,'0'+denominator],
    ['-2','5'],['0',denominator],[denominator+'0',denominator],
    [String(2n*BigInt(numerator)),String(2n*BigInt(denominator))]]) {
    assert.throws(()=>verifySeparation(graph,full,gap,
      {...witness,numerator:n,denominator:d},less),/separation parameter/)
  }
  const {proof}=trial(more)
  assert.equal(proof.sides[0][0].pieces.length,2)
  verifyTraceCover(graph,full,gap,copy(proof))
  // The slightly enlarged first disk now extends past x=3. Reusing
  // its endpoint at the true distance is invalid, despite the true
  // distance itself having a different valid cover.
  assert.throws(()=>verifyTraceCover(graph,full,gap,{...proof,radius:radius(5)}),/unproved segment/)
})

test('a sharp touching cover rejects damaged ownership, gaps, direction and algebraic cuts',()=>{
  const {proof}=trial(radius(5))
  const read=p=>verifyTraceCover(graph,full,gap,p)
  read(copy(proof))
  const reject=(mutate,why)=>{
    const bad=copy(proof)
    mutate(bad.sides[0][0].pieces)
    assert.throws(()=>read(bad),why)
  }
  reject(p=>p.pop(),/incomplete segment/)
  reject(p=>p[0][0]=1,/unproved segment/)
  reject(p=>p[0][0]=99,/invalid segment target/)
  reject(p=>p[0][3]='0',/segment denominator/)
  reject(p=>p[0][1]='01',/segment integer/)
  reject(p=>p[0][2]='-900',/segment order/)
  for (const v of ['899','901']) reject(p=>p[0][2]=v,/unproved segment/)
  reject(p=>p.splice(1,0,p[0]),/segment order/)
  // A different expression of the same exact cut is allowed.
  const valid=copy(proof)
  valid.sides[0][0].pieces[0]=[0,'3','0','10']
  read(valid)
  const bowed=copy(full)
  bowed.bulges[0]=1
  assert.throws(()=>verifyTraceCover(graph,bowed,gap,proof),/segment pieces/)
  const curved=copy(gap)
  curved.bulges[1]=1
  assert.throws(()=>verifyTraceCover(graph,full,curved,proof),/segment target/)
})

test('collinear subdivision at a rational interior point also has a zero-radius proof',()=>{
  for (const scale of [2**-1074,1,2**1018]) for (const sign of [1,-1]) {
    const p=x=>[sign*3*x*scale,4*x*scale]
    const a=drawing(p(0),p(10),p(10),p(4))
    const b=drawing(p(3),p(0),p(3),p(10))
    for (const pair of [[a,b],[b,a]]) {
      const out=traceTrial(graph,...pair,radius(0))
      assert.equal(out.status,'covered')
      verifyTraceCover(graph,...pair,copy(out.proof))
    }
  }
})

// The normals (3,4) and (-4,3) make both perpendicular distances
// exactly 5 at x=3. Both perpendicular feet are INTERIOR to the target
// segments. Shortening the second segment leaves only a more distant tip.
test('a sharp interior strip handoff does not rely on either endpoint disk',()=>{
  const target=drawing([-.5,-3.625],[.5,-4.375],[6.25,-4],[7.75,-2])
  const a=radius(5)
  const {proof}=traceTrial(graph,full,target,a)
  assert.ok(proof.sides[0][0].pieces)
  verifyTraceCover(graph,full,target,copy(proof))
  const witness={side:0,edge:0,numerator:-2,denominator:5}
  verifySeparation(graph,full,target,witness,a)
  const short=copy(target)
  short.points[2]=[7.375,-2.5]
  assert.throws(()=>verifyTraceCover(graph,full,short,proof),/unproved segment/)
  const less=radius((5n<<100n)-1n,-100)
  const out=traceTrial(graph,full,target,less)
  assert.equal(out.status,'point')
  verifySeparation(graph,full,target,out.witness,less)
})

test('an arc tip can cover a gap without replacing the arc by its chord',()=>{
  const g={edges:[...graph.edges,{from:4,to:5}]}
  const a={points:[...full.points,[4,0],[5,0]],bulges:[0,0,0.5]}
  const b={points:[[0,0],[2,0],[5,0],[10,0],[4,0],[5,0]],bulges:[0,0,0.5]}
  const {proof}=traceTrial(g,a,b,radius(1))
  verifyTraceCover(g,a,b,copy(proof))
  const tip=p=>p.sides[0][0].pieces.find(piece=>piece[0]===2)
  assert.equal(tip(proof)[4],0)
  const other=copy(proof)
  tip(other)[4]=1
  assert.throws(()=>verifyTraceCover(g,a,b,other),/unproved segment/)
  const chord=copy(proof)
  tip(chord).pop()
  assert.throws(()=>verifyTraceCover(g,a,b,chord),/invalid segment target cap/)
  // The missing cap cannot be replaced by the connecting chord. Its
  // midpoint lies at distance 1/2 from this semicircular trace.
  const bridge={points:[[4,0],[5,0]],bulges:[0]}
  const arc={...bridge,bulges:[1]}
  const fake={radius:radius(0),sides:[[{pieces:[[0,'1','0','1',0]]}],[[[0,0]]]]}
  assert.throws(()=>verifyTraceCover({edges:[g.edges[0]]},bridge,arc,fake),/unproved segment/)
})

// A similarity (x,y) -> (3x-4y,4x+3y) scales distances by 5.
// The widest missing span has length 8m before transformation and
// the offset is 3m. Its midpoint therefore has distance 5*5m. Every
// other point projects within that radius, including on the return
// trip. In the first case a radical cut at (2925+sqrt(1690000))/4225
// equals 1 exactly. A signed zero in that comparison means equality.
test('630 comparisons across translated oblique gaps and both signs of a zero comparison',()=>{
  const g={edges:[0,2,4].map(from=>({from,to:from+1}))}
  let count=0
  for (let i=0;i<210;i++) {
    const m=1+i*17%29,w=1+i%13,y=3*m,L=w+10*m+2+i%5
    const e=[-1074,-900,-430,-5,0,567,1006][i%7],scale=2**e
    const transform=(x,y)=>[(3*x-4*y-867)*scale,(4*x+3*y+597)*scale]
    const pack=(y,xs)=>({points:xs.map(x=>transform(x,y)),bulges:[0,0,0]})
    const a=pack(0,[0,L,1,L,L-2,3])
    const b=pack(y,[w,0,w+8*m,w+8*m+1,L,w+10*m+1])
    if (i%2) a.points.reverse()
    if (i%3) b.points.reverse()
    const pair=i%5?[b,a]:[a,b]
    const p=[60,100,300,1078][i%4]
    for (const offset of [-1n,0n,1n]) {
      const n=(BigInt(25*m)<<BigInt(p))+offset,bit=n&-n
      const bound=radius(n/bit,e-p+bit.toString(2).length-1)
      const t=traceTrial(g,...pair,bound)
      if (offset<0n) {
        assert.equal(t.status,'point')
        verifySeparation(g,...pair,t.witness,bound)
      } else {
        assert.equal(t.status,'covered')
        verifyTraceCover(g,...pair,copy(t.proof))
      }
      count++
    }
  }
  assert.equal(count,630)
})

// A horizontal source with a gap in the opposing segments. For the
// semicircle the circle center is (4,-4), R=4. At x=1 and 7 the
// distance is 5-4=1. For the major arc the center is (0,5), R=5.
// At x=±12 the distance is 13-5=8. In both cases the outer radius
// is attained on an interior ray. The same arc on both sides covers
// the return direction. Neither critical cut is a dyadic parameter.
for (const major of [false,true]) test('radial cover at a sharp '+(major?'major arc':'semicircle')+' join',()=>{
  const g={edges:[0,2,4].map(from=>({from,to:from+1}))}
  const tips=major?[[-4,8],[4,8]]:[[0,-4],[8,-4]]
  const whole=major?[-21,22,20,22]:[-1,10,8,10]
  const split=major?[-21,-20,20,22]:[-1,0,8,10]
  const e=major?3:0
  for (const reverse of [false,true]) for (const side of [0,1]) {
    const k=(major?2:-1)*(reverse?-1:1)
    const make=xs=>({points:[...xs.map(x=>[x,0]),...(reverse?tips.toReversed():tips)],bulges:[0,0,k]})
    const a=make(whole),b=make(split),pair=side?[b,a]:[a,b]
    const proof=traceTrial(g,...pair,radius(1,e)).proof
    verifyTraceCover(g,...pair,copy(proof))
    const witness={side,edge:0,numerator:major?-25:-7,denominator:major?43:11}
    verifySeparation(g,...pair,witness,radius(1,e))
    const bad=copy(proof),sectors=bad.sides[side][0].pieces.filter(piece=>piece[0]===2)
    if (major) {
      assert.deepEqual(sectors.map(p=>p[4]).sort(),['end','start'])
      sectors[0][4]=sectors[1][4]
    } else {
      assert.equal(sectors[0][4],'sweep')
      sectors[0][4]=0
    }
    assert.throws(()=>verifyTraceCover(g,...pair,bad),/unproved segment piece/)
    const low=radius(shift-1n,e-100),high=radius(shift+1n,e-100)
    const miss=traceTrial(g,...pair,low)
    assert.equal(miss.status,'point')
    verifySeparation(g,...pair,miss.witness,low)
    verifyTraceCover(g,...pair,copy(traceTrial(g,...pair,high).proof))
  }
})

test('the inner disk excludes the line interior even when both tips lie on the arc',()=>{
  const g={edges:[{from:0,to:1}]}
  const line={points:[[-3,0],[3,0]],bulges:[0]}
  for (const sign of [-1,1]) {
    const arc={...line,bulges:[sign]}
    const forged={radius:radius(1),sides:[[{pieces:[[0,'1','0','1','sweep']]}],[[[0,0]]]]}
    assert.throws(()=>verifyTraceCover(g,line,arc,forged),/unproved segment piece/)
    verifySeparation(g,line,arc,{side:0,edge:0,numerator:0,denominator:1},radius(3))
  }
})
