import {registerHooks} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const uri=f=>pathToFileURL(resolve(f)).href
const root='packages/kjdraw-sdk/src/'
const file=root+'geometry/network-slab-budget.js',file2=root+'geometry/network-join.js'
const hash=f=>createHash('sha256').update(readFileSync(f)).digest('hex')
const code=readFileSync(file,'utf8'),code2=readFileSync(file2,'utf8')
const a='if (owner.order(a, p) * owner.order(b, p) > 0) continue;'
const b='export async function joinAuditedSlabs(curves, axis, cuts, options, box) {'
assert.equal(code.split(a).length,2)
assert.equal(code2.split(b).length,2)
const mods=new Map([[uri(file),code.replace(a,'if(globalThis.dz.ignore()) continue; '+a)],
 [uri(file2),code2.replace(b,b+' cuts=globalThis.dz.physical(cuts);')]])
const hooks=registerHooks({load(u,c,next){return mods.has(u)?{format:'module',source:mods.get(u),shortCircuit:true}:next(u,c)}})
const {computeJoinedAlgebraicNetwork:join}=await import(uri(root+'planar-contours.js'))
hooks.deregister()
const rows=[]
for(const bits of [60,67,78,84])for(const axis of ['x','y'])for(const reverse of [false,true]){
 const t=2**-bits,h=axis==='x'?-t*t/2:t
 const arc={center:[axis==='x'?-1:0,0,0],radius:1,startAngle:reverse?1:t,endAngle:reverse?t:1,clockwise:reverse}
 for(const mode of ['fixed','midpoint','adaptive'])for(const inject of [false,true]){
  const opts={axis,cuts:mode==='midpoint'?[0,h*2].sort((a,b)=>a-b):[h]}
  if(mode==='adaptive')Object.assign(opts,{refineCuts:'adaptive',maxExtraCuts:0})
  if(mode==='midpoint')opts.refineCuts=true
  const row={bits,axis,reverse,mode,inject,h,hits:0}
  globalThis.dz={ignore(){if(mode==='fixed')return false;row.hits++;return inject},
    physical(cuts){row.hits++;return inject?[2*h]:cuts}}
  try{
   const {network:g}=await join([arc],opts)
   const bound=g.angleBounds[0],p=g.points[reverse?bound.end:bound.start]
   const k=axis==='x'?2*bits+1:bits,z=BigInt(p[axis])<<BigInt(k+g.exponent)
   assert.equal(p.u,'0');assert.equal(p.v,'0')
   const signed=axis==='x'?-z:z
   row.correct=signed>BigInt(p.w)
   row.status='ok'
   row.endpoint={p,exponent:g.exponent,bound}
  }catch(e){if(!e.details)throw e;row.status=e.details.code;row.reason=e.details.reason}
  rows.push(row)
 }
}
const files=['planar-contours.js','geometry/network-slab-budget.js','geometry/network-join.js']
const inventory=Object.fromEntries(files.map(n=>[root+n,hash(root+n)]))
console.log(Object.entries(Object.groupBy(rows,r=>[r.mode,r.inject,r.status,r.correct])).map(([k,v])=>[k,v.length]))
writeFileSync(process.argv[2],JSON.stringify({rows,inventory,script:hash(new URL(import.meta.url))},null,2)+'\n',{flag:'wx'})