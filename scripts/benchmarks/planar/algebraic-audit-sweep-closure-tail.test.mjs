import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'
import {projectedLabels} from './algebraic-audit-tangent-labels.mjs'

const inputs=Array.from(mixedAngleCases(435))
const cases=[
  {id:336,controls:[
    {tail:[6,3],factors:[32],hit:[13,43]},
    {tail:[24,27,25],factors:[16,16],hit:[11,28]},
    {tail:[24,27,25],factors:[64,64],hit:[10,28]},
    {tail:[24,27,25],factors:[512,512],hit:[10,27]}
  ]},
  {id:434,controls:[{tail:[5,0,1],factors:[2,8],hit:[18,23]}]}
]

// Lift before subtracting, including at translated anchors.
const q=1n<<1074n
function units(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) { x*=2; shift-- }
  return BigInt(x)<<shift
}

// Every chord gets a positive exact multiplier. A fixed bulge thus
// preserves both endpoint tangent directions, even at the moving join.
function lengthen({edges},proof,tail,factors) {
  const changed=structuredClone(proof)
  const before=proof.candidate.points,after=changed.candidate.points
  for (const [i,k] of factors.entries()) {
    const a=tail[i],b=tail[i+1]
    const neighbors=edges.flatMap(({from,to})=>from===b?[to]:to===b?[from]:[])
    const expected=i+2<tail.length?[a,tail[i+2]]:[a]
    assert.deepEqual(neighbors.toSorted((u,v)=>u-v),expected.toSorted((u,v)=>u-v))
    after[b]=before[b].map((x,j)=>{
      const y=after[a][j]+k*(x-before[a][j])
      assert.equal(units(y)-units(after[a][j]),BigInt(k)*(units(x)-units(before[a][j])))
      return y
    })
  }
  return changed
}

// Check the reported quadratic point independently. For chord D and
// offset Z from its start, 2b Z.(Z-D) = (1-b²) det(D,Z). The strict
// chord side selects the open arc and excludes both endpoints.
function checkContact({edges},{points,bulges},hit,witness) {
  assert.deepEqual(witness.edges.toSorted((a,b)=>a-b),hit)
  const p=witness.point,r=BigInt(p.r),w=BigInt(p.w)
  const scale=1n<<BigInt(1074+p.exponent)
  const [x,y,u,v]=[p.x,p.y,p.u,p.v].map(t=>BigInt(t)*scale)
  assert.ok(w>0n && r>0n)
  for (const [a,b] of points)
    assert.ok((x-w*units(a))**2n!==r*u*u || (y-w*units(b))**2n!==r*v*v)
  for (const i of hit) {
    const {from,to}=edges[i],b=units(bulges[i])
    const [a,c]=points[from].map(units),[d,e]=points[to].map(units)
    const dx=(d-a)*w,dy=(e-c)*w,X=x-a*w,Y=y-c*w
    const h=dx*Y-dy*X,j=dx*v-dy*u
    const m=X*(X-dx)+Y*(Y-dy)+r*(u*u+v*v)
    const n=(2n*X-dx)*u+(2n*Y-dy)*v
    assert.equal(2n*b*q*m,(q*q-b*b)*h)
    assert.equal(2n*b*q*n,(q*q-b*b)*j)
    // Sign of b(h+j sqrt(r)) without floating-point cancellation.
    const dominant=h*h>j*j*r?h:j
    assert.ok(b*dominant<0n && h*h!==j*j*r)
  }
}

for (const {id,controls} of cases) {
  test(`angle/random/${id} longer tail keeps tangent labels but crosses an open arc`,async()=>{
    const {id:name,raw}=inputs[id]
    assert.equal(name,'angle/random/'+id)
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    const proof=auditSweep(raw,graph)
    assert.equal(proof?.result.status,'constructed')
    assert.deepEqual(replay(proof),proof)
    for (const {tail,factors,hit} of controls) {
      const changed=lengthen(graph,proof,tail,factors)
      assert.deepEqual(projectedLabels(graph,changed.candidate),proof.labels)
      assert.throws(()=>replay(changed),error=>{
        assert.equal(error.message,'rounded non-vertex contact')
        checkContact(graph,changed.candidate,hit,error.witness)
        return true
      })
    }
  })
}
