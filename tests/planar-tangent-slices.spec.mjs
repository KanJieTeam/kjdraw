import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork,computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

// The circles centred at (r,0) are tangent to x=0 and to one another.
// For x=h>0 each gives two crossings with y²=h(2r-h). Never evaluate
// this in binary64: h² underflows and the distinction from x=0 matters.
test('one subnormal step changes tangent cuts without exchanging the nested holes',async()=>{
  const circle=(x,r)=>({center:[x,0,0],radius:r,clockwise:false})
  const line=x=>({start:[x,-4,0],end:[x,4,0],bulge:0})
  for(const h of [-Number.MIN_VALUE,0,Number.MIN_VALUE]){
    const curves=[circle(1,1),circle(2,2),line(0),line(h),
      circle(1,.25),circle(3,.25),circle(0,8),
      {start:[2,0,0],end:[0,0,0],bulge:1},
      {...circle(2,2),startAngle:Math.PI,endAngle:0,clockwise:true}]
    const {network:g}=await computeAuditedAlgebraicNetwork(curves)
    assert.deepEqual(await computeAlgebraicNetwork(curves),g)
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],
      h<0?[13,13,6]:h===0?[11,12,6]:[17,21,9])

    // Resolve every expected source interval as a directed half-edge.
    const outgoing=new Map(),where=new Map(),next=new Map()
    const start=k=>k&1?g.edges[k>>1].to:g.edges[k>>1].from
    for(const [i,e] of g.edges.entries())for(const u of e.uses){
      const key=u.source+'/'+u.half
      if(!outgoing.has(key))outgoing.set(key,new Map())
      const m=outgoing.get(key),k=2*i+Number(u.reverse)
      assert(!m.has(start(k)))
      m.set(start(k),k)
    }
    function chain(source,half){
      const m=outgoing.get(source+'/'+half)
      const ends=new Set([...m.values()].map(k=>start(k^1)))
      const first=[...m.keys()].filter(v=>!ends.has(v))
      assert.equal(first.length,1)
      const path=[]
      for(let k=m.get(first[0]);k!==undefined;k=m.get(start(k^1))){
        assert(path.length<m.size)
        path.push(k)
      }
      assert.equal(path.length,m.size)
      return path
    }
    for(const [id,w] of g.walks.entries())for(const [j,k] of w.entries()){
      assert(!where.has(k))
      where.set(k,id)
      next.set(k,w[(j+1)%w.length])
    }
    assert.equal(where.size,2*g.edges.length)
    const lo=[chain(0,0),chain(1,0)],hi=[chain(0,1),chain(1,1)]
    const axis=chain(2),slice=chain(3)
    assert.deepEqual(chain(7),hi[0])
    assert.deepEqual(chain(8,0),hi[1].slice().reverse().map(k=>k^1))
    assert.equal(axis.length,2)
    assert.equal(slice.length,h<0?1:h===0?2:5)
    if(!h)assert.deepEqual(slice,axis)
    for(const a of [...lo,...hi])assert.equal(a.length,h>0?2:1)
    if(h>0){
      // Bottom to top: outer lower, inner lower, inner upper, outer upper.
      assert.deepEqual(slice.slice(1).map(start),[lo[1][1],lo[0][1],hi[0][1],hi[1][1]].map(start))
    }

    // Equal tangent rays are separated by signed curvature.
    const fan=[hi[0].at(-1)^1,hi[1].at(-1)^1,axis[1],axis[0]^1,lo[1][0],lo[0][0]]
    assert.equal(new Set(fan.map(start)).size,1)
    for(const [j,k] of fan.entries())assert.equal(next.get(k^1),fan[(j+fan.length-1)%fan.length])

    // The far side of each support bounds the face containing its satellite.
    const holes=shell=>g.faces.find(f=>f.shell===shell).holes
    for(const i of [0,1])assert.deepEqual(holes(where.get(hi[i][0])),[where.get(chain(i+4,0)[0]^1)])
    const guard=chain(6,0)[0]
    assert.deepEqual(holes(null),[where.get(guard^1)])
    const exterior=new Set([where.get(axis[0]),where.get(slice[0])])
    assert.equal(exterior.size,h<0?2:1)
    assert.deepEqual(new Set(holes(where.get(guard))),exterior)
  }
})
