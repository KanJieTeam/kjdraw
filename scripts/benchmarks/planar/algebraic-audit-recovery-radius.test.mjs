import {test} from 'node:test'
import assert from 'node:assert/strict'
import {verifyRadius} from './algebraic-audit-recovery-radius.mjs'

const tiny=Number.MIN_VALUE,normal=2**-1022,max=Number.MAX_VALUE
const indices=n=>Array.from({length:n},(_,i)=>i)
const zero=i=>i*tiny
const unit=i=>1+i*(i<0 ? 2**-53 : 2**-52)
const high=i=>max-i*2**971
const low=i=>-high(i)
const reject=(base,images,vertices)=>assert.throws(()=>verifyRadius(base,images,vertices))

function check(base,images,vertices,lower,upper,label) {
  const result=verifyRadius(base,images,vertices)
  assert.deepEqual(result,{lower,upper},label)
  for (const r of [result.lower,result.upper]) assert.ok(Number.isSafeInteger(r) && r>=0)
}

test('upper counts finite steps in either direction across spacing changes and zero',()=>{
  for (const axis of [zero,unit,i=>normal+i*tiny,i=>high(i+3)]) {
    for (let i=-3;i<=3;i++) for (let j=-3;j<=3;j++) {
      const x=axis(i),y=axis(j),steps=Math.abs(i-j)
      check([[x,0]],[[y,-0]],[0],0,steps)
      check([[0,-x]],[[-0,-y]],[0],0,steps)
    }
  }
  check([[-0,0]],[[0,-0]],[0],0,0)
  check([[unit(-2),-tiny]],[[unit(3),3*tiny]],[0],0,5)
})

test('upper preserves the last safe step and refuses unsafe counts',()=>{
  // There are 2^52 steps from zero to the first normal, and as many to twice it.
  check([[0,0]],[[2*normal-tiny,0]],[0],0,Number.MAX_SAFE_INTEGER)
  check([[0,-normal]],[[0,normal-tiny]],[0],0,Number.MAX_SAFE_INTEGER)
  check([[4-2**-51,0]],[[1,0]],[0],0,Number.MAX_SAFE_INTEGER)
  for (const [a,b] of [[0,2*normal],[-normal,normal],[4,1],[-max,max]])
    reject([[0,0],[0,a]],[[0,0],[0,b]],[0])
})

// Work entirely in small integer coordinates. Each site first enters the
// union at its distance to the nearest center. The nth smallest distance
// gives the first radius covering n sites, including ties at the threshold.
const distance=([x,y],[u,v])=>Math.max(Math.abs(x-u),Math.abs(y-v))
for (const [name,x,y,left,bottom] of [
  ['interior',zero,unit,-3,-3],
  ['side',high,zero,0,-3],
  ['corner',low,high,0,0],
]) test('exhaust all multisets of 1..13 vertices on three centers at the '+name,()=>{
  const point=([i,j])=>[x(i),y(j)]
  // Even a corner has 16 sites at radius 3. Include every site within
  // three steps of the centers, clipping only at the finite endpoints.
  const sites=[]
  for (let i=left;i<=5;i++) for (let j=bottom;j<=5;j++) sites.push([i,j])
  let cases=0
  for (let n=1;n<=13;n++) for (let a=0;a<=n;a++) for (let b=0;b<=n-a;b++) {
    const centers=[...Array(a).fill([0,0]),...Array(b).fill([1,0]),...Array(n-a-b).fill([2,2])]
    const targets=indices(n).map(i=>[i%4,Math.floor(i/4)])
    const arrival=sites.map(p=>Math.min(...centers.map(q=>distance(p,q))))
    const lower=arrival.sort((a,b)=>a-b)[n-1]
    const upper=Math.max(...centers.map((p,i)=>distance(p,targets[i])))
    check(centers.map(point),targets.map(point),indices(n),lower,upper,`counts ${a},${b},${n-a-b}`)
    cases++
  }
  assert.equal(cases,559)
})

test('lower uses just the supplied union while upper includes the farthest unselected vertex',()=>{
  const base=[[8*tiny,0],...indices(10).map(i=>i%2 ? [-0,0] : [0,-0])]
  const images=[[8*tiny,7*tiny],...indices(10).map(i=>[zero(i%3-1),zero(Math.floor(i/3)-1)])]
  const local=indices(11).slice(1).reverse()
  check(base,images,local,2,7)
  check(base,images,local.slice(1),1,7)
  // The isolated center makes the full union large enough at radius 1,
  // even though the ten coincident vertices still cannot fit there.
  check(base,images,indices(11),1,7)
  check(base,images,[5,0],0,7)
})

test('a full square fits exactly and one more vertex needs the next radius',()=>{
  for (const r of [2,3,5]) {
    const axis=indices(2*r+1).map(i=>i-r)
    const square=axis.flatMap(i=>axis.map(j=>[unit(i),-unit(j)]))
    const n=square.length,base=Array(n).fill([1,-1])
    check(base,square,indices(n),r,r)
    check([...base,[1,-1]],[...square,[unit(-r-1),-1]],indices(n+1),r+1,r+1)
  }
})

test('overlapping squares reach the exact subset capacity at larger radii',()=>{
  for (const r of [2,3,5]) {
    // Centers two columns and one row apart share (s-2) by (s-1) sites.
    const s=2*r+1,n=2*s*s-(s-2)*(s-1)
    const base=indices(n+1).map(i=>i%2 ? [unit(2),tiny] : [1,0])
    const images=indices(n+1).map(i=>[unit(i),0])
    // n is even, so the last vertex moves exactly n steps from 1.
    check(base,images,indices(n),r,n)
    check(base,images,indices(n+1),r+1,n)
  }
})

test('the subset must contain unique in-range integer indices',()=>{
  const points=[[0,0],[tiny,0],[0,tiny]]
  check(points,points,[2,0],0,0)
  for (const bad of [null,{},[],new Array(1),new Uint8Array([1]),[0,1,2,0]])
    reject(points,points,bad)
  for (const bad of [0,-0,-1,3,0.5,NaN,Infinity,2**53,'1',1n,null,true])
    reject(points,points,[0,bad])
})

test('both point lists must contain one finite pair per vertex, including outside the subset',()=>{
  const points=[[0,0],[tiny,tiny]]
  for (const bad of [null,{},[],[[0,0]],[...points,[0,tiny]],[[0,0],,]]) {
    reject(bad,points,[0])
    reject(points,bad,[0])
  }
  for (const pair of [null,{},[tiny],[tiny,0,0],[,tiny],new Float64Array(2),
    ...[NaN,Infinity,-Infinity,'0',0n,null,false].map(v=>[tiny,v])]) {
    const bad=[[0,0],pair]
    reject(bad,points,[0])
    reject(points,bad,[0])
  }
  reject(points,[[0,-0],[-0,0]],[0])
  reject(points,[[tiny,tiny],[tiny,tiny]],[0])
})

test('only dense own data entries can supply coordinates and indices',()=>{
  const points=[[0,0]]
  let reads=0
  const trap=()=>{ reads++; return 0 }
  const inherited=Object.assign(new Array(1),{extra:0})
  Object.setPrototypeOf(inherited,[0])
  reject(points,points,inherited)
  reject(points,points,Object.defineProperty([0],0,{get:trap}))
  reject([Object.defineProperty([0,0],1,{get:trap})],points,[0])
  reject(points,new Proxy(points,{ownKeys:trap}),[0])
  reject(points,[Object.assign([0,0],{extra:0})],[0])
  assert.equal(reads,0)
})
