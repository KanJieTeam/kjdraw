import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {auditTangent} from '../packages/kjdraw-sdk/src/geometry/network-tangent.js'

test('independent tangent intervals contain exact quadratic directions at every output tier',()=>{
  for (let bits=96;bits<=24576;bits*=2) {
    const S=1n<<BigInt(bits)
    assert.deepEqual(auditTangent(0n,1n,bits),{lo:0n,hi:0n})
    assert.deepEqual(auditTangent(1n,1n,bits),{lo:S,hi:S})
    // tan(pi/8) = sqrt(2)-1, tan(pi/12) = 2-sqrt(3).
    for (const [d,evalAt] of [[2n,x=>(x+S)**2n-2n*S*S],[3n,x=>3n*S*S-(2n*S-x)**2n]]) {
      const {lo,hi}=auditTangent(1n,d,bits)
      assert.ok(0n<=lo && lo<hi && hi<=S && hi-lo<=2n)
      assert.ok(evalAt(lo)<0n && evalAt(hi)>0n)
    }
  }
  for (const args of [[-1n,1n,96],[0n,0n,96],[2n,1n,96],[0n,1n,0],[1n,1n,393217],[1n,2n,1.5]])
    assert.throws(()=>auditTangent(...args),RangeError)
})

test('a shared wrong direction can lose a contact but cannot pass the independent audit',async()=>{
  // Perturb all calls into the construction trigonometry, including its
  // use by both earlier replays. Work entirely in this isolated test.
  const file=new URL('../packages/kjdraw-sdk/src/geometry/angular-interval.js',import.meta.url).href
  const tag='export function witnessHalfAngleInterval(num, den, bits) {'
  const hook=registerHooks({load(url,ctx,next){
    if(url!==file)return next(url,ctx)
    const result=next(url,ctx),code=String(result.source)
    assert.ok(code.includes(tag))
    return {...result,source:code.replace(tag,tag+
      '\n if(globalThis.__kjFault31 && 90n*num===31n*den) num=32n*den/90n;')}
  }})
  try {
    const {computeAuditedAlgebraicNetwork:audit,computeAlgebraicNetwork:plain}=
      await import('../packages/kjdraw-sdk/src/planar-contours.js')
    for(const q of [0,1,2,3])for(const reverse of [false,true]){
      function rotate(x,y){
        for(let i=0;i<q;i++) [x,y]=[-y,x]
        return [x,y,0]
      }
      const a=(reverse?83:31)+90*q,b=(reverse?31:83)+90*q
      const arc={center:[0,0,0],radius:1,clockwise:reverse,startAngleDegrees:a,endAngleDegrees:b,
        startAngle:a*Math.PI/180,endAngle:b*Math.PI/180}
      const line={start:rotate(0,.52),end:rotate(2,.52),bulge:0}
      const input=reverse?[line,arc]:[arc,line]
      globalThis.__kjFault31=false
      const baseline=(await audit(input)).network
      assert.equal(baseline.points.length,5)
      assert.equal(baseline.edges.length,4)
      globalThis.__kjFault31=true
      const broken=await plain(input)
      assert.equal(broken.points.length,4)
      assert.equal(broken.edges.length,2)
      await assert.rejects(audit(input),e=>e.details?.code==='validation_failed' &&
        e.details.reason==='independent angular displacement')
    }
  } finally {
    delete globalThis.__kjFault31
    hook.deregister()
  }
})

test('axis windows require positive rational weights and agreement with the true phase',async()=>{
  const {AngularCuts}=await import('../packages/kjdraw-sdk/src/geometry/angular-cuts.js')
  const {checkSourceMotion}=await import('../packages/kjdraw-sdk/src/geometry/network-motion.js')
  for(const startAngle of [Number.MIN_VALUE,-Number.MIN_VALUE,2**-105,-(2**-105)]){
    const owner=new AngularCuts(0,96,0n,0n,1n,undefined,96,true,undefined,undefined,true)
    const arc={startAngle,endAngle:.75,clockwise:false,center:[0,0,0],radius:1}
    const rows=owner.split(0,startAngle,arc.endAngle,false).map(trim=>({ring:0,trim}))
    const check=()=>checkSourceMotion([arc],0,rows)
    check()
    const b=owner.motionBounds(rows[0].trim.start)
    const w=b.axisWindow
    const v=(a,d=1n)=>({a,b:0n,r:0n,w:d})
    for(const change of [{low:v(0n,0n)},{high:{...w.high,b:1n,r:2n}},{low:w.high}]){
      b.axisWindow={...w,...change}
      assert.throws(check,/malformed axis window/)
    }
    b.axisWindow={...w,low:v(-1n),high:v(0n)}
    assert.throws(check,/independent angular enclosure/)
    b.axisWindow=w
    check()
  }
})
