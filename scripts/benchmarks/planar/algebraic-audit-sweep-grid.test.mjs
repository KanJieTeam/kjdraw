import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {ringTemplate,ringCenter16,polygonImage} from './algebraic-audit-sweep-polygon.mjs'
import {auditSweep,replaySweep} from './algebraic-audit-sweep.mjs'

// Verify the common center, CCW order and one turn on the integer grid.
// This uses no template-generation code, angular comparisons or SDK rays.
const radii=new Map([[5,11050],[7,292825],[9,1132625],[11,141578125],[13,5804703125]])
function circle(rows,[cx,cy],radius) {
  let wraps=0
  for (const [i,[x,y,k]] of rows.entries()) {
    const [u,v]=rows[(i+1)%rows.length]
    const [X,Y,U,V]=[16*x-cx,16*y-cy,16*u-cx,16*v-cy].map(BigInt)
    assert.equal(X*X+Y*Y,BigInt(radius)**2n)
    assert.ok(X*V>Y*U)
    if (Y<0n && V>=0n) wraps++
    const p=BigInt(512*k),q=512n
    assert.ok(p>0n && p<q)
    assert.equal((V-Y)*(q*q-p*p),2n*q*p*(X+U))
    assert.equal((X-U)*(q*q-p*p),2n*q*p*(Y+V))
  }
  assert.equal(wraps,1)
}

test('five to thirteen CCW arcs have exact primitive-grid certificates',()=>{
  for (const [n,r] of radii) {
    const rows=ringTemplate(n),center=ringCenter16(n)
    assert.equal(rows.length,n)
    circle(rows,center,r)
    for (const [i,row] of rows.entries()) {
      for (let d=0;d<3;d++) {
        const altered=rows.with(i,row.with(d,row[d]+(d===2?1/512:1)))
        assert.throws(()=>circle(altered,center,r),assert.AssertionError)
      }
    }
  }
})

test('the placement grid preserves all coordinate differences up to a common scaling',()=>{
  for (const [n] of radii) {
    const path=Array.from({length:n},(_,i)=>2*i)
    const graph={points:path,edges:path.map((_,i)=>({from:i,to:(i+1)%n}))}
    const rows=ringTemplate(n)
    for (const t of [0,Number.MIN_VALUE,2**-1022,1,2**700,Number.MAX_VALUE]) {
      const points=path.map((_,i)=>[i%2?t:-t,i%3?t:-t])
      const image=polygonImage(graph,{points,bulges:path.map(()=>1)},path)
      assert.deepEqual(image.bulges,rows.map(p=>p[2]))
      assert.equal(new Set(image.points.map(p=>p.join())).size,n)
      const ticks=x=>{
        assert.ok(Number.isFinite(x))
        let e=1074n
        while (!Number.isInteger(x)) { x*=2; e-- }
        return BigInt(x)<<e
      }
      const [a,b]=image.points.map(p=>ticks(p[0]))
      const den=BigInt(rows[1][0]-rows[0][0])
      assert.ok((b-a)*den>0n)
      for (let i=1;i<n;i++) for (const d of [0,1]) {
        const delta=ticks(image.points[i][d])-ticks(image.points[0][d])
        assert.equal(delta*den,(b-a)*BigInt(rows[i][d]-rows[0][d]))
      }
    }
  }
})

test('13 atomic degree spans and a crossing line replay at multiple scales',async()=>{
  const ds=[0,30,60,69,75,90,120,150,180,210,240,270,300,360]
  for (const r of [3,3*2**-40,3*2**27]) for (const clockwise of [false,true]) {
    const raw=ds.slice(1).map((b,i)=>{
      const [s,t]=clockwise?[b,ds[i]]:[ds[i],b]
      return {center:[0,0,0],radius:r,clockwise,startAngleDegrees:s,endAngleDegrees:t,
        startAngle:s*Math.PI/180,endAngle:t*Math.PI/180}
    })
    raw.push([r/2,0,0,2*r,0])
    const graph=await computeAlgebraicNetwork(raw.map(row=>Array.isArray(row)?
      {start:[row[0],0,0],end:[row[3],0,0],bulge:0}:structuredClone(row)))
    const proof=JSON.parse(JSON.stringify(auditSweep(raw,graph)))
    assert.equal(proof.result.status,'constructed')
    assert.equal(proof.result.size,13)
    assert.equal(proof.result.topology.faces,2)
    assert.equal(proof.candidate.bulges.filter(b=>!b).length,2)
    assert.deepEqual(replaySweep(raw,graph,proof),proof)
    proof.result.drift.upper.mantissa='0'
    assert.throws(()=>replaySweep(raw,graph,proof),/evidence mismatch/)
  }
})
