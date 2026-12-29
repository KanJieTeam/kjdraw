import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAuditedAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'
import {checkDirectedCover} from '../packages/kjdraw-sdk/src/geometry/network-directed.js'

const decode=p=>Object.fromEntries(Object.entries(p).map(([k,v])=>[k,BigInt(v)]))
const refused=reason=>e=>e.details?.code==='validation_failed' && e.details.reason===reason

test('an on-circle proxy within angular tolerance cannot move through a finite line after the sweep',async()=>{
  const t=2**-94
  for (const angularWitness of ['compact','dyadic']) {
    const raw=[{center:[0,0,0],radius:1,clockwise:false,startAngle:t,endAngle:.25},
      {start:[.5,3*t/4,0],end:[1.5,3*t/4,0],bulge:0}]
    const {network:g}=await computeAuditedAlgebraicNetwork(raw,{angularWitness})
    assert.equal(g.exponent,-96)
    assert.equal(g.points.length,4)
    const {start,end}=g.angleBounds[0]
    const p=g.points.map(decode)
    assert.ok(p[start].y>3n*p[start].w && p[end].y>3n*p[end].w)
    const copy=structuredClone(g)
    // In lifted units y=3 cuts the first quadrant of the unit circle.
    const d=1n<<96n,r=1n<<96n,x=r*(d*d-1n),y=2n*r*d,w=d*d+1n
    assert.equal(x*x+y*y,r*r*w*w)
    assert.ok(y<3n*w && 2n*x>r*w)
    copy.points[start]={x:String(x),y:String(y),u:'0',v:'0',r:'0',w:String(w)}
    checkDirectedCover(copy,copy.sources)
    assert.throws(()=>checkDirectedCover(copy,copy.sources,p),refused('changed encoded point'))
  }
})

test('the published vertex table preserves every homogeneous coefficient and its length',async()=>{
  const {network:g}=await computeAuditedAlgebraicNetwork([
    {center:[0,0,0],radius:2,clockwise:false},
    {start:[-3,1,0],end:[3,1,0],bulge:0},
  ])
  const p=g.points.map(decode)
  const i=p.findIndex(v=>v.r>0n && v.u!==0n)
  assert.ok(i>=0)
  checkDirectedCover(g,g.sources,p)
  for(const k of ['x','y','u','v','r','w']){
    const copy=structuredClone(g)
    copy.points[i][k]=String(p[i][k]+1n)
    assert.throws(()=>checkDirectedCover(copy,copy.sources,p),refused('changed encoded point'))
  }
  assert.throws(()=>checkDirectedCover(g,g.sources,p.slice(1)),refused('changed point count'))
})
