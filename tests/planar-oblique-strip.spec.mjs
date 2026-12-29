import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork,computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

// A negative homothety of factor -23 about (25/12,25/24) puts
// these arcs on opposite sides of one common tangent. The median
// chord direction is oblique. The contact offset -25/24 stays
// nonintegral even in the builder's scaled projection.
test('a closed oblique strip keeps a non-grid interior tangency',async()=>{
  for(const reflect of [1,-1])for(const reverse of [false,true]){
    const map=(x,y)=>[x+4096,reflect*y-2048,0]
    function arc(x,y,u,v,h){
      const start=map(x,y),end=map(u,v),bulge=h*reflect
      return reverse?{start:end,end:start,bulge:-bulge}:{start,end,bulge}
    }
    const input=[arc(0,0,1,7,.75),arc(50,25,27,-136,.75)]
    for(let j=0;j<62;j++){
      const x=1000+10*j,y=1000+12*j
      input.push(arc(x,y,x+1,y+1,.125))
    }
    if(reverse)input.reverse()
    const {network:g,audit,embedding}=await computeAuditedAlgebraicNetwork(input)
    assert.deepEqual(await computeAlgebraicNetwork(input),g)
    assert.equal(g.points.length,129)
    assert.equal(audit.uses,66)
    assert.equal(embedding.components,63)
    assert.equal(g.faces.length,1)
    const candidates=g.points.flatMap((p,i)=>{
      const matches=(key,t,n)=>{
        const a=BigInt(p[key])*24n-BigInt(n)*BigInt(p.w)*(1n<<BigInt(-g.exponent))
        const b=BigInt(p[t])*24n
        return a*b<=0n && a*a===b*b*BigInt(p.r)
      }
      return matches('x','u',4096*24+50)&&matches('y','v',reflect*25-2048*24)?[i]:[]
    })
    assert.equal(candidates.length,1)
    const [v]=candidates
    const incident=g.edges.filter(e=>e.from===v||e.to===v).flatMap(e=>e.uses.map(u=>u.source))
    assert.deepEqual(incident.sort((a,b)=>a-b),reverse?[62,62,63,63]:[0,0,1,1])
  }
})
