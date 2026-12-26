// Node 22. Files contain synthetic input parameters and graph digests.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {computeAlgebraicBoolean,computeAlgebraicRegion} from '../../../packages/kjdraw-sdk/src/index.js'
import {checkDenseComb,denseCombCases} from './algebraic-dense-comb.mjs'
import {denseCircleCases,denseCircleCase,denseCircleInput,checkDenseCircles} from './algebraic-dense-circles.mjs'

assert.equal(process.argv.length,3,'Supply a fresh report filename')
const hash=data=>createHash('sha256').update(data).digest('hex')
const files=['./algebraic-dense.mjs','./algebraic-dense-comb.mjs','./algebraic-dense-circles.mjs',
  ...['assets/kjcontour.wasm','planar-contours.js','geometry/contour-wasm.js',
    'geometry/algebraic-boundary.js','geometry/arc-certificate.js','geometry/planar-certificate.js']
    .map(f=>'../../../packages/kjdraw-sdk/src/'+f)]
const versions=()=>Object.fromEntries(files.map(f=>[f,hash(readFileSync(new URL(f,import.meta.url)))]))
const before=versions(),rows=[],summary={}
const ring=p=>({closed:true,vertices:p.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
const suites={
  // The original 54-tooth requests run in algebraic-stress, never count twice.
  comb:denseCombCases([72,96,[17,23],[53,71],[91,67]]),
  large:[...denseCombCases([127])].filter(row=>row.id.split('/')[1]==='0'),
  circular:[...denseCircleCases(),denseCircleCase(256)],
}
for (const [suite,fixtures] of Object.entries(suites)) {
  const stats=summary[suite]={checked:0,refused:0,failed:0}
  for (const fixture of fixtures) {
    const {id,request}=fixture
    const row={suite,id,inputSha256:hash(JSON.stringify(request))}
    try {
      const start=performance.now()
      const g=suite==='circular' ? await computeAlgebraicRegion(denseCircleInput(fixture)) :
        await computeAlgebraicBoolean({...request,contours:request.contours.map(ring)})
      row.solveMs=performance.now()-start
      const json=JSON.stringify(g)
      row.bytes=Buffer.byteLength(json)
      row.graphSha256=hash(json)
      const graph=JSON.parse(json)
      row.check=suite==='circular' ? checkDenseCircles(fixture,graph) : checkDenseComb(fixture,graph)
      row.status='checked'
    } catch(e) {
      row.status=e.details?.status==='refused'?'refused':'failed'
      row.reason=e.message
      process.exitCode=1
      console.error(id,row.reason)
    }
    stats[row.status]++
    rows.push(row)
  }
  console.log(suite,stats)
}
assert.equal(new Set(rows.map(row=>row.id)).size,69)
assert.equal(rows.length,69)
assert.deepEqual(before,versions())
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.algebraic-dense.v1',
  node:process.version,versions:before,summary,rows})+'\n',{flag:'wx'})
