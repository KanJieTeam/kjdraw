import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {roundPoint} from './algebraic-audit-round-coordinate.mjs'
import {roundBulge} from './algebraic-audit-round-bulge.mjs'
import {verifyProjection} from './algebraic-audit-round-proof.mjs'
import {tangentLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyTangentLabels} from './algebraic-audit-tangent-proof.mjs'

const pairs=n=>n*(n-1)/2
const reverse=([x,y,k,u,v])=>[u,v,-k,x,y]

// The SDK supplies only the graph. Renumber its edges and reverse some
// of them so a class minimum need not follow source or traversal order.
async function fixture(raw,{supports,vertices,edges,uses=edges,tangencies}) {
  const input=raw.map(row=>Array.isArray(row)
    ? {start:[row[0],row[1],0],end:[row[3],row[4],0],bulge:row[2]}
    : structuredClone(row))
  const graph=JSON.parse(JSON.stringify(await computeAlgebraicNetwork(input)))
  assert.equal(graph.edges.length,edges)
  const flip=i=>i%3===1
  for (const [i,e] of graph.edges.reverse().entries()) {
    e.uses.reverse()
    if (!flip(i)) continue
    const from=e.from
    e.from=e.to
    e.to=from
    for (const u of e.uses) u.reverse=!u.reverse
  }
  graph.walks=graph.walks.map(w=>w.map(h=>{
    const i=edges-1-(h>>1)
    return 2*i+((h&1)^Number(flip(i)))
  }))
  const network=auditNetwork(raw,graph)
  // Each pair of supports has one contact within the drawn spans.
  assert.deepEqual([network.supports,network.vertices,network.uses,network.contacts,network.tangencies],
    [supports,vertices,uses,pairs(supports),tangencies])
  const projection={
    points:graph.points.map(p=>roundPoint(p,graph.exponent)),
    bulges:graph.edges.map((_,i)=>roundBulge(raw,graph,i,network.gridExponent)),
  }
  verifyProjection(raw,graph,network,projection)
  const paths=network.correspondence.routes.map(r=>r.path)
  const before=Array.from({length:2*edges},(_,h)=>h+1)
  return {args:[raw,graph,network,projection],paths,before,after:before.slice()}
}

// Each construction specifies the two opposing rays of a tangent line.
// Untouched leaves retain their own positive label.
function group(labels,positive,negative) {
  const a=Math.min(...positive),b=Math.min(...negative)
  const id=a<b?a+1:-(b+1)
  for (const h of positive) labels[h]=id
  for (const h of negative) labels[h]=-id
}

function counts(labels) {
  const groups=new Map()
  for (const id of labels) {
    const key=Math.abs(id)
    if (!groups.has(key)) groups.set(key,[0,0])
    groups.get(key)[Number(id<0)]++
  }
  let same=0,opposite=0
  for (const [a,b] of groups.values()) {
    same+=pairs(a)+pairs(b)
    opposite+=a*b
  }
  return {groups:groups.size,same,opposite}
}

function check({args,before,after},exact,rounded) {
  verifyTangentLabels(...args,{before:before.slice(),after:after.slice()})
  const actual=tangentLabels(...args)
  assert.deepEqual(counts(actual.before),exact)
  assert.deepEqual(counts(actual.after),rounded)
  assert.deepEqual(actual,{before,after})
  return (phase,damage)=>{
    const bad={before:before.slice(),after:after.slice()}
    damage(bad[phase])
    assert.notDeepEqual(bad[phase],actual[phase])
    assert.deepEqual(counts(bad[phase]),phase==='before'?exact:rounded)
    assert.throws(()=>verifyTangentLabels(...args,bad),Error,phase+' / '+damage)
  }
}

// In local units the endpoints (-1,-i) and (2,i) straddle (1/2,0).
// An even tie moves the common vertex to x=0 or x=1. The nearer side
// then has slope i and the farther side i/2. Only i=0 keeps its mate.
for (const parity of [0,1]) test(`386 concurrent rays round to the ${parity?'right':'left'}`,async()=>{
  const n=96,m=2*n+1,unit=2**-23
  const x=j=>3*2**28+(parity+j)*unit
  const raw=Array.from({length:m},(_,i)=>{
    const row=[x(-1),-i*unit,0,x(2),i*unit]
    return i%2?reverse(row):row
  })
  const sample=await fixture(raw,{supports:m,vertices:2*m+1,edges:2*m,tangencies:0})
  const {paths,before,after}=sample,left=[],right=[]
  for (const [i,[a,b]] of paths.entries()) {
    left.push(i%2?b:a^1)
    right.push(i%2?a^1:b)
    group(before,[left[i]],[right[i]])
  }
  const [near,far]=parity?[right,left]:[left,right]
  for (let i=0;i<=n;i++) group(after,[near[i]],[far[2*i]])
  const reject=check(sample,{groups:3*m,same:0,opposite:m},
    {groups:4*m-n-1,same:0,opposite:n+1})
  // Both swaps preserve every class size and orientation count.
  reject('before',ids=>{
    group(ids,[left[1]],[right[m-1]])
    group(ids,[left[m-1]],[right[1]])
  })
  reject('after',ids=>{
    group(ids,[near[1]],[far[2*n]])
    group(ids,[near[n]],[far[2]])
  })
})

