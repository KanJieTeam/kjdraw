import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeAlgebraicNetwork,computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

// The 3-4-5 centers give an exact external contact at (3/5,4/5).
// For half-width 2^-34 both projections on the median chord normal
// lie strictly between offsets 4294967297 and 4294967298. A filter
// testing the inward integer ranges for real overlap loses the contact.
test('sub-grid angular trims retain a rational tangency and all left-face successors',async()=>{
  // 15 arcs exercise the strip filter. The other 49 segments are horizontal
  // so they cannot influence its median direction. Keep the all-arc path too.
  for(const count of [15,64])for(const width of [2**-34,2**-48])for(const clockwise of [false,true]){
    const delta=clockwise?-width:width
    const curves=Array.from({length:count},(_,i)=>{
      const angle=Math.atan2(4,3)+(i===1?Math.PI:0)
      return {center:i===1?[3,4,0]:[100*i,100*i,0],radius:i===1?4:1,
        startAngle:angle-delta,endAngle:angle+delta,clockwise}
    })
    for(let i=0;i<64-count;i++){
      curves.push({start:[50000+10*i,50000,0],end:[50002+10*i,50000,0],bulge:0})
    }
    const {network:g,audit,embedding}=await computeAuditedAlgebraicNetwork(curves)
    assert.deepEqual(await computeAlgebraicNetwork(curves),g)
    assert.deepEqual([g.exponent,g.points.length,g.edges.length,audit.uses,embedding.components],[0,129,66,66,63])
    assert.equal(g.faces.length,1)
    assert.equal(g.faces[0].shell,null)
    assert.equal(g.walks.length,63)
    assert.deepEqual(g.faces[0].holes.slice().sort((a,b)=>a-b),g.walks.map((_,i)=>i))
    const contacts=g.points.flatMap((p,i)=>{
      const eq=(x,u,n)=>{
        const a=BigInt(x)*5n-n*BigInt(p.w),b=BigInt(u)*5n
        return a*b<=0n&&a*a===b*b*BigInt(p.r)
      }
      return eq(p.x,p.u,3n)&&eq(p.y,p.v,4n)?[i]:[]
    })
    assert.equal(contacts.length,1)
    const [v]=contacts,bySource=new Map(g.angleBounds.map(t=>[t.source,t]))
    assert.equal(bySource.size,count)
    const tips=new Set(),outgoing=new Map(),next=new Map()
    for(let i=0;i<count;i++){
      const {start,end}=bySource.get(i)
      tips.add(start);tips.add(end)
    }
    const seen=new Set()
    for(const [i,e] of g.edges.entries()){
      assert.equal(e.uses.length,1)
      const {source,reverse}=e.uses[0]
      const [a,b]=reverse?[e.to,e.from]:[e.from,e.to]
      const d=2*i+Number(reverse)
      if(source>=count){
        for(const [idx,tip] of [[a,'start'],[b,'end']]){
          const p=g.points[idx],[x,y]=curves[source][tip]
          assert.equal(BigInt(p.x),BigInt(p.w)*BigInt(x))
          assert.equal(BigInt(p.y),BigInt(p.w)*BigInt(y))
          assert.ok(!BigInt(p.r)||(!BigInt(p.u)&&!BigInt(p.v)))
          tips.add(idx)
        }
        next.set(d,d^1);next.set(d^1,d)
        seen.add(source)
        continue
      }
      const {start,end}=bySource.get(source)
      if(source<2){
        assert.ok((a===start&&b===v)||(a===v&&b===end))
        const forward=(a===v)!==clockwise
        outgoing.set(2*source+Number(forward),a===v?d:d^1)
        next.set(a===v?d:d^1,a===v?d^1:d)
      }else{
        assert.deepEqual([a,b],[start,end])
        next.set(d,d^1);next.set(d^1,d)
      }
      seen.add(source)
    }
    assert.equal(tips.size,128)
    assert.ok(!tips.has(v))
    assert.equal(seen.size,64)
    assert.equal(outgoing.size,4)
    // NW germs: B clockwise then A counterclockwise. SE reverses
    // the curvature order. Use the predecessor of the incoming twin.
    const ccw=[2,1,0,3].map(k=>outgoing.get(k))
    ccw.forEach((d,i)=>next.set(d^1,ccw.at(i-1)))
    assert.equal(next.size,132)
    for(const row of g.walks){
      assert.ok(row.length)
      for(let j=0;j<row.length;j++){
        assert.equal(next.get(row[j]),row[(j+1)%row.length])
        assert.ok(next.delete(row[j]))
      }
    }
    assert.equal(next.size,0)
  }
})
