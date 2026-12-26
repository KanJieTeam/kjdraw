// Independent shape and equation controls for the unrounded native events.
import {computeAlgebraicBoolean} from '../../../packages/kjdraw-sdk/src/index.js'
import {algebraicJunctionCases, checkJunctionArcs} from './algebraic-junction-cases.mjs'
import {algebraicStressCases} from './algebraic-stress-cases.mjs'
import {checkDenseComb} from './algebraic-dense-comb.mjs'
import {checkCells} from './algebraic-graph-check.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
assert.equal(process.argv.length,3,'Supply a new report filename')
const hash=p=>createHash('sha256').update(readFileSync(new URL(p,import.meta.url))).digest('hex')
const files=['./algebraic-dense-comb.mjs','./algebraic-junction-cases.mjs','./algebraic-stress-cases.mjs',
  '../../../packages/kjdraw-sdk/src/geometry/planar-certificate.js',
  '../../../packages/kjdraw-sdk/src/geometry/arc-certificate.js',
  '../../../packages/kjdraw-sdk/src/planar-contours.js','./algebraic-graph-check.mjs','./algebraic-stress.mjs',
  '../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',
  '../../../packages/kjdraw-sdk/src/geometry/contour-wasm.js',
  '../../../packages/kjdraw-sdk/src/geometry/algebraic-boundary.js']
const versions=()=>Object.fromEntries(files.map(f=>[f,hash(f)]))
const before=versions(),rows=[],counts={}
const ring=p=>({closed:true,vertices:p.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
function* cases(){ yield* algebraicStressCases(); yield* algebraicJunctionCases() }
for(const row of cases()){
  const {kind,request,expected}=row
  const stats=counts[row.suite]??={checked:0,invalidRejected:0,budgetRejected:0,refused:0,failed:0}
  try {
    const g=await computeAlgebraicBoolean({...request,contours:request.contours.map(ring)})
    assert.equal(kind,'simple','accepted control')
    const reopened=JSON.parse(JSON.stringify(g))
    if(row.id.startsWith('oversize/') || row.id.startsWith('subdivision-limit/'))row.comb=checkDenseComb(row,reopened)
    else row.slabs=checkCells(request,reopened)
    const holes=g.holes.filter(Boolean).length
    row.counts=[g.loops.length-holes,holes]
    if(row.expectedArcs)row.arcCounts=checkJunctionArcs(row,g)
    row.points=g.points.length
    if(expected)assert.deepEqual(row.counts,expected)
    row.status='checked'
  }catch(e){
    row.reason=e.message
    const code=e.details?.code
    row.status=kind==='invalid'&&code==='invalid_input'?'invalidRejected':
      e.details?.status==='refused'?'refused':'failed'
  }
  if(row.status==='failed'||row.status==='refused'){
    if(!stats[row.status])console.log(row.id,row.reason)
    process.exitCode=1
  }
  stats[row.status]++
  rows.push(row)
}
assert.deepEqual(before,versions())
assert.equal(rows.length,1134+792+12+12)
assert.equal(rows.filter(r=>r.id.startsWith('subdivision-limit/') && r.status==='checked').length,12)
console.log(counts)
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.algebraic-stress.v1',node:process.version,
  versions:before,counts,rows})+'\n',{flag:'wx'})
