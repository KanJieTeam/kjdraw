import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const uri=f=>pathToFileURL(resolve(f)).href
const {computeJoinedAlgebraicNetwork:join,computeAuditedAlgebraicNetwork:build}=await import(uri('packages/kjdraw-sdk/src/planar-contours.js'))
const {matchNetworks}=await import(uri('scripts/benchmarks/planar/algebraic-reference-match.mjs'))
const {checkNetwork}=await import(uri('scripts/benchmarks/planar/algebraic-network-check.mjs'))
const {auditNetwork}=await import(uri('scripts/benchmarks/planar/algebraic-network-audit.mjs'))
const rows=[]
for(const axis of ['x','y'])for(const sign of [-1,1])for(const rev of [false,true])for(const magnitude of [Number.MIN_VALUE,2**-50,.25,1,2,1e6]){
 const pt=(x,y)=>axis==='x'?[sign*y,x,0]:[x,sign*y,0]
 const arc={start:pt(rev?10:0,0),end:pt(rev?0:10,0),bulge:sign*(rev?-1:1)*(axis==='x'?-1:1)*magnitude}
 const line={start:pt(2e7,-1),end:pt(2e7,11)}
 const src=[arc,{...line,bulge:0}],raw=src.map(c=>[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)])
 const ref=(await build(src)).network
 for(const [role,cut] of [['away',Number.MIN_VALUE],['pole',0],['crown',-5*magnitude]]){
  if(role==='crown'&&cut<=-1)continue
  for(const limit of [1,2,3]){
   const row={axis,sign,rev,magnitude,role,cut:sign*cut,limit}
   try{
    const {network:g}=await join(src,{axis,cuts:[row.cut],maxSubdivisions:limit})
    matchNetworks(ref,g)
    checkNetwork(raw,g)
    auditNetwork(raw,g)
    row.status='accepted'
   }catch(e){
    if(!e.details)throw e
    row.status=e.details.reason
   }
   rows.push(row)
  }
 }
}
const sha=f=>createHash('sha256').update(readFileSync(f)).digest('hex')
writeFileSync(process.argv[2],JSON.stringify({script:sha(new URL(import.meta.url)),compiled:sha('packages/kjdraw-sdk/src/geometry/network-join.js'),rows},null,2)+'\n',{flag:'wx'})
console.log(Object.entries(Object.groupBy(rows,r=>[r.role,r.limit,r.status])).map(([k,v])=>[k,v.length]))