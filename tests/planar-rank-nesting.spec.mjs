import assert from 'node:assert/strict'
import test from 'node:test'
import { computeAuditedAlgebraicNetwork as solve } from '../packages/kjdraw-sdk/src/index.js'
import { checkNetwork } from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import { auditNetwork } from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

// Two distinct input phases represented by the same binary64 radian.
// See algebraic-rank-obstructions.py for independent bounds on their order.
const r=5334481812020185*2**-147,deg=4775676464344631*2**-141
const circle=radius=>({center:[0,0,0],radius,clockwise:false})
const tangent={start:[4,-1,0],end:[4,1,0],bulge:0}
const bulge={start:[4,0,0],end:[-4,0,0],bulge:1}
const back={start:bulge.end,end:bulge.start,bulge:-1}
function drawing(reverse){
  const tiny=Number.MIN_VALUE
  const right=[0,tiny,2*tiny,2**-769,2**-385,2**-193,2**-122,2**-96,2**-95,r,r,.3,Math.PI/4,Math.PI/2]
  const left=right.slice(1).reverse().map(x=>-x)
  const half=right.length,angles=[...right,Math.PI,...left]
  const companion=i=>i===10?deg:i===angles.length-10?-deg:undefined
  const arc=(i,j,clockwise)=>({
    ...circle(4),startAngle:angles[i],endAngle:angles[j],clockwise,
    ...(companion(i)===undefined?{}:{startAngleDegrees:companion(i)}),
    ...(companion(j)===undefined?{}:{endAngleDegrees:companion(j)}),
  })
  const n=angles.length
  const chain=angles.map((_,i)=>reverse?arc((i+1)%n,i,true):arc(i,(i+1)%n,false))
  const rows=[...chain,circle(1),circle(4),circle(8),tangent,bulge,back,
    arc(n-4,4,false),arc(4,n-4,true)]
  return {n,half,input:reverse?rows.reverse():rows}
}

for(const bits of [96,192,384,768,1536,3072,6144,12288,24576]){
  test('ranked tips on a nested circle with a tangent and repeated spans at cap '+bits,async()=>{
    for(const reverse of [false,true]){
      const {n,half,input}=drawing(reverse)
      const options={angularWitness:'compact',maxAngularBits:bits,angularContacts:'occupied'}
      const {network:g,embedding,audit}=await solve(input,options)
      assert.deepEqual([g.points.length,g.edges.length,g.walks.length,g.faces.length,embedding.components],
        [n+6,n+6,6,4,3])
      const orig=i=>reverse?input.length-1-i:i
      const endpoints=new Map(g.angleBounds.map(p=>[orig(p.source),p]))
      const vertex=i=>endpoints.get(i)[reverse?'end':'start']
      assert.equal(new Set(Array.from({length:n},(_,i)=>vertex(i))).size,n)
      const rings=new Map(),ids=new Set()
      for(const [k,e] of g.edges.entries()){
        const uses=new Map(e.uses.map(u=>[orig(u.source),u.reverse]))
        assert.equal(e.uses.length,uses.size)
        const i=Math.min(...uses.keys())
        if(i<n){
          const a=vertex(i),b=vertex((i+1)%n)
          assert.equal(endpoints.get(i)[reverse?'start':'end'],b)
          const ccw=e.from===a
          assert.deepEqual([e.from,e.to],ccw?[a,b]:[b,a])
          const expected=new Map([[i,reverse===ccw],[n+1,!ccw]])
          if(i<half){expected.set(n+4,!ccw);expected.set(n+5,ccw)}
          if(i<4||i>=n-4){expected.set(n+6,!ccw);expected.set(n+7,ccw)}
          assert.deepEqual(uses,expected)
          ids.add(i)
          rings.set(k,4)
        }else{
          assert.equal(uses.size,1)
          assert([n,n+2,n+3].includes(i))
          if(i===n+3)assert(e.from===vertex(0)||e.to===vertex(0))
          else rings.set(k,i===n?1:8)
        }
      }
      assert.equal(ids.size,n)
      const byWalk=g.walks.map(w=>{
        const rs=new Set(w.map(d=>rings.get(d>>1)).filter(Boolean))
        assert.equal(rs.size,1)
        return [...rs][0]
      })
      const faces=g.faces.map(f=>[f.shell===null?0:byWalk[f.shell],...f.holes.map(i=>byWalk[i])])
      assert.deepEqual(faces.sort((a,b)=>a[0]-b[0]),[[0,8],[1],[4,1],[8,4]])
      const raw=input.map(s=>'bulge' in s?[s.start[0],s.start[1],s.bulge,s.end[0],s.end[1]]:s)
      const wire=JSON.parse(JSON.stringify(g))
      assert.equal(checkNetwork(raw,wire,options).components,3)
      assert.equal(auditNetwork(raw,wire,options).uses,audit.uses)
    }
  })
}
