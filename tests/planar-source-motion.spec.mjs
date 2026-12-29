import test from 'node:test'
import assert from 'node:assert/strict'
import { AngularCuts } from '../packages/kjdraw-sdk/src/geometry/angular-cuts.js'
import { checkSourceMotion } from '../packages/kjdraw-sdk/src/geometry/network-motion.js'
import { checkRepresentatives } from '../packages/kjdraw-sdk/src/geometry/network-source.js'
import { piece } from '../packages/kjdraw-sdk/src/geometry/arc-certificate.js'
import { computeAuditedAlgebraicNetwork } from '../packages/kjdraw-sdk/src/index.js'

const refused=e=>e.details?.code==='validation_failed'
const arc={center:[0,0,0],radius:1,startAngle:0,endAngle:2**-170,clockwise:false}

test('a short arc stops before a nearby horizontal secant of its carrier',async()=>{
  const h=2**-120,line={start:[0,h,0],end:[2,h,0],bulge:0}
  const {network:g}=await computeAuditedAlgebraicNetwork([arc,line])
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[4,2,1])
  await assert.rejects(computeAuditedAlgebraicNetwork([arc,line],{angularWitness:'compact',maxAngularBits:96}),
    e=>e.details?.code==='precision_exhausted')
})

test('positive width around the proxy does not certify its motion',()=>{
  for(const angle of [arc.endAngle,.7]){
    const owner=new AngularCuts(0,96,0n,0n,1n,undefined,96,true)
    const [trim]=owner.split(0,0,angle,false)
    const check=()=>checkSourceMotion([{...arc,endAngle:angle}],0,[{ring:0,trim}])
    check()
    const get=owner.motionBounds.bind(owner)
    const {x,w}=trim.end,d=1n<<1024n
    const close=n=>({a:x*d+n,w:w*d,b:0n,r:0n})
    owner.motionBounds=p=>p===trim.end?{...get(p),low:close(-1n),high:close(1n)}:get(p)
    assert.throws(check,refused)
  }
})

test('an elected representative must be an original occurrence and retain its geometry',()=>{
  const curves=[{start:[-5,0],end:[5,0],bulge:-1}]
  const a={x:-5n,y:0n},b={x:5n,y:0n}
  const row={...piece(a,b,0,-1n,1n),index:0,raw:[-5,0,-1,5,0]}
  const check=rep=>checkRepresentatives(curves,0,[row],[rep],new Map())
  check(row)
  assert.throws(()=>check({...row}),refused)
  row.circle=piece(a,b,0,-1n,4n).circle
  assert.throws(()=>check(row),refused)
})
