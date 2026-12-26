// Independent regression checks for closed walks and exact expression evaluation.
import {computeAlgebraicRegion,computeAlgebraicSequence} from '../../../packages/kjdraw-sdk/src/index.js'
import {checkRegionCells,checkSequenceCells} from './algebraic-graph-check.mjs'
import {algebraicCircleCases} from './algebraic-circle-cases.mjs'
import {algebraicRegionCases,crossingWalks} from './algebraic-region-cases.mjs'
import {algebraicSequenceCases} from './algebraic-sequence-cases.mjs'
import {orthogonalRegionCases,checkOrthogonalRegion} from './orthogonal-region.mjs'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

assert.equal(process.argv.length,3,'Supply a new report filename')
const sdk='../../../packages/kjdraw-sdk/src/'
const files=['algebraic-circle-cases','algebraic-regions','algebraic-region-cases','algebraic-sequence-cases',
  'orthogonal-region','algebraic-graph-check'].map(n=>'./'+n+'.mjs')
for(const f of ['assets/kjcontour.wasm','geometry/algebraic-boundary.js','geometry/planar-certificate.js',
    'geometry/arc-certificate.js','geometry/contour-wasm.js','planar-contours.js'])files.push(sdk+f)
const hash=b=>createHash('sha256').update(b).digest('hex')
const versions=()=>Object.fromEntries(files.map(f=>[f,hash(readFileSync(new URL(f,import.meta.url)))]))
const before=versions(), rows=[], summary={}
const ring=points=>!Array.isArray(points)?points:({closed:true,vertices:points.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
const groups={analytic:algebraicRegionCases(),grid:orthogonalRegionCases(),walks:crossingWalks(),program:algebraicSequenceCases(),circles:algebraicCircleCases()}
for(const [group,cases] of Object.entries(groups)){
  const stats=summary[group]={checked:0,refused:0,failed:0,steps:0}
  const ids=new Set()
  for (const fixture of cases) {
    const {id,request:q,expected}=fixture
    assert(!ids.has(id))
    ids.add(id)
    const row={group,id,request:q,expected}
    const input={...q,operands:q.operands.map(o=>({...o,contours:o.contours.map(ring)}))}
    try {
      const compute=q.steps ? computeAlgebraicSequence : computeAlgebraicRegion
      const text=JSON.stringify(await compute(input))
      const graph=JSON.parse(text)
      row.graphSha256=hash(text)
      row.slabs=(q.steps ? checkSequenceCells : checkRegionCells)(q,graph)
      const holes=graph.holes.filter(Boolean).length
      row.counts=[graph.loops.length-holes,holes]
      if(expected)assert.deepEqual(row.counts,expected)
      if(group==='grid'){
        row.grid=checkOrthogonalRegion(fixture,graph)
        assert.equal(row.grid.exteriors,row.grid.components)
      }
      row.status='checked'
      stats.steps+=q.steps?.length??1
    }catch(error) {
      row.status=error.details?.status==='refused'?'refused':'failed'
      row.error=error.message
      if(stats[row.status]<4)console.log(group,id,row.error)
      process.exitCode=1
    }
    stats[row.status]++
    rows.push(row)
  }
  console.log(group,stats)
}
assert.equal(rows.length,864+1280+192+115+584)
assert.deepEqual(versions(),before)
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.algebraic-regions-bench.v1',
  node:process.version,versions:before,summary,rows})+'\n',{flag:'wx'})
