// The two major arcs have centers (±8,0) and radius 5 before scaling.
// Their connecting segments stay at y >= 4. Every vertical wire in the
// gap can escape downwards along x = 0, so it belongs to the outer face.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {at,piece} from '../packages/kjdraw-sdk/src/geometry/arc-certificate.js'
import {checkEmbedding} from '../packages/kjdraw-sdk/src/geometry/network-embedding.js'
import {position} from '../packages/kjdraw-sdk/src/geometry/network-order.js'

function fixture(count,reverse) {
  const vertices=[[-11,4],[-5,4],[5,4],[11,4],[11,6],[-11,6]]
    .map(([x,y])=>({x:64n*BigInt(x),y:64n*BigInt(y)}))
  const edges=[]
  function add(a,b,m=0n) {
    if(reverse){[a,b]=[b,a];m=-m}
    edges.push({a,b,source:piece(vertices[a],vertices[b],edges.length,m,1n)})
  }
  add(0,1,3n)
  add(3,2,-3n)
  add(1,2)
  add(3,4)
  add(4,5)
  add(5,0)
  const shell=[0,4,3,6,8,10].map(h=>h^Number(reverse))
  const walks=[shell,shell.slice().reverse().map(h=>h^1)],wires=[]
  for(let i=0;i<count;i++){
    const y=BigInt(64+2*i),a=vertices.length,h=edges.length*2
    vertices.push({x:0n,y},{x:0n,y:y+1n})
    add(a,a+1)
    wires.push(walks.length)
    walks.push([h,h+1])
  }
  const points=vertices.map(at)
  const faces=wrong=>[{shell:null,holes:wrong?[1]:[1,...wires]},{shell:0,holes:wrong?wires:[]}]
  return (wrong,param)=>checkEmbedding(points,edges,walks,faces(wrong),param)
}

test('two missing inward crossings cannot turn an exterior wire into a hole',()=>{
  // Eight probes use direct sections. Nine use the ordered section list.
  for(const count of [8,9])for(const reverse of [false,true]){
    const run=fixture(count,reverse)
    const good=run(false,position)
    assert.equal(good.method,'fan-and-sections')
    assert.equal(good.sections,1+count)
    assert.throws(()=>run(true,position),e=>e.details?.reason==='incorrect face ownership')
    for(const both of [false,true]){
      // Make the parameter test clip the two inward hits at the start
      // of their respective arcs. Keep the other hit of each arc unless
      // this control explicitly removes both. Only y probes hit this band.
      function clipped(s,p) {
        if(s.circle && p.u && !p.v && p.y>64n*p.w && p.y<128n*p.w &&
          (both || (p.u*s.m>0n)!==reverse))return position(s,at(s.a))
        return position(s,p)
      }
      for(const wrong of [false,true])assert.throws(()=>run(wrong,clipped),
        e=>e.details?.code==='validation_failed'&&e.details.reason==='incomplete section crossings')
    }
  }
})
