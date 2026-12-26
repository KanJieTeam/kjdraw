// Standalone large-input regressions. Use Node 22+ and a fresh filename.
// Node --expose-gc allows collection between independent samples.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {computeAlgebraicNetwork,computeAlgebraicRegion,computeAlgebraicSequence} from '../../../packages/kjdraw-sdk/src/index.js'
import {largeNetworkInput,checkLargeNetwork} from './algebraic-large-network.mjs'
import {arcPairInput,checkArcPair,wheelNetworkInput,checkWheelNetwork} from './algebraic-wheel-network.mjs'
import {stripArcInput,checkStripArc} from './algebraic-arc-strip.mjs'
import {coaxialUpperArcInput,checkCoaxialUpperArcs} from './algebraic-coaxial-upper-arcs.mjs'
import {sectionNetworkInput,checkSectionNetwork} from './algebraic-section-network.mjs'
import {coaxialNetworkInput,checkCoaxialNetwork} from './algebraic-large-coaxial-network.mjs'
import {largeWindingCases,largeWindingLimits,checkLargeWinding} from './algebraic-large-winding.mjs'
import {concurrentNetworkInput,checkConcurrentNetwork} from './algebraic-concurrent-network.mjs'
import {fanNetworkInput,checkFanNetwork} from './algebraic-fan-network.mjs'

assert.equal(process.argv.length,3,'Supply a new report filename')
const files=['./algebraic-large.mjs','./algebraic-large-network.mjs','./algebraic-large-winding.mjs','./algebraic-large-coaxial-network.mjs','./algebraic-section-network.mjs','./algebraic-wheel-network.mjs','./algebraic-coaxial-upper-arcs.mjs',
  './algebraic-phase-check.mjs','./algebraic-arc-strip.mjs',
  './algebraic-concurrent-network.mjs','./algebraic-fan-network.mjs',
  ...['assets/kjcontour.wasm','planar-contours.js','geometry/contour-wasm.js','geometry/arc-certificate.js',
    'geometry/planar-certificate.js','geometry/algebraic-boundary.js','geometry/angular-interval.js','geometry/angular-cuts.js']
    .map(f=>'../../../packages/kjdraw-sdk/src/'+f)]
const hash=data=>createHash('sha256').update(data).digest('hex')
const versions=()=>Object.fromEntries(files.map(f=>[f,hash(readFileSync(new URL(f,import.meta.url)))]))
const before=versions(),rows=[],summary={checked:0,budgetRejected:0,refused:0,failed:0}
async function run(id,q,check,over=false) {
  const calculate=Array.isArray(q)?computeAlgebraicNetwork:q.steps?computeAlgebraicSequence:computeAlgebraicRegion
  const row={id,inputSha256:hash(JSON.stringify(q))}
  try{
    const start=performance.now()
    const g=await calculate(q)
    row.solveMs=performance.now()-start
    assert.ok(!over,'expected a budget refusal')
    const text=JSON.stringify(g)
    row.bytes=Buffer.byteLength(text)
    row.graphSha256=hash(text)
    row.check=check(JSON.parse(text))
    row.status='checked'
  }catch(e){
    row.reason=e.message
    if(over && e.details?.code==='unsupported_geometry' &&
      (over==='input' ? /vertices|curves/.test(e.details.reason) : /subdivision/.test(e.details.reason))){
      row.status='budgetRejected'
    }else{
      row.status=e.details?.status==='refused'?'refused':'failed'
      process.exitCode=1
    }
  }
  rows.push(row)
  summary[row.status]++
  console.log(id,row.status,row.solveMs??row.reason)
}
for(const [label,make,check,n,options] of [
  ['plates',largeNetworkInput,checkLargeNetwork,4000,{}],
  ['plates-rotated',largeNetworkInput,checkLargeNetwork,4096,{far:true,rotate:true}],
  ['coaxial',coaxialNetworkInput,checkCoaxialNetwork,32768,{far:true}],
  ['coaxial-rotated',coaxialNetworkInput,checkCoaxialNetwork,32768,{rotate:true,far:true}],
  ['section',sectionNetworkInput,checkSectionNetwork,4001,{}],
  ['section-pockets',sectionNetworkInput,checkSectionNetwork,4001,{mode:'pockets',groups:11,twist:true,far:true}],
  ['split-near',arcPairInput,checkArcPair,32768,{mode:'near',far:true}],
  ['wheel-overlap',wheelNetworkInput,checkWheelNetwork,16384,{duplicate:true,cover:true,semis:true,circle:true,diameter:true,secant:true,far:true}],
  ['arc-strip',stripArcInput,checkStripArc,65536,{far:true,tilt:'unique'}],
  ['arc-strip-copy',stripArcInput,checkStripArc,65536,{duplicate:true,tilt:'cycle'}],
  ['upper-coaxial',coaxialUpperArcInput,checkCoaxialUpperArcs,32768,{}],
  ['wheel-limit',wheelNetworkInput,checkWheelNetwork,131072,{}],
  ['wheel-duplicates',wheelNetworkInput,checkWheelNetwork,65536,{duplicate:true}],
  ['split-tangent',arcPairInput,checkArcPair,65536,{mode:'tangent'}],
  ['split-cross',arcPairInput,checkArcPair,32768,{mode:'cross'}],
  ['split-gap',arcPairInput,checkArcPair,32768,{mode:'gap',far:true}],
  ['section-max',sectionNetworkInput,checkSectionNetwork,65536,{}],
  ['section-frame',sectionNetworkInput,checkSectionNetwork,8192,{mode:'frame',groups:17,twist:true,rotate:true}],
  ['junction',concurrentNetworkInput,checkConcurrentNetwork,65536,{alternate:true,rational:true}],
  ['junction-transverse',concurrentNetworkInput,checkConcurrentNetwork,32767,{rational:true,rotate:true,cross:true}],
  ['rays',fanNetworkInput,checkFanNetwork,131072,{cross:false,alternate:true}],
  ['rays-transverse',fanNetworkInput,checkFanNetwork,43690,{cross:true,rotate:true,alternate:true}],
]){
  await run(label,make(n,options),g=>check(n,g,options))
  globalThis.gc?.()
}
for(const test of largeWindingCases(true)){
  await run(test.id,test.request,g=>{
    checkLargeWinding(test,g)
    return {loops:g.loops.length,edges:g.edges.length}
  })
  globalThis.gc?.()
}
for(const test of largeWindingLimits()){
  await run(test.id,test.request,null,test.id==='input-budget'?'input':'subdivision')
  globalThis.gc?.()
}
await run('junction-over',concurrentNetworkInput(65537),null,'subdivision')
assert.deepEqual(before,versions())
assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
console.log(summary)
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.large-arrangements.v1',node:process.version,
  versions:before,summary,maxRssKiB:process.resourceUsage().maxRSS,rows})+'\n',{flag:'wx'})
