import test from 'node:test'
import assert from 'node:assert/strict'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyCorrespondence} from './algebraic-audit-correspondence-proof.mjs'
import {verifyRoutes} from './algebraic-audit-route-proof.mjs'
import {replayRecord} from './algebraic-audit-replay.mjs'

const point=(x,y,w=1n)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})

// On x²+y²=25 the arc from (3,-4) to (3,4) via the east pole has
// bulge 1/2. Starting and ending at x=-3 instead gives the major arc
// of bulge 2. The first and third atoms have no angular source at all.
function sample(exponent,major,reverse) {
  const unit=2**exponent,x=major?-3:3,k=major?2:.5,s=reverse?-1:1
  const arc={center:[0,0,0],radius:5*unit,startAngle:0,endAngle:2**-120,clockwise:false}
  const raw=[arc,[x*unit,-4*s*unit,s*k,x*unit,4*s*unit]]
  const q=1n<<121n,p=point(5n*(q*q-1n),10n*q,q*q+1n)
  const points=[point(5,0),p,point(x,-4),point(x,4)]
  const sources=[arc,{start:[x*unit,-4*s*unit,0],end:[x*unit,4*s*unit,0],bulge:s*k}]
  const carrier=()=>({source:1,reverse})
  const graph={schema:'kjdraw.algebraic-network.v1',exponent,points,sources,
    angleBounds:[{source:0,start:0,end:1,startExact:true,endExact:false,bits:96}],
    edges:[{from:2,to:0,uses:[carrier()]},
      {from:0,to:1,uses:[carrier(),{source:0,half:1,reverse:false}]},
      {from:1,to:3,uses:[carrier()]}],
    walks:[[0,2,4,5,3,1]],faces:[{shell:null,holes:[0]}]}
  const evidence=auditNetwork(raw,graph)
  return JSON.parse(JSON.stringify({raw,graph,evidence}))
}

test('the same displacement controls a neighboring bulge atom without any angular use',()=>{
  for (const exponent of [-1074,-7,27]) for (const major of [false,true])
    for (const reverse of [false,true]) {
      const row=sample(exponent,major,reverse)
      assert.deepEqual(row.evidence.correspondence,{
        routes:[{source:0,path:[2]},{source:1,path:reverse?[5,3,1]:[0,2,4]}],
        vertices:[{id:1,tip:1}],edges:[{edge:1,tip:1},{edge:2,tip:1}],
        upper:{mantissa:'5',exponent:exponent-93},
      })
      replayRecord(row)
      row.evidence.correspondence.edges.pop()
      assert.throws(()=>verifyCorrespondence(row.raw,row.graph,row.evidence),/atomic edge bounds/)
    }
})

test('the same endpoints and turn sign do not identify a carrier circle',()=>{
  for (const major of [false,true]) for (const reverse of [false,true]) {
    const {raw,graph,evidence}=sample(-1074,major,reverse)
    const k=raw[1][2]
    for (const other of [1/k,k*(1+Number.EPSILON)]) {
      graph.sources[1].bulge=raw[1][2]=other
      assert.throws(()=>verifyCorrespondence(raw,graph,evidence),/support|route/)
    }
  }
})

test('a valid path cannot move the fixed destination of its bulge',()=>{
  const {raw,graph,evidence}=sample(-7,false,false)
  // Extend the angular source up to the carrier end. Reassign all
  // references coherently to isolate the stationary endpoint invariant.
  graph.angleBounds[0].end=evidence.angles[1].id=3
  graph.edges[2].uses.push({source:0,half:1,reverse:false})
  const c=evidence.correspondence
  c.routes[0].path.push(4)
  c.vertices[0].id=3
  c.edges.shift()
  evidence.uses++
  verifyRoutes(raw,graph,evidence)
  assert.throws(()=>verifyCorrespondence(raw,graph,evidence),/moving fixed end/)
})
