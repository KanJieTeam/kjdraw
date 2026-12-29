import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  computeAlgebraicNetwork as plain,
  computeAuditedAlgebraicNetwork as audited,
  computeAlgebraicNetworkRegion as region
} from '../packages/kjdraw-sdk/src/index.js'

const segment=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const diameter=segment(-2,0,2,0)
const reverse=segment(2,0,-2,0)
const axis=segment(0,-2,0,2)
const disk={center:[0,0,0],radius:1,clockwise:false}
const refuse=e=>e.details?.code==='unsupported_geometry' && e.details.reason==='subdivision budget'
const count=g=>g.edges.reduce((a,e)=>a+e.uses.length,0)
const recover=Array.from({length:8},(_,i)=>({...disk,startAngle:0,endAngle:-(20.25+i/128)*2**-96,clockwise:true}))
const barrier=segment(.75,-20.125*2**-96,1.25,-20.125*2**-96)
const grid={maxAngularBits:96,contactRecovery:'grid'}

for(const [name,curves,expected,policy={}] of [
  ['proper crossing',[diameter,axis],4],
  ['opposite copies',[diameter,reverse,axis],6],
  ['overlap and T junction',[diameter,segment(0,0,3,0),segment(1,0,1,1)],7],
  ['three lines at a point',[diameter,axis,segment(-1,-1,1,1)],6],
  ['circle and diameter',[disk,diameter],5],
  ['circle and tangent',[disk,segment(-1,1,1,1)],5],
  ['coincident carriers',[disk,segment(-1,0,1,0,1),segment(1,0,-1,0,1)],4],
  ['one angular arc split across a pole',[{...disk,startAngle:-.25,endAngle:.25}],2],
  ['grid recovery',[...recover,barrier,segment(1,-.5,1,.5)],50,grid]
]){
  test('network use budget counts '+name,async()=>{
    const graph=await plain(curves,policy)
    assert.equal(count(graph),expected)
    for(const fn of [plain,audited]){
      const output=await fn(curves,{...policy,maxSubdivisions:expected})
      assert.deepEqual(output.network??output,graph)
      await assert.rejects(fn(curves,{...policy,maxSubdivisions:expected-1}),refuse)
    }
  })
}

test('network capacity is validated before accepting an otherwise empty request',async()=>{
  for(const cap of [0,-1,.5,1.5,1048577,NaN,Infinity,null,false,'131072',1n,{}]){
    await assert.rejects(audited([],{maxSubdivisions:cap}),e=>
      e.details?.code==='invalid_input' && e.details.reason==='invalid maxSubdivisions')
  }
})

test('capacity is local to each pending build and independent of the input copy',async()=>{
  const input=[diameter,axis]
  const options={maxSubdivisions:4}
  const works=audited(input,options)
  options.maxSubdivisions=3
  const fails=assert.rejects(audited(input,options),refuse)
  const more=plain(input,{maxSubdivisions:1048576})
  const [a,,b]=await Promise.all([works,fails,more])
  assert.deepEqual(a.network,b)
  assert.deepEqual(await plain(input),b)
  assert.equal(count(await plain([axis],{maxSubdivisions:1})),1)
})

test('region operands share one directed use budget',async()=>{
  const operands=[0,1].map(x=>({curves:[{center:[x,0,0],radius:1,clockwise:false}],fillRule:'nonzero'}))
  const input={operation:'union',operands}
  assert.deepEqual(await region(input,{maxSubdivisions:8}),await region(input))
  await assert.rejects(region(input,{maxSubdivisions:7}),refuse)
})
