import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

test('opposite fixed chord arcs need no moving-tip solve on the natural sweep path',async()=>{
  for(const n of [73,74]){
    const input=Array.from({length:n},(_,i)=>({
      center:[4*i,4*i,0],radius:1,startAngle:0.9,endAngle:1.3,clockwise:false
    }))
    for(let j=1;j<=n;j++){
      const start=[-4,-4,0],end=[4*n,4*n,0],bulge=j*2**-36
      input.push(j%2?{start,end,bulge}:{start:end,end:start,bulge:-bulge})
    }
    const {audit,network,embedding}=await computeAuditedAlgebraicNetwork(input)
    assert.equal(network.edges.length,2*n)
    assert.equal(embedding.components,n+1)
    assert.equal(embedding.faces,n)
    assert.equal(audit.uses,2*n)
    assert.equal(audit.method,n===73?'indexed-pairs':'atom-sweep')
    if(audit.method==='atom-sweep')assert.equal(audit.tipTests,0)
  }
})

test('tiny bulges retain real crossings beside moving tips in either direction',async()=>{
  const unit=2**-96
  const arc={center:[0,0,0],radius:1,startAngle:16*unit,endAngle:1.3,clockwise:false}
  for(const k of [2**-300,-(2**-300)])for(const rev of [false,true])for(const d of [-2,2]){
    const a=[0,(16+d)*unit,0],b=[2,(16+d)*unit,0]
    const {audit,embedding}=await computeAuditedAlgebraicNetwork([arc,{
      start:rev?b:a,end:rev?a:b,bulge:rev?-k:k
    }])
    assert.equal(embedding.components,d>0?1:2)
    assert.equal(audit.uses,d>0?4:2)
  }
})

test('interior pole controls ownership of detached vertical wires on either section path',async()=>{
  for(const n of [1,8,9,17])for(const sign of [1,-1])for(const clockwise of [false,true]){
    const input=[{center:[0,0,0],radius:100,clockwise}]
    for(let j=0;j<n;j++){
      const a=[0,sign*(2*j+1),0],b=[0,sign*(2*j+2),0]
      input.push({start:clockwise?b:a,end:clockwise?a:b,bulge:0})
    }
    const {network:g,embedding}=await computeAuditedAlgebraicNetwork(input)
    assert.equal(g.faces.length,2)
    assert.equal(embedding.components,n+1)
    assert.equal(embedding.sections,n+1)
    function owners(face){
      return face.holes.map(w=>{
        const ids=new Set(g.walks[w].map(h=>g.edges[h>>1].uses[0].source))
        assert.equal(ids.size,1)
        return [...ids][0]
      }).sort((a,b)=>a-b)
    }
    assert.deepEqual(owners(g.faces[0]),[0])
    assert.deepEqual(owners(g.faces[1]),Array.from({length:n},(_,j)=>j+1))
  }
})
