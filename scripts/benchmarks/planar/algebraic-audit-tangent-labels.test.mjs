import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {tangentLabels} from './algebraic-audit-tangent-labels.mjs'
import {verifyTangentLabels} from './algebraic-audit-tangent-proof.mjs'

const point=(x,y,w=1,u=0,v=0,r=0)=>({
  x:String(x),y:String(y),w:String(w),u:String(u),v:String(v),r:String(r),
})
const edge=(from,to,source,reverse=false)=>({from,to,uses:[{source,reverse}]})

// Each fixture is a tree. Supply both the projection and the signed labels
// by hand, including the positive representatives of all singleton groups.
function check({raw,points,edges,walk,projection,before,after=before}) {
  const sources=raw.map(([x,y,bulge,s,t])=>({start:[x,y,0],end:[s,t,0],bulge}))
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources,points,edges,
    walks:[walk],faces:[{shell:null,holes:[0]}]}
  const network=auditNetwork(raw,graph)
  const expected={before,after:after.slice()}
  const verify=labels=>verifyTangentLabels(raw,graph,network,projection,labels)
  verify(structuredClone(expected))
  assert.deepEqual(tangentLabels(raw,graph,network,projection),expected)
  return (phase,values,why)=>{
    const forged=structuredClone({...expected,[phase]:values})
    assert.throws(()=>verify(forged),phase+' '+why)
  }
}

test('clockwise arc shares the horizontal tangent at one end and an oblique ray at the other',()=>{
  // At O, h1 points west and h3,h4 east. The first two edges both end
  // at O. The vertical pair h7,h8 starts south and north respectively.
  // Center (0,-25/8) gives reverse tangent (7,24)/8 at P=(3,-4),
  // so h5 and h10 agree even though the outgoing curvatures differ.
  const xy=[[0,0],[-1,0],[2,0],[0,-1],[0,1],[3,-4],[10,20]]
  const labels=[1,2,3,-2,-2,6,7,8,-8,10,6,12]
  const reject=check({
    raw:[[-1,0,0,2,0],[0,-1,0,0,1],[0,0,-.5,3,-4],[3,-4,0,10,20]],
    points:xy.map(([x,y])=>point(x,y)),
    edges:[edge(1,0,0),edge(2,0,0,true),edge(0,5,2),edge(3,0,1),edge(0,4,1),edge(5,6,3)],
    walk:[3,2,4,10,11,5,7,6,1,0,8,9],
    projection:{points:xy,bulges:[0,0,-.5,0,0,0]},before:labels,
  })
  for (const phase of ['before','after']) {
    reject(phase,labels.with(2,2),'westward rays at different vertices')
    reject(phase,labels.with(4,5),'split off a tangent arc')
    reject(phase,labels.with(7,2).with(8,-2),'merge perpendicular groups')
    reject(phase,labels.with(3,2),'opposite rays marked equal')
    reject(phase,labels.with(10,-6),'equal rays marked opposite')
    reject(phase,labels.with(1,-4).with(3,4).with(4,4),'nonminimal representative')
    reject(phase,labels.with(0,-1),'negative singleton')
    reject(phase,labels.with(0,0),'zero label')
    reject(phase,labels.with(0,'1'),'nonnumeric label')
    reject(phase,labels.slice(0,-1),'missing label')
    reject(phase,[...labels,13],'extra label')
  }
})

test('a vertical cut at (1/2,sqrt(3)/2) splits the clockwise semicircle into 120 and 60 degrees',()=>{
  // h1 and h2 follow opposite senses of (-sqrt(3),1). The rounded
  // magnitudes are nearest to 1/sqrt(3) and 2-sqrt(3). To check the
  // split exactly, reduce the dyadics modulo 7. The cut height is 1
  // and the outgoing bulges are 3 and 2. Multiplying each chord by
  // (1-i*k)^2 gives (6,3) and (5,1), with determinant 5 mod 7.
  const before=[1,2,-2,4,5,6,-6,8],after=[1,2,3,4,5,6,-6,8]
  const reject=check({
    raw:[[-1,0,-1,1,0],[.5,0,0,.5,1]],
    points:[point(-1,0),point(1,0,2,0,1,3),point(1,0),point(1,0,2),point(1,2,2)],
    edges:[edge(0,1,0),edge(1,2,0),edge(3,1,1),edge(1,4,1)],
    walk:[6,7,2,3,5,4,1,0],
    projection:{points:[[-1,0],[.5,0.8660254037844386],[1,0],[.5,0],[.5,1]],
      bulges:[-0.5773502691896257,-0.2679491924311227,0,0]},
    before,after,
  })
  reject('before',after,'rounded split applied to the exact cut')
  reject('after',before,'original arc tangent retained after rounding')
})

test('rounding one third joins two lines at the origin and breaks the continuation at the cut',()=>{
  // c=(2^54-1)/(3*2^54) is the nearest double to 1/3. At O the
  // outgoing slopes c and 1/3 become equal. At (1,c) the two slopes
  // become c and (1-c)/2, distinct because 3*c is exactly below 1.
  const d=1n<<54n,n=(d-1n)/3n,c=1/3
  const before=[1,2,3,4,-4,6,7,8,-8,10],after=[1,2,-2,4,5,6,7,8,-8,10]
  const reject=check({
    raw:[[-1,-c,0,0,0],[0,0,0,3,1],[1,0,0,1,1]],
    points:[point(-d,-n,d),point(0,0),point(3,1,3),point(3,1),point(1,0),point(1,1)],
    edges:[edge(0,1,0),edge(1,2,1),edge(2,3,1),edge(4,2,2),edge(2,5,2)],
    walk:[8,9,4,5,7,6,3,1,0,2],
    projection:{points:[[-1,-c],[0,0],[1,c],[3,1],[1,0],[1,1]],bulges:[0,0,0,0,0]},
    before,after,
  })
  reject('before',after,'move the parallel pair to the wrong vertex')
  reject('after',before,'preserve the pair count with stale labels')
})
