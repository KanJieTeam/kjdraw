import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAlgebraicNetwork as plain, computeAuditedAlgebraicNetwork as audited } from '../packages/kjdraw-sdk/src/index.js'
import { checkNetwork } from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import { auditNetwork } from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

// The two angles round to the same radian but have distinct phases.
// See algebraic-sync-oracle.py for the independent true-tip enclosures.
const R=2**28, r=5334481812020185*2**-147, deg=4775676464344631*2**-141
const D=1n<<96n, Q=66887831986320740963243483615n
const lower=[1404464416988700,1404464416988300,1404464416987800]
const upper=[1404464416989000,1404464416989400,1404464416989900]
const policy=maxAngularBits=>({
  angularWitness:'compact',angularContacts:'occupied',maxAngularBits,maxContactBranches:'all',
})

function scene(s,left,right,reverse){
  const a=2**-122
  const tips=[0,a,2*a,3*a,s>0?2**-95:2**-96,r,r,2*r]
  function arc(i,j){
    if(reverse)[i,j]=[j,i]
    return {center:[-R,0,0],radius:R,startAngle:s*tips[i]||0,endAngle:s*tips[j]||0,clockwise:(i>j)!==(s<0),
      ...(i===6?{startAngleDegrees:s*deg}:{}),...(j===6?{endAngleDegrees:s*deg}:{})}
  }
  function wall(A){
    const start=[-A/2**90,s*R*r,0],end=[1e15/2**35,s*2*R*r,0]
    return reverse?{start:end,end:start,bulge:0}:{start,end,bulge:0}
  }
  const rows=tips.slice(1).map((_,i)=>arc(i,i+1))
  // Repeated tips and a reversed copy must not consume additional ranks.
  rows.push(arc(2,1),arc(1,4),wall(lower[left]),wall(upper[right]))
  return reverse?rows.reverse():rows
}

// Recover the reflected physical half-angle t=|Y|/(2R+X) exactly.
function parameter(g,id,s){
  const p=g.points[id]
  assert.equal(BigInt(p.u),0n)
  assert.equal(BigInt(p.v),0n)
  return [BigInt(s)*BigInt(p.y),BigInt(p.x)+BigInt(2*R*2**-g.exponent)*BigInt(p.w)]
}

async function verify(input,bits,s,reverse,left){
  const options=policy(bits)
  const {network:g,audit,embedding}=await audited(input,options)
  assert.deepEqual(await plain(input,options),g)
  assert.deepEqual(g.sources,input)
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length,embedding.components],[13,13,2,1])
  const wire=JSON.parse(JSON.stringify(g))
  const raw=input.map(v=>'bulge' in v?[v.start[0],v.start[1],0,v.end[0],v.end[1]]:v)
  assert.equal(checkNetwork(raw,wire,options).components,1)
  assert.equal(auditNetwork(raw,wire,options).uses,audit.uses)
  const ids=i=>reverse?input.length-1-i:i
  const bounds=i=>g.angleBounds.find(b=>b.source===ids(i))
  const start=i=>bounds(i)[reverse?'end':'start']
  const end=i=>bounds(i)[reverse?'start':'end']
  const path=[start(0)]
  for(let i=0;i<7;i++){
    assert.equal(start(i),path.at(-1))
    path.push(end(i))
  }
  assert.equal(new Set(path).size,8)
  assert.deepEqual([start(7),end(7),start(8),end(8)],[path[2],path[1],path[1],path[4]])
  const counts=input.map(()=>0)
  for(const edge of g.edges)for(const u of edge.uses)counts[ids(u.source)]++
  assert.deepEqual(counts,[1,1,1,1,2,1,2,1,3,2,2])
  const params=path.map(id=>parameter(g,id,s))
  for(let i=1;i<params.length;i++){
    const [a,b]=params[i-1],[c,d]=params[i]
    assert.ok(b>0n && d>0n && a*d<c*b)
  }
  if(bits!==96)return
  // Reflection changes the local chart to (1-t)/(1+t).
  for(let i=0;i<3;i++){
    const [n,d]=params[1+i], q=D-BigInt(i)
    assert.equal(n*(s>0?q:2n*q-1n),d)
  }
  // The only two allowed positions are consecutive reciprocals.
  for(let i=0;i<2;i++){
    const [n,d]=params[5+i]
    assert.equal(n*(Q+BigInt(left-1-i)),d)
  }
}

for(const s of [1,-1])for(const reverse of [false,true]){
  test('ranked axis, adjacent interior tip and fixed walls, sign '+s+', reversed '+reverse,async()=>{
    for(const [left,right] of [[2,0],[0,2],[1,1],[0,1],[0,0]]){
      const input=scene(s,left,right,reverse)
      if(left+right>=2)await verify(input,96,s,reverse,left)
      else for(const run of [plain,audited]){
        await assert.rejects(run(input,policy(96)),err=>{
          assert.equal(err.details.status,'refused')
          assert.equal(err.details.code,'precision_exhausted')
          assert.equal(err.details.reason,'angular endpoint isolation budget')
          assert.equal(err.details.contactSearch,undefined)
          return true
        })
      }
      await verify(input,192,s,reverse,left)
    }
  })
}
