// Cross-check the closed network API on the same mixed line/bulge
// inputs as the independent CGAL projection corpus. No angle proxies
// are converted to bulges for this comparison.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {computeAlgebraicNetworkRegion} from '../../../packages/kjdraw-sdk/src/index.js'
import {closedNetworkCases,checkClosedNetwork} from './algebraic-closed-cases.mjs'
import {checkNetworkRegion} from './algebraic-network-region-check.mjs'
import {arrangementCases} from './arrangement-cases.mjs'
import {references} from './arrangement.mjs'
import {assess} from './arrangement-check.mjs'
import {project} from './algebraic-projection.mjs'

const hash=x=>createHash('sha256').update(x).digest('hex')
assert.equal(process.argv.length,3,'Supply a fresh output file')
assert.ok(process.env.KJDRAW_CGAL,'Set KJDRAW_CGAL to the standalone adapter')
const exe=resolve(process.env.KJDRAW_CGAL)
const sdk='../../../packages/kjdraw-sdk/src/'
const files=['algebraic-closed','algebraic-closed-cases','algebraic-network-region-check',
  'algebraic-network-check','algebraic-graph-check','algebraic-projection',
  'arrangement-cases','arrangement','arrangement-check'].map(k=>'./'+k+'.mjs')
for (const key of ['planar-contours','geometry/algebraic-boundary','geometry/angular-cuts',
  'geometry/angular-interval','geometry/arc-certificate','geometry/planar-certificate','geometry/contour-wasm'])
  files.push(sdk+key+'.js')
files.push(sdk+'assets/kjcontour.wasm')
const versions=()=>Object.fromEntries(files.map(p=>[p,hash(readFileSync(new URL(p,import.meta.url)))]))
const before=versions(), oracleSha256=hash(readFileSync(exe))

function operand(ring){
  return {fillRule:'evenodd',curves:ring.map(([x,y,bulge],i)=>{
    const [u,v]=ring[(i+1)%ring.length]
    return {start:[x,y,0],end:[u,v,0],bulge}
  })}
}

// Read each selected dart from its first original support. Its orientation
// combines the source-use flag and the direction of the selected dart.
function projection(q,{network,loops}){
  const count=q.contours[0].length,edges=[]
  const rings=loops.map(loop=>loop.map(d=>{
    const edge=network.edges[d>>1], use=edge.uses[0]
    const ring=Number(use.source>=count)
    edges.push({from:d&1?edge.to:edge.from,to:d&1?edge.from:edge.to,
      ring,index:use.source-ring*count,reverse:use.reverse!==Boolean(d&1)})
    return edges.length-1
  }))
  return project(q,{points:network.points,exponent:network.exponent,edges,loops:rings})
}

const original=[...arrangementCases()], refs=references(exe,original)
const rows=[], summary={analytic:0,projectedCGAL:0,refused:0,failed:0}
async function run(id,request,check) {
  const row={id,input:hash(JSON.stringify(request))}
  try {
    const text=JSON.stringify(await computeAlgebraicNetworkRegion(request))
    row.graph=hash(text)
    row.status=check(JSON.parse(text),row)
  } catch(error) {
    row.status=error.details?.status==='refused'?'refused':'failed'
    row.message=error.message
    process.exitCode=1
  }
  summary[row.status]++
  rows.push(row)
}
for (const f of closedNetworkCases()) await run(f.id,f.request,g=>{
  checkClosedNetwork(f,g)
  return 'analytic'
})
for (const f of original) {
  const q=f.request, request={operation:q.operation,operands:q.contours.map(operand)}
  await run(f.id??q.id,request,(g,row)=>{
    checkNetworkRegion(request,g)
    const oracle=refs[f.oracle.id]
    const projected=projection(q,g)
    row.projectionAdjustments=projected.adjustments
    const result=assess(f,oracle.retry?.restored??oracle.raw,projected)
    assert.equal(result.status,'verified_checked')
    return 'projectedCGAL'
  })
}
assert.equal(hash(readFileSync(exe)),oracleSha256)
assert.deepEqual(versions(),before)
assert.equal(rows.length,2224)
console.log(summary)
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.geometry.closed-networks.v1',
  node:process.version,versions:before,oracleSha256,summary,oracles:refs,rows})+'\n',{flag:'wx'})
