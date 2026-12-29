import {test} from 'node:test'
import assert from 'node:assert/strict'
import {computeJoinedAlgebraicNetwork as join,computeAuditedAlgebraicNetwork as audit} from '../packages/kjdraw-sdk/src/index.js'

const line=(x,y,u,v)=>({start:[x,y,0],end:[u,v,0],bulge:0})
const budget=e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget'
const invalid=e=>e.details?.code==='invalid_input'
const u=2**-52
const pencils=Array.from({length:32},(_,i)=>i<16
  ?line(1,1,2,2+2*i*u)
  :line(1,1+u,2,(i-16)*u))

async function threshold(curves,axis,cuts,maxSubdivisions) {
  const o={axis,cuts,maxSubdivisions,refineCuts:true}
  const result=await join(curves,o)
  assert.ok(Object.isFrozen(result))
  assert.equal(result.blocks,2*cuts.length)
  assert.deepEqual(result.network,(await audit(curves)).network)
  await assert.rejects(join(curves,{...o,maxSubdivisions:maxSubdivisions-1}),budget)
  return result.network
}

test('an exact midpoint separates contacts that adjacent input doubles cannot separate',async()=>{
  // 192 crossings before the midpoint, eight on it and 56 after.
  // Left interior charge is 32 + 2*192 + 3 + 25.
  const cuts=[1,1+u]
  const graph=await threshold(pencils,'x',cuts,444)
  assert.deepEqual([graph.points.length,graph.edges.length,graph.faces.length],[290,544,256])
  for (const refineCuts of [false,undefined]) {
    await assert.rejects(join(pencils,{axis:'x',cuts,refineCuts,maxSubdivisions:444}),budget)
  }
})

for(const [lo,hi] of [[0,Number.MIN_VALUE],[-Number.MIN_VALUE,0],[1,1+u],[-1-u,-1],
  [1e9-2**-23,1e9],[-1e9,-1e9+2**-23]]) {
  test('exact midpoint on a crossing at '+lo+' .. '+hi,async()=>{
    const curves=[line(lo,0,hi,1),line(hi,0,lo,1)]
    const graph=await threshold(curves,'x',[lo,hi],7)
    assert.deepEqual([graph.points.length,graph.edges.length],[5,4])
  })
}

test('retain original levels and charge each side of a coincident midpoint',async()=>{
  await threshold([line(0,-1,0,1)],'x',[-1,1,3],5)
  await threshold([],'y',[-1,0,1],2)
})

test('snapshot refinement options and reject malformed requests before construction',async()=>{
  const cuts=[1,1+u],o={axis:'x',cuts,refineCuts:true,maxSubdivisions:444}
  for(const v of ['true',1,null,{},[]]) await assert.rejects(join(pencils,{...o,refineCuts:v}),invalid)
  for(const bad of [[1],[1,1],[1+u,1],[1,,2],[1,Infinity]]) await assert.rejects(join(pencils,{...o,cuts:bad}),invalid)
  const result=join(pencils,o)
  cuts.pop()
  o.refineCuts=false
  o.maxSubdivisions=1
  assert.equal((await result).blocks,4)
})

test('half a subnormal shifts a fence away from a vertical segment at 500 million',async()=>{
  const curves=[line(-1,0,1e9,0),line(5e8,1,5e8,2)]
  for (const x of [-Number.MIN_VALUE,Number.MIN_VALUE]) await threshold(curves,'x',[x,1e9],6)
  await threshold(curves,'x',[0,1e9],8)
})
