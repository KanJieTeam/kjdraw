// Node 22. Public synthetic sources only. Each run creates a new report.
import assert from 'node:assert/strict'
import { angleNetworkCases, mixedAngleCases } from './algebraic-arc-cases.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {circleNetworkCases} from './algebraic-circle-cases.mjs'
import {algebraicNetworkCases} from './algebraic-network-cases.mjs'
import {orthogonalNetworkCases,checkOrthogonalNetwork} from './orthogonal-network.mjs'
import {checkNetwork} from './algebraic-network-check.mjs'

function* mixed(){
  let seed=81293
  const next=n=>{ seed=(Math.imul(1664525,seed)+1013904223)>>>0; return (seed>>>8)%n }
  const keys=[-4,-2,-1,-.75,-.125,0,0,.25,.5,1,1.5,4]
  for(let i=0;i<320;i++){
    const raw=[], n=1+next(12)
    const d=i%3===2 ? 99000000 : 0
    while(raw.length<n){
      const x=next(7)+d,y=next(7)-d,a=next(7)+d,b=next(7)-d
      if(x!==a || y!==b)raw.push([x,y,keys[next(keys.length)],a,b])
    }
    if(i%4===0){
      const [x,y,k,u,v]=raw[0]
      raw.push([u,v,-k,x,y])
    }
    yield {id:'mixed/'+i,raw}
  }
}

assert.equal(process.argv.length,3,'Supply a fresh report filename')
const hash=b=>createHash('sha256').update(b).digest('hex')
const files=['algebraic-arc-cases','algebraic-circle-cases','algebraic-graph-check','algebraic-network-check','algebraic-network-cases',
  'orthogonal-network','algebraic-networks'].map(f=>'./'+f+'.mjs')
for(const f of ['assets/kjcontour.wasm','planar-contours.js','geometry/contour-wasm.js','geometry/algebraic-boundary.js',
  'geometry/angular-interval.js','geometry/angular-cuts.js','geometry/arc-certificate.js','geometry/planar-certificate.js']) files.push('../../../packages/kjdraw-sdk/src/'+f)
const versions=()=>Object.fromEntries(files.map(f=>[f,hash(readFileSync(new URL(f,import.meta.url)))]))
const before=versions(),summary={},rows=[]
const suites={analytic:algebraicNetworkCases(),grid:orthogonalNetworkCases(),mixed:mixed(),circles:circleNetworkCases(),angles:angleNetworkCases(),mixedAngles:mixedAngleCases()}
for(const [suite,cases] of Object.entries(suites)){
  const stats=summary[suite]={checked:0,refused:0,failed:0}
  const ids=new Set()
  for(const fixture of cases){
    const {raw,id,expected}=fixture
    assert(!ids.has(id))
    ids.add(id)
    const row={suite,id,raw,expected}
    try{
      const request=raw.map(s=>Array.isArray(s)?{start:[s[0],s[1],0],end:[s[3],s[4],0],bulge:s[2]}:s)
      const text=JSON.stringify(await computeAlgebraicNetwork(request))
      const graph=JSON.parse(text)
      row.graphSha256=hash(text)
      if (graph.angleBounds) row.angleBits=Math.max(...graph.angleBounds.map(t=>Math.max(t.startBits??t.bits,t.endBits??t.bits)))
      row.check=checkNetwork(raw,graph)
      row.counts=[graph.points.length,graph.edges.length,graph.faces.length-1]
      if(expected)assert.deepEqual(row.counts,expected)
      if(suite==='grid')row.grid=checkOrthogonalNetwork(fixture,graph)
      row.status='checked'
    }catch(error){
      row.error=error.message
      row.status=error.details?.status==='refused'?'refused':'failed'
      if(stats[row.status]<4)console.error(suite,id,row.error)
      process.exitCode=1
    }
    stats[row.status]++
    rows.push(row)
  }
  console.log(suite,stats)
}
assert.equal(rows.length,222+512+320+70+284+512)
assert.deepEqual(before,versions())
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.algebraic-networks-bench.v1',
  node:process.version,versions:before,summary,rows})+'\n',{flag:'wx'})
