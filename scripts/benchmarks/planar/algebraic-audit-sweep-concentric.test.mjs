import assert from 'node:assert/strict'
import {test} from 'node:test'
import {traceTrial,verifyTraceCover} from './algebraic-audit-sweep-trace-cover.mjs'
import {concentricTrial,verifyConcentric} from './algebraic-audit-sweep-concentric.mjs'

const g={edges:[0,2].map(from=>({from,to:from+1}))}
const zero={mantissa:'0',exponent:0}
const copy=x=>JSON.parse(JSON.stringify(x))

// atan(1/2)+atan(1)=atan(3). In the rational parameter of the
// unsplit major arc, the common ray (-7,24) occurs at -1/9.
function fixture(k,flags,e) {
  const a=[25,0],b=[-7,24],c=[7,-24]
  const make=(scale,...edges)=>{
    const points=[],bulges=[]
    for (const [u,v,h,mask] of edges) {
      const reverse=flags&mask
      for (const pt of reverse?[v,u]:[u,v]) points.push(pt.map(x=>x*scale*2**e))
      bulges.push(reverse?-h:h)
    }
    return {points,bulges}
  }
  return [make(1,[a,c,3,1],[a,a,0,0]),make(k,[a,b,.5,2],[b,c,1,4])]
}

test('a nondyadic split covers the major arc at the sharp concentric distance',()=>{
  for (const e of [-1074,0,1016]) for (const k of [1,2,3]) for (let flags=0;flags<8;flags++) {
    const pair=fixture(k,flags,e)
    const radius=k===1?zero:{mantissa:'25',exponent:e+k-2}
    for (const side of [0,1]) {
      if (side) pair.reverse()
      const result=traceTrial(g,...pair,radius)
      assert.equal(result.status,'covered')
      const proof=copy(result.proof)
      assert.deepEqual(proof.sides[side][0].chain,flags&1?[1,0]:[0,1])
      verifyTraceCover(g,...pair,proof)
      if (k>1) {
        proof.radius={mantissa:String((25n<<100n)-1n),exponent:radius.exponent-100}
        // Side zero is replayed first. Reversing the pair tests the
        // lifted triangle before reaching the radial chain.
        assert.throws(()=>verifyTraceCover(g,...pair,proof),
          side?/unproved trace interval/:/unproved radial distance/)
      }
    }
  }
})

test('chain replay rejects reversed ownership, omissions, stalled and off-center pieces',()=>{
  const pair=fixture(1,0,0),proof=traceTrial(g,...pair,zero).proof
  for (const chain of [[0],[1],[1,0],[0,0,1],[0,1,0],[],[0,2],[0,'1']]) {
    const bad=copy(proof)
    bad.sides[0][0]={chain}
    assert.throws(()=>verifyTraceCover(g,...pair,bad),/concentric/)
  }
  for (const change of [b=>b.points[2][0]++,b=>b.bulges[1]=0,b=>b.bulges[0]+=2**-53]) {
    const bad=copy(pair)
    change(bad[1])
    assert.throws(()=>verifyTraceCover(g,...bad,proof),/different arc centers/)
  }
  const complementary=copy(pair)
  complementary[1].bulges[1]=-1
  assert.throws(()=>verifyTraceCover(g,...complementary,proof),/gap or stalled/)
})

// Independent finite oracle. Every nonempty proper arc is a mask
// of consecutive open cells. Closed endpoints follow by continuity.
test('all 21,952 two-target unions on eight rays agree with cell masks',()=>{
  const rays=[[5,0],[3,4],[0,5],[-3,4],[-5,0],[-3,-4],[0,-5],[3,-4]]
  function arc(i,n,reverse,w) {
    const point=k=>rays[k%8].map(z=>BigInt(z)*w)
    const [ax,ay]=point(reverse?i+n:i),[bx,by]=point(reverse?i:i+n)
    let mask=0
    for (let j=0;j<n;j++) mask|=1<<((i+j)%8)
    return {mask,circle:{ax,ay,bx,by,w,x:7n*w,y:-13n*w,rr:25n*w*w,s:reverse?-1n:1n,major:n>4}}
  }
  const choices=Array.from({length:56},(_,i)=>arc(Math.floor(i/7),1+i%7,i%2,BigInt(i+1)))
  let count=0
  for (let n=1;n<8;n++) for (const p of choices) for (const q of choices) {
    const {circle,mask}=arc(n,n,n%2,3n)
    const targets=[p,q],ok=!(mask&~(p.mask|q.mask))
    const result=concentricTrial(circle,targets,0n)
    assert.equal(!!result,ok)
    if (ok) verifyConcentric(circle,targets,0n,copy(result))
    count++
  }
  assert.equal(count,21952)
})
