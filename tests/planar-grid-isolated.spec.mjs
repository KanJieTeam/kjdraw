import test from 'node:test'
import assert from 'node:assert/strict'
import { AngularCuts, normalizedArcPhase } from '../packages/kjdraw-sdk/src/geometry/angular-cuts.js'
import { adaptiveHalfAngleInterval } from '../packages/kjdraw-sdk/src/geometry/angular-interval.js'
import { computeAlgebraicNetwork, computeAuditedAlgebraicNetwork } from '../packages/kjdraw-sdk/src/index.js'
import { checkDirectedCover } from '../packages/kjdraw-sdk/src/geometry/network-directed.js'
import { referenceNetwork } from '../scripts/benchmarks/planar/algebraic-reference-network.mjs'
import { matchNetworks } from '../scripts/benchmarks/planar/algebraic-reference-match.mjs'

const Q=884279719003555n*18n<<1074n
const grid=b=>new AngularCuts(0,b,0n,0n,1n,undefined,b,false,undefined,undefined,false,false,false,true)
function point(t,D,q) {
  let x=D*D-t*t,y=2n*D*t
  for (let i=0;i<q;i++) [x,y]=[-y,x]
  return {x,y,w:D*D+t*t,u:0n,v:0n,r:0n}
}
function layout(angle,bits,wall) {
  const phase=normalizedArcPhase(angle),q=Number(phase/Q)
  const {lo,hi}=adaptiveHalfAngleInterval(phase%Q,Q,bits)
  const D=1n<<BigInt(bits),mid=(lo+hi)>>1n
  const g=grid(bits)
  g.split(0,0,angle,false)
  const p=g.ends[0].end,obstacle=point(mid,D,q)
  g.schedule(wall?[obstacle]:[])
  const bounds=g.motionBounds(p)
  if (!wall) {
    assert.deepEqual(p,obstacle)
    const [l,h]=(q<2?[hi,lo]:[lo,hi]).map(t=>point(t,D,q))
    // A clear interior tip can use its original enclosure unchanged.
    for(const [a,z] of [[bounds.low,l],[bounds.high,h]])assert.equal(a.a*z.w,z.x*a.w)
  } else {
    assert.notDeepEqual(p,obstacle)
    assert(bounds.low.a*obstacle.w>obstacle.x*bounds.low.w ||
           bounds.high.a*obstacle.w<obstacle.x*bounds.high.w)
    let X=p.x,Y=p.y
    for(let j=0;j<q;j++)[X,Y]=[Y,-X]
    const t=D*Y/(p.w+X)
    assert.equal(D*Y,t*(p.w+X))
    assert(lo<=t && t<=hi)
  }
}
for(const b of [96,1536,24576])test('isolated tip and blocked midpoint at '+b+' bits',()=>{
  for(const a of [.37,2.03,3.84,5.11]) {
    layout(a,b,false)
    layout(a,b,true)
  }
})
test('four isolated endpoints, twelve crowded tips and two true secants share a carrier',async()=>{
  const arc=(startAngle,endAngle)=>({center:[0,0,0],radius:1,startAngle,endAngle,clockwise:endAngle<startAngle})
  const raw=[arc(.37,5.11),arc(3.84,2.03),arc(2.03,3.84),
    {start:[-2,.5,0],end:[2,.5,0],bulge:0},
    {start:[.375,-2,0],end:[.375,2,0],bulge:0}]
  for(const s of [-1,1])for(let i=1;i<=(s<0?8:4);i++)raw.push(arc(0,s*i*2**-100))
  for(const seq of [raw,raw.slice().reverse()]){
    await assert.rejects(computeAlgebraicNetwork(seq,{maxAngularBits:96,contactRecovery:'adjacent'}),
      e=>e.details?.code==='precision_exhausted')
    const options={maxAngularBits:96,contactRecovery:'grid'}
    const g=await computeAlgebraicNetwork(seq,options)
    assert.deepEqual((await computeAuditedAlgebraicNetwork(seq,options)).network,g)
    const restored=JSON.parse(JSON.stringify(g))
    checkDirectedCover(restored,restored.sources)
    matchNetworks(referenceNetwork(seq).network,restored)
  }
})
