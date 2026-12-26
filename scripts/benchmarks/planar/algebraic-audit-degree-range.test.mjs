import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyDisplacement} from './algebraic-audit-distance-proof.mjs'
import {readExchangeTags} from './algebraic-audit-exchange-tags.mjs'
import {auditArcExport,auditExchange,replayArcExport} from './algebraic-audit-exchange.mjs'

const options={degreeMode:'sdk'}

test('degree witnesses survive multiplication overflow without losing their original turn',async()=>{
  for (const d of [2**1023,-(2**1023),Number.MAX_VALUE,-Number.MAX_VALUE,2**1021,450+30,-510]) {
    // All inputs here are integers. The independent reference can reduce
    // the entire significand by a complete turn without a floating product.
    const remainder=Number(BigInt(d)%360n)
    const radians=(Math.abs(d)>=2**1023 ? remainder : d)*Math.PI/180
    for (const reverse of [false,true]) {
      const [start,end]=reverse?[90,d]:[d,90]
      const arc={center:[0,0,0],radius:2,clockwise:false,
        startAngleDegrees:start,endAngleDegrees:end,
        startAngle:reverse?Math.PI/2:radians,endAngle:reverse?radians:Math.PI/2}
      const text=[0,'SECTION',2,'ENTITIES',0,'ARC',5,'AD',10,0,20,0,40,2,
        50,start,51,end,0,'ENDSEC',0,'EOF',''].join('\n')
      const [{raw}]=readExchangeTags(text,options)
      assert.deepEqual(raw,arc)
      const graph=JSON.parse(JSON.stringify(await computeAlgebraicNetwork([arc])))
      const evidence=auditNetwork([raw],graph,options)
      verifyDisplacement([raw],graph,evidence,options)
      auditExchange(text,text,graph,options)
      const rows=readExchangeTags(text,options)
      const proof=auditArcExport(rows,text,graph,graph,options)
      assert.deepEqual(replayArcExport(rows,text,graph,graph,proof,options),proof)
      assert.throws(()=>replayArcExport(rows,text,graph,graph,{...proof,entities:2},options),
        /subdivision evidence mismatch/)
      if (!Number.isFinite(d*Math.PI)) {
        assert.throws(()=>readExchangeTags(text),/degree conversion overflow/)
        assert.throws(()=>auditNetwork([raw],graph),/degree\/radian mismatch/)
      }
      // Turn reduction is a decoding fallback only. The witness always
      // records the supplied degree field, including its sign and turns.
      assert.deepEqual(evidence.angles.map(a=>a.evidence.degrees),[start,end])
      const invalid={...raw,[reverse?'endAngle':'startAngle']:0}
      assert.throws(()=>auditNetwork([invalid],{...graph,sources:[invalid]},options),/degree\/radian mismatch/)
      assert.throws(()=>verifyDisplacement([invalid],graph,evidence,options),/degree\/radian mismatch/)
    }
  }
})
