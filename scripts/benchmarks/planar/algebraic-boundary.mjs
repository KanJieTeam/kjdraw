// Run with KJDRAW_CGAL set to the standalone oracle. Writes a new report only.
import {computeAlgebraicBoolean} from '../../../packages/kjdraw-sdk/src/index.js'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {checkCells,checkRoots} from './algebraic-graph-check.mjs'
import {algebraicContacts} from './algebraic-contacts.mjs'
import {majorCases} from './major-arcs.mjs'
import {seamCases} from './major-seams.mjs'
import {cutCases} from './major-cut-cases.mjs'
import {arrangementCases} from './arrangement-cases.mjs'
import {references} from './arrangement.mjs'
import {assess} from './arrangement-check.mjs'
import {project} from './algebraic-projection.mjs'

assert.equal(process.argv.length,3,'Supply a new report filename')
assert(process.env.KJDRAW_CGAL,'Set KJDRAW_CGAL')
const exe=resolve(process.env.KJDRAW_CGAL)
const hash=x=>createHash('sha256').update(x).digest('hex')
const files=['algebraic-graph-check','algebraic-projection','algebraic-boundary'].map(f=>'./'+f+'.mjs')
for (const f of ['planar-contours','geometry/arc-certificate','geometry/planar-certificate','geometry/algebraic-boundary']) {
  files.push('../../../packages/kjdraw-sdk/src/'+f+'.js')
}
const hashes=()=>Object.fromEntries(files.map(f=>[f,hash(readFileSync(new URL(f,import.meta.url)))]))
files.push('../../../packages/kjdraw-sdk/src/geometry/contour-wasm.js','../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm')
const versions=hashes(),oracleSha256=hash(readFileSync(exe))
const ring=vs=>({closed:true,vertices:vs.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
const original=[...arrangementCases()]
const refs=references(exe,original)
assert.equal(hash(readFileSync(exe)),oracleSha256)
const summary={}, rows=[]
const suites={
  arrangement:original, contacts:[...algebraicContacts()], major:majorCases(), seams:seamCases(),
  cuts:cutCases().map(request=>({request})),
}
for(const [name,cases] of Object.entries(suites)){
  const counts=summary[name]={cases:cases.length,checked:0,refused:0,failed:0,projectedCGAL:0,collapsed:0,
    fixturesSha256:hash(cases.map(f=>JSON.stringify(f.request)+'\n').join(''))}
  for(const f of cases){
    const q=f.request
    const row={suite:name,id:q.id??f.id,request:q}
    try {
      const raw=await computeAlgebraicBoolean({operation:q.operation,contours:q.contours.map(ring),tolerance:q.tolerance})
      const g=row.graph=JSON.parse(JSON.stringify(raw))
      row.slabs=checkCells(q,g)
      if(name==='contacts'){
        const {holes,exteriors,collapsedPair,witness}=f.expected
        assert.equal(g.loops.length,holes+exteriors)
        assert.equal(g.holes.filter(Boolean).length,holes)
        if(witness.count===2)checkRoots(g,witness)
        if(collapsedPair)counts.collapsed++
      }
      if(name==='arrangement'){
        const oracle=refs[f.oracle.id]
        const projected=project(q,g)
        row.projectionAdjustments=projected.adjustments
        assert.deepEqual(g.holes,projected.contours.map(r=>r.hole))
        row.comparison=assess(f,oracle.retry?.restored??oracle.raw,projected)
        assert.equal(row.comparison.status,'verified_checked')
        counts.projectedCGAL++
      }
      counts.checked++
    }catch(err){
      if(err.details?.status==='refused')counts.refused++
      else counts.failed++
      row.error=err.message
      process.exitCode=1
    }
    rows.push(row)
  }
  console.log(name,counts)
}
assert.deepEqual(versions,hashes())
assert.deepEqual(Object.values(summary).map(s=>s.cases),[1968,276,88,222,1440])
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.geometry.algebraic.v1',
  node:process.version,versions,oracleSha256,summary,oracles:refs,rows})+'\n',{flag:'wx'})
