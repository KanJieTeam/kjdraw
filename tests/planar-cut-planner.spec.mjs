import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAuditedAlgebraicNetwork,computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

const line=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
function translatedArcs(curves) {
  // Vertically translated upper semicircles never meet, although their
  // support circles intersect. This activates the low-yield planner.
  for(let i=1;i<=7;i++)for(let j=0;j<63;j++)
    curves.push(line(-1000*i-100,j,-1000*i+100,j,-1))
}

test('late repeated cuts preserve a reversed source across reservation block splits',async()=>{
  const n=2048,curves=[line(3*n,0,0,0)]
  for(let j=0;j<n;j++) {
    if(j===1025)translatedArcs(curves)
    const x=3*(n-1-j)
    // Both strands hit the baseline at x+1/3. Each strand introduces
    // one new cut, but their common point splits the baseline only once.
    curves.push(line(x,-1,x+1,2),line(x+1,-4,x,2))
  }
  const {network:g,audit,embedding}=await computeAuditedAlgebraicNetwork(curves)
  const isolated=7*63
  assert.equal(embedding.components,isolated+1)
  assert.equal(g.faces.length,1)
  assert.equal(g.points.length,2*isolated+5*n+2)
  assert.equal(g.edges.length,isolated+5*n+1)
  assert.equal(audit.uses,g.edges.length)
  assert.equal(g.exponent,0)
  const visits=new Uint32Array(curves.length)
  const degree=new Uint8Array(g.points.length)
  let prior
  function check(id,numerator){
    const p=g.points[id]
    assert.ok(!BigInt(p.r)||(!BigInt(p.u)&&!BigInt(p.v)))
    assert.equal(BigInt(p.x)*3n,BigInt(numerator)*BigInt(p.w))
    assert.equal(BigInt(p.y),0n)
  }
  for(const e of g.edges) {
    assert.equal(e.uses.length,1)
    const {source,reverse}=e.uses[0]
    degree[e.from]++
    degree[e.to]++
    if(!source) {
      const [a,b]=reverse?[e.to,e.from]:[e.from,e.to]
      if(prior===undefined)check(a,9*n)
      else assert.equal(a,prior)
      check(b,visits[0]===n?0:9*(n-1-visits[0])+1)
      prior=b
    }
    visits[source]++
  }
  assert.equal(visits[0],n+1)
  for(let j=1;j<curves.length;j++)assert.equal(visits[j],curves[j].bulge?1:2)
  assert.equal(degree.filter(d=>d===6).length,n)
})

test('adjacent sections retain both irrational roots after repeated block boundaries',async()=>{
  const curves=[]
  translatedArcs(curves)
  const n=540,stem=curves.length
  curves.push(line(-10,1,n*8,1))
  for(let i=n-1;i>=0;i--)curves.push({center:[8*i,0,0],radius:2,clockwise:!!(i%2)})
  const {network:g}=await computeAuditedAlgebraicNetwork(curves)
  assert.deepEqual(await computeAlgebraicNetwork(curves),g)
  const chain=g.edges.filter(e=>e.uses[0].source===stem)
  assert.equal(chain.length,2*n+1)
  for(let j=0;j<2*n;j++) {
    assert.equal(chain[j].to,chain[j+1].from)
    const p=g.points[chain[j].to]
    const w=BigInt(p.w),r=BigInt(p.r),u=BigInt(p.u)
    assert.equal(BigInt(p.x),BigInt(8*(j>>1))*w)
    assert.equal(BigInt(p.y),w)
    assert.equal(BigInt(p.v),0n)
    assert.equal(u*u*r,3n*w*w)
    assert.equal(u>0n,!!(j%2))
  }
})
