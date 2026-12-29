import assert from 'node:assert/strict'
import test from 'node:test'
import {piece,compare} from '../packages/kjdraw-sdk/src/geometry/arc-certificate.js'
import {branchContact} from '../packages/kjdraw-sdk/src/geometry/network-contact.js'
import {computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

const p=(x,y)=>({x:BigInt(x),y:BigInt(y)})
const support=(x,y,u,v,k=0)=>piece(p(x,y),p(u,v),0,BigInt(k),1n)
const disk=(x,y,r)=>support(x-r,y,x+r,y,1)
const value=(a,b=0,r=0,w=1)=>({a:BigInt(a),b:BigInt(b),r:BigInt(r),w:BigInt(w)})
const x=p=>({a:p.x,b:p.u,r:p.r,w:p.w})
const y=p=>({a:p.y,b:p.v,r:p.r,w:p.w})
function roots(a,b,expected){
  for(const pair of [[a,b],[b,a]]){
    const result=branchContact(...pair)
    if(expected===undefined){ assert.equal(result,undefined);continue }
    assert.equal(result.length,expected.length)
    result.sort((p,q)=>compare(x(p),x(q))||compare(y(p),y(q)))
    for(const [i,point] of result.entries()){
      assert.ok(point.w>0n&&point.r>=0n)
      assert.ok(compare(x(point),expected[i][0])===0)
      assert.ok(compare(y(point),expected[i][1])===0)
    }
  }
}

test('independent line contacts use endpoints even if a cached direction is corrupted',()=>{
  const l={...support(0,1,2,0),dx:0n,dy:0n}
  roots(l,support(0,0,2,2),[[value(2,0,0,3),value(2,0,0,3)]])
  roots(l,support(-2,2,4,-1),undefined)
  roots(l,support(0,2,2,1),[])
  roots(l,support(2,4,2,-4),[[value(2),value(0)]])
})

test('independent secants and non-axis tangents retain every distinct support contact',()=>{
  const circle=disk(0,0,5)
  roots(circle,support(-1,7,7,1),[[value(3),value(4)]])
  roots(circle,support(-1,2,1,2),[[value(0,-1,21),value(2)],[value(0,1,21),value(2)]])
  roots(circle,disk(0,6,5),[[value(-4),value(3)],[value(4),value(3)]])
  roots(circle,disk(6,8,5),[[value(3),value(4)]])
  roots(circle,disk(3,0,2),[[value(5),value(0)]])
  roots(circle,disk(0,0,4),[])
  roots(circle,support(-4,3,4,3,2),undefined)
})

test('two secants contribute two shared cuts and a bounded face in both audit sizes',async()=>{
  for(const extra of [0,128]){
    const line=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
    const data=[line(-5,0,5,0,-1),line(-7,3,8,3),
      ...Array.from({length:extra},(_,i)=>line(30,i,32,i))]
    const {network:g,audit}=await computeAuditedAlgebraicNetwork(data)
    assert.equal(audit.method,extra?'indexed-pairs':'all-pairs')
    assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[6+2*extra,6+extra,2])
    const degree=new Uint32Array(g.points.length)
    for(const e of g.edges){degree[e.from]++;degree[e.to]++}
    assert.equal(degree.filter(d=>d===4).length,2)
  }
})

test('a subgrid endpoint may not move across a fixed support contact',async()=>{
  for(const side of [1,-1]){
    const t=side*2**-116
    const arc={center:[0,0,0],radius:1,startAngle:t,endAngle:side,clockwise:side<0}
    const line={start:[0,2*t,0],end:[2,2*t,0],bulge:0}
    const options={angularWitness:'compact',maxAngularBits:96}
    await assert.rejects(computeAuditedAlgebraicNetwork([arc,line],options),
      e=>e.details?.status==='refused'&&e.details.code==='precision_exhausted')
    const {network:g}=await computeAuditedAlgebraicNetwork([arc,line],{...options,maxAngularBits:192})
    assert.deepEqual([g.points.length,g.edges.length],[5,4])
  }
})
