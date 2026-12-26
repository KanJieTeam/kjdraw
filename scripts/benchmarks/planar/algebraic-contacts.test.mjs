import assert from 'node:assert/strict'
import test from 'node:test'
import {algebraicContacts} from './algebraic-contacts.mjs'

// The checker substitutes exact algebraic coordinates back into both
// physical operands. It does not call the geometry engine or its verifier.
const K=1n<<64n
const xy=([x,y])=>[BigInt(x*2**64),BigInt(y*2**64)]
function contains(ring,w,sign){
 const d=BigInt(w.denominator),D=BigInt(w.radicand)
 const diff=(p,k)=>[BigInt(w.base[k])*K-d*xy(p)[k],sign*BigInt(w.root[k])*K]
 const product=([a,b],[c,e])=>[a*c+D*b*e,a*e+b*c]
 const sum=([a,b],[c,e])=>[a+c,b+e]
 const scale=([a,b],t)=>[t*a,t*b]
 const zero=([a,b])=>a*a===D*b*b&&a*b<=0n
 const nonpositive=([a,b])=>b>0n?a<=0n&&a*a>=D*b*b:a<=0n||a*a<=D*b*b
 return ring.some((p,j)=>{
   const q=ring[(j+1)%ring.length]
   const x=diff(p,0),y=diff(p,1)
   const dot=sum(product(x,diff(q,0)),product(y,diff(q,1)))
   // For a diameter pair the circle equation is (X-P).(X-Q) = 0.
   if(ring.length===2) return zero(dot)
   const [u,v]=xy(p),[s,t]=xy(q)
   return zero(sum(scale(x,t-v),scale(y,u-s)))&&nonpositive(dot)
 })
}
test('analytic equations, extrema, ring labels and collision witnesses',()=>{
 const rows=[...algebraicContacts()]
 assert.equal(rows.length,276)
 assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
 assert.equal(rows.filter(r=>r.expected.collapsedPair).length,60)
 for(const {id,request,expected,relation} of rows){
   const w=expected.witness
   const [a,b]=request.contours
   if(relation==='same'){
     assert.equal(w.count,'coincident')
     const descriptor=p=>{const [x,y]=xy(p[0]),[u,v]=xy(p[1]);return [x+u,y+v,(x-u)**2n+(y-v)**2n]}
     assert.deepEqual(descriptor(a),descriptor(b),id)
     continue
   }
   const count=relation==='cross'?2:relation==='gap'||relation==='nested'?0:1
   assert.equal(w.count,count,id)
   const D=BigInt(w.radicand)
   assert.equal(D===0n?1:D>0n?2:0,count,id)
   if(!count)continue
   assert.ok(w.root.some(z=>BigInt(z)!==0n),id)
   for(const sign of [1n,-1n])for(const r of [a,b])assert.ok(contains(r,w,sign),id)
 }
})