// On each side of x=0, nest n semicircles inside n full circles.
// All touch the vertical line at the origin. Full circles keep their
// exact half turns. Each semicircle is split into two quarter turns.
// The rounded bulge q is strictly below sqrt(2)-1, so each quarter
// tilts towards its own center by the same nonzero angle. Opposite
// quadrants stay paired, giving three tangent lines at the origin.
test('128 tangent supports and a line split into three signed classes',async()=>{
  const n=32,m=4*n+1,vertical=2*n+1
  const raw=[[0,-3*n,0,0,3*n]]
  for (const s of [-1,1]) for (let r=1;r<=n;r++) {
    const arc=[s*r,-r,-s,s*r,r]
    raw.push(r%2?reverse(arc):arc)
    raw.push({center:[s*(n+r),0,0],radius:n+r,clockwise:r%3===0})
  }
  const sample=await fixture(raw,{supports:m,vertices:6*n+3,edges:2*m,tangencies:pairs(m)})
  const {paths,before,after}=sample
  const down=[paths[0][0]^1],up=[paths[0][1]]
  const nw=[],ne=[],sw=[],se=[]
  for (let i=1;i<m;i+=2) {
    const [a,b]=paths[i],right=raw[i][0]>0
    const [lower,upper]=raw[i][1]<0?[a^1,b]:[b,a^1]
    const [north,south]=right?[ne,se]:[nw,sw]
    north.push(upper)
    south.push(lower)

    // A full circle starts at its left seam. Its first half is upper
    // exactly when clockwise. At the far seam the twins also pair.
    const [first,last]=paths[i+1]
    const [u,v]=right?[first,last^1]:[first^1,last]
    const [high,low]=raw[i+1].clockwise?[u,v]:[v,u]
    up.push(high)
    down.push(low)
    for (const ids of [before,after]) group(ids,[high^1],[low^1])
  }
  group(before,[...up,...nw,...ne],[...down,...sw,...se])
  group(after,up,down)
  group(after,nw,se)
  group(after,ne,sw)
  const reject=check(sample,
    {groups:6*n+3,same:2*pairs(m),opposite:m*m+2*n},
    {groups:6*n+5,same:2*pairs(vertical)+4*pairs(n),opposite:vertical**2+2*n*n+2*n})
  reject('before',ids=>{
    // Exchange two non-representative directions in the same class.
    const a=ne.find(h=>ids[h]!==h+1),b=sw.find(h=>ids[h]!==h+1)
    ids[a]*=-1
    ids[b]*=-1
  })
  reject('after',ids=>{
    group(ids,nw,sw)
    group(ids,ne,se)
  })
})

// For each direction U=(64,j), attach four short arcs tangent to a
// straight line. The complex chord (D +/- i)^2 U turns by exactly the
// half sweep of bulge +/-1/D. Doubling the backward chords keeps the
// four circles distinct. Each arc stays within 2/D of its ray, while
// consecutive directions differ by at least 1/128 radians.
test('32 oblique tangent lines survive subnormal scaling and duplicate uses',async()=>{
  const n=32,D=1024,unit=Number.MIN_VALUE
  const raw=[]
  for (let j=1;j<=n;j++) {
    const x=64,y=j,a=x*D*D*unit,b=y*D*D*unit
    raw.push([-a,-b,0,a,b])
    for (const f of [1,-2]) for (const s of [-1,1]) {
      const dx=(D*D-1)*x-2*s*D*y,dy=(D*D-1)*y+2*s*D*x
      raw.push([0,0,s/D,f*dx*unit,f*dy*unit])
    }
    raw.push(reverse(raw.at(-1)))
  }
  const sample=await fixture(raw,{supports:5*n,vertices:6*n+1,edges:6*n,uses:7*n,
    tangencies:n*pairs(5)})
  const {paths,before,after}=sample
  for (let i=0;i<raw.length;i+=6) {
    const [[a,b],[p],[q],[r],[s],[duplicate]]=paths.slice(i,i+6)
    assert.equal(duplicate,s^1)
    for (const ids of [before,after]) group(ids,[b,p,q],[a^1,r,s])
  }
  const stable={groups:7*n,same:6*n,opposite:9*n}
  const reject=check(sample,stable,stable)
  // Preserve all pair relations but choose the largest representative.
  for (const phase of ['before','after']) reject(phase,ids=>{
    const key=Math.abs(ids[paths.at(-1)[0]^1])
    const members=ids.map((_,h)=>h).filter(h=>Math.abs(ids[h])===key)
    assert.equal(members.length,6)
    const last=members.at(-1)
    const id=Math.sign(ids[last])*(last+1)
    for (const h of members) ids[h]=Math.sign(ids[h])*id
  })
})
