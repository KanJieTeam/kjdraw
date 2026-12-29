import {readFileSync,writeFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const url=p=>pathToFileURL(resolve(p)).href
const root='packages/kjdraw-sdk/src/'
const file=root+'geometry/network-join.js'
const orig=readFileSync(file,'utf8')
const changed=orig.replace('const graph = assemble(axis, exponent);','globalThis.wasClipped=true;const graph = assemble(axis, exponent);').replace('faces: regions','faces: globalThis.swapF(regions)').replace('            walks,\n            faces: globalThis','            walks: globalThis.swapW(walks),\n            faces: globalThis')
assert.ok(changed.includes('globalThis.swapW'))
const hook=registerHooks({load(u,c,next){return u===url(file)?{format:'module',source:changed,shortCircuit:true}:next(u,c)}})
const {computeJoinedAlgebraicNetwork:join}=await import(url(root+'planar-contours.js'))
hook.deregister()
const {checkPublishedNetwork:check}=await import(url('scripts/benchmarks/planar/algebraic-network-check.mjs'))
const {auditPublishedNetwork:audit}=await import(url('scripts/benchmarks/planar/algebraic-network-audit.mjs'))
const c=(x,y,radius,clockwise=false)=>({center:[x,y,0],radius,clockwise})
const rows=[]
for(const axis of ['x','y'])for(const reverse of [false,true])for(const shape of ['circle','annuli','angle','square','shared'])for(const fault of ['control','face','walk']){
 const line=(x,y,a,b)=>({start:[x,y,0],end:[a,b,0],bulge:0})
 const square=[line(-4,-4,4,-4),line(4,-4,4,4),line(4,4,-4,4),line(-4,4,-4,-4)]
 const src=shape==='square'?square:shape==='shared'?[...square,line(-4,-4,4,-4),line(4,4,-4,-4)]:shape==='circle'?[c(0,0,4)]:shape==='annuli'?[c(-10,0,6),c(-10,0,2,true),c(10,0,6,true),c(10,0,2)]:[c(0,0,6),{...c(0,0,2),startAngle:.4,endAngle:1.2}]
 if(reverse)src.reverse()
 globalThis.wasClipped=false
 const row={axis,reverse,shape,fault,hits:0}
 globalThis.swapF=faces=>{
   row.hits++
   if(fault!=='face')return faces
   const result=structuredClone(faces)
   if(shape==='annuli'){
     const [a,b]=result.filter(f=>f.shell!==null&&f.holes.length)
     ;[a.holes[0],b.holes[0]]=[b.holes[0],a.holes[0]]
   }else if(shape==='angle'){
     const f=result.find(f=>f.shell!==null)
     result[0].holes.push(f.holes.pop())
   }else{
     const [a,b]=result
     ;[a.holes[0],b.shell]=[b.shell,a.holes[0]]
   }
   return result
 }
 globalThis.swapW=walks=>{
   if(fault!=='walk')return walks
   const result=structuredClone(walks)
   ;[result[0][0],result[1][0]]=[result[1][0],result[0][0]]
   return result
 }
 try{
   const {network}=await join(src,{axis,cuts:[0]})
   row.status='accepted'
   for(const [name,verify] of Object.entries({audit,check})){
     try{verify(src.map(a=>a.center?a:[...a.start.slice(0,2),a.bulge,...a.end.slice(0,2)]),network);row[name]='pass'}catch(e){row[name]=e.message}
   }
 }catch(e){row.status=e.details?.code??e.message;row.detail=e.details?.reason}
 row.clipped=globalThis.wasClipped; rows.push(row)
}
const hash=createHash('sha256').update(orig).digest('hex')
console.log(Object.entries(Object.groupBy(rows,r=>[r.clipped,r.hits,r.fault,r.status,r.detail,r.audit,r.check])).map(([k,v])=>[k,v.length]))
writeFileSync(process.argv[2],JSON.stringify({hash,rows},null,2),{flag:'wx'})