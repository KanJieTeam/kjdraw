// Independent exact-coordinate regressions, outside the original A-E scores.
import {spawnSync} from 'node:child_process'
import {writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {runContourWasm} from '../../../packages/kjdraw-sdk/src/geometry/contour-wasm.js'
import {assess} from './arrangement-check.mjs'

const tolerance=1e-7
const operations=['union','intersection','difference']

export function * orthogonalCases() {
  // The teeth stay disjoint within each comb. The second comb is rotated.
  for (const origin of [0,99000000]) {
    const vertex=(x,y)=>[origin+x,-origin+y,0]
    const box=(x,u)=>[vertex(x,0),vertex(u,0),vertex(u,1),vertex(x,1)]
    for (const gap of [-(2**-22),-(2**-25),0,2**-25,2**-22]) {
      for(const operation of operations) {
        const contours=[box(0,1),box(1+gap,2)]
        const refuse=operation==='intersection' && gap<0 && -gap<=tolerance
        yield {request:{id:'gap-'+origin+'-'+gap+'-'+operation,operation,contours,tolerance},refuse}
      }
    }
    for (const teeth of [2,4,8,12,15]) for (const shift of [0.25,0.5,1.25]) {
      const side=teeth*4
      const comb=transform=>{
        const points=[[-2,-2],[side+1,-2],[side+1,-1]]
        for(let j=teeth-1;j>=0;j--) {
          const x=4*j+shift
          points.push([x+1,-1],[x+1,side],[x,side],[x,-1])
        }
        points.push([-2,-1])
        return points.map(([x,y])=>transform(x,y))
      }
      const contours=[comb(vertex),comb((x,y)=>vertex(y,x)).reverse()]
      for (const operation of operations) {
        yield {request:{id:'comb-'+origin+'-'+teeth+'-'+shift+'-'+operation,operation,contours,tolerance}}
      }
    }
  }
}

export async function evaluate(run,oracle) {
  const fixtures=[...orthogonalCases()]
  const rows=[]
  for(let i=0;i<fixtures.length;i+=12) {
    const batch=fixtures.slice(i,i+12)
    const input=batch.map(f=>JSON.stringify(f.request)+'\n').join('')
    const p=spawnSync(oracle,[],{input,encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:16*1024*1024})
    if(p.error || p.status!==0)throw p.error??Error('CGAL failed')
    const reference=p.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line))
    if(reference.length!==batch.length) throw Error('CGAL row count mismatch')
    for(const [j,{request,refuse}] of batch.entries()) {
      const {id,...payload}=request
      const ref=reference[j]
      let result
      try{result=await run(payload)}
      catch(e){
        if(!e.message.startsWith('Contour operation refused:'))throw e
        result={refusal:e.message}
      }
      const verdict=assess({request,oracle:request},ref,result)
      // Report historical refusals separately. A positive narrow strip
      // also needs an exact equality certificate at the original tolerance.
      const expectedRefusal=!!(refuse && ref.area>0 && result.refusal?.includes('collapsed a boundary edge') && !verdict.errors.oracle)
      const checked=verdict.status==='verified_checked' &&
        (!refuse || verdict.shortLineProof?.status==='verified_exact')
      rows.push({id,expectedRefusal,checked,exteriors:ref.exteriors,holes:ref.holes,...verdict,
        ...(!expectedRefusal&&!checked ? {request,result}: {})})
    }
  }
  return {total:rows.length,checked:rows.filter(r=>r.checked).length,
    expectedRefusals:rows.filter(r=>r.expectedRefusal).length,
    failed:rows.filter(r=>!r.checked&&!r.expectedRefusal).length,rows}
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const oracle=process.env.KJDRAW_CGAL
  if(!oracle||!process.argv[2])throw Error('Set KJDRAW_CGAL and supply a new output filename')
  const result=await evaluate(runContourWasm,oracle)
  const hash=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
  const report={schema:'kjdraw.geometry.orthogonal.v1',wasmSha256:hash(new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url)),oracleSha256:hash(oracle),...result}
  writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  const {rows,...summary}=report
  console.log(summary)
  if(report.failed || report.expectedRefusals)process.exitCode=1
}
