// Verify complete face partitions after JSON round trip at the span limit.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {denseCircleCase} from './algebraic-dense-circles.mjs'
import {checkDenseNetwork} from './algebraic-dense-network.mjs'
import { concurrentNetworkInput, checkConcurrentNetwork } from './algebraic-concurrent-network.mjs'
import { coaxialCircles, irrationalCircles, checkCoaxialNetwork } from './algebraic-coaxial-network.mjs'
import { pencilNetworkInput, checkPencilNetwork } from './algebraic-pencil-network.mjs'
import { tipsNetworkInput, checkTipsNetwork } from './algebraic-tips-network.mjs'
import { fanNetworkInput, checkFanNetwork } from './algebraic-fan-network.mjs'
import { scanNetworkInput, checkScanNetwork } from './algebraic-scan-network.mjs'
import { nestedCircles, checkNestedNetwork } from './algebraic-nested-network.mjs'
import {gridNetworkInput,checkGridNetwork} from './algebraic-grid-network.mjs'

assert.equal(process.argv.length,3,'Supply a fresh report filename')
const hash=data=>createHash('sha256').update(data).digest('hex')
const files=['./algebraic-network-scale.mjs','./algebraic-scan-network.mjs','./algebraic-tips-network.mjs','./algebraic-coaxial-network.mjs','./algebraic-pencil-network.mjs','./algebraic-concurrent-network.mjs','./algebraic-dense-network.mjs',
  './algebraic-dense-circles.mjs','./algebraic-grid-network.mjs','./algebraic-fan-network.mjs','./algebraic-nested-network.mjs',
  ...['assets/kjcontour.wasm','planar-contours.js','geometry/contour-wasm.js',
    'geometry/angular-cuts.js','geometry/angular-interval.js',
    'geometry/algebraic-boundary.js','geometry/arc-certificate.js','geometry/planar-certificate.js']
    .map(f=>'../../../packages/kjdraw-sdk/src/'+f)]
const versions=()=>Object.fromEntries(files.map(f=>[f,hash(readFileSync(new URL(f,import.meta.url)))]))
const before=versions(),rows=[],summary={}
async function run(suite,id,request,verify) {
  const stats=summary[suite]??={checked:0,refused:0,failed:0}
  const row={suite,id,inputSha256:hash(JSON.stringify(request))}
  try {
    const start=performance.now()
    const graph=await computeAlgebraicNetwork(request)
    row.solveMs=performance.now()-start
    const text=JSON.stringify(graph)
    row.graphSha256=hash(text)
    row.bytes=Buffer.byteLength(text)
    row.check=verify(JSON.parse(text))
    row.status='checked'
  } catch(error) {
    row.status=error.details?.status==='refused'?'refused':'failed'
    row.reason=error.message
    process.exitCode=1
    console.error(id,row.reason)
  }
  stats[row.status]++
  rows.push(row)
}
for(const n of [90,91,128,256]){
  const request=denseCircleCase(n).request.operands[0].contours
  await run('circles','circle-network-'+n,request,g=>checkDenseNetwork(n,g))
}
for(const [n,options] of [
  [90,{holes:true}],[128,{rotate:true,holes:true}],
  [255,{rows:256}],[255,{rows:256,extra:1,rotate:true}],
]){
  await run('grid','grid-network-'+n+'-'+JSON.stringify(options),gridNetworkInput(n,options),
    g=>checkGridNetwork(n,g,options))
}
for(const n of [354,1024]) {
  for(const kind of ['concentric','offset','seam','north','oblique','mixed']) {
    const request=nestedCircles(n,kind)
    await run('nested',kind+'-'+n,request,g=>checkNestedNetwork(request,g))
  }
}
for(const [n,options] of [
  [707,{cross:true}],[708,{cross:false}],[720,{cross:true}],[720,{cross:false}],
  [1024,{cross:true}],[1024,{cross:false}],[1024,{alternate:true,rotate:true}],
  [4095,{alternate:true,rotate:true}],
]){
  await run('fan','fan-'+n+'-'+JSON.stringify(options),fanNetworkInput(n,options),
    g=>checkFanNetwork(n,g,options))
}
for(const [n,options] of [
  [707,{}],[708,{}],[4096,{}],[708,{cross:true}],
  [708,{rational:true}],[1024,{rational:true,rotate:true}],
  [1024,{rational:true,cross:true}],[4095,{rational:true,cross:true,alternate:true,rotate:true}],
]){
  await run('concurrent','concurrent-'+n+'-'+JSON.stringify(options),concurrentNetworkInput(n,options),
    g=>checkConcurrentNetwork(n,g,options))
}
for(const [n,mode] of [
  [353,'ccw'],[354,'alternating'],[1024,'reversed'],[2048,'alternating'],
  [355,'irrational'],[1024,'irrational'],
]){
  const irrational=mode==='irrational'
  const input=irrational?irrationalCircles(n):coaxialCircles(n,mode)
  await run('coaxial','coaxial-'+n+'-'+mode,input,g=>checkCoaxialNetwork(input,g,irrational))
}
for(const [n,options] of [
  [707,{cross:false}],[708,{cross:false}],[708,{}],[708,{rotate:true,major:true,both:true}],
  [4096,{cross:false}],[4095,{}],[4095,{horizontal:true}],
  [4095,{rotate:true,major:true,both:true,alternate:true}],
]){
  await run('pencil','pencil-'+n+'-'+JSON.stringify(options),pencilNetworkInput(n,options),
    g=>checkPencilNetwork(n,g,options))
}
for(const [n,options] of [
  [4096,{mode:'chain'}],[4096,{mode:'gap'}],[4096,{mode:'overlap'}],
  [4096,{mode:'ulp',far:true}],[4096,{mode:'seam'}],
  [2048,{mode:'wrap',duplicate:true}],[2048,{mode:'micro-gap',far:true}],
  [1024,{mode:'micro-overlap',duplicate:true}],[512,{mode:'micro'}],
]){
  await run('angular','angular-'+n+'-'+JSON.stringify(options),tipsNetworkInput(n,options),
    g=>checkTipsNetwork(n,g,options))
}
for(const [n,options] of [
  [2048,{mode:'caps'}],[4096,{mode:'wires'}],[157,{mode:'forest'}],
  [157,{mode:'forest',rotate:true,far:true}],
]){
  await run('scan','scan-'+n+'-'+JSON.stringify(options),scanNetworkInput(n,options),
    g=>checkScanNetwork(n,g,options))
}
assert.deepEqual(before,versions())
console.log(summary)
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.network-scale.v1',
  node:process.version,versions:before,summary,rows})+'\n',{flag:'wx'})
