import {registerHooks} from 'node:module'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const root='packages/kjdraw-sdk/src/'
const file=root+'geometry/angular-cuts.js'
const uri=f=>pathToFileURL(resolve(f)).href
const hash=f=>createHash('sha256').update(readFileSync(f)).digest('hex')
const code=readFileSync(file,'utf8'),match='this.compact = compact;'
assert.equal(code.split(match).length,2)
const edited=code.replace(match,'this.compact = compact || globalThis.dz(group);')
const hooks=registerHooks({load(u,c,next){return u===uri(file)?{format:'module',source:edited,shortCircuit:true}:next(u,c)}})
const {computeAuditedAlgebraicNetwork:run}=await import(uri(root+'planar-contours.js'))
hooks.deregister()
const rows=[]
for(const bits of [96,192,384])for(const rev of [false,true])for(const t of [1,1.1,2**(-24-bits)])for(const mode of ['control','compact','exceptFirst']){
 const arc=(x,y,r,a,b)=>({center:[x,y,0],radius:r,startAngle:rev?b:a,endAngle:rev?a:b,clockwise:rev})
 const input=[arc(10,10,1,0,Math.PI/2),arc(0,0,1,t,Math.PI/2)]
 const row={bits,rev,t,mode,hits:0}
 globalThis.dz=group=>{if(mode==='exceptFirst' && group!==0){row.hits++;return true} return false}
 try{
  const {network:g}=await run(input,{maxAngularBits:bits,angularWitness:mode==='compact'?'compact':'dyadic'})
  const b=g.angleBounds[1],p=g.points[rev?b.end:b.start]
  const w=BigInt(p.w),R=w<<BigInt(-g.exponent)
  const x=BigInt(p.x),y=BigInt(p.y)
  assert.equal(x*x+y*y,R*R)
  row.bitsUsed=b.bits
  row.ondyadic=(y<<BigInt(b.bits))%(x+R)===0n
  row.status='ok'
 }catch(e){if(!e.details)throw e;row.status=e.details.code;row.reason=e.details.reason}
 rows.push(row)
}
const files=['planar-contours.js','geometry/angular-cuts.js','geometry/algebraic-boundary.js','geometry/network-motion.js','geometry/network-source.js','geometry/network-directed.js']
const baseline=Object.fromEntries(files.map(n=>[n,hash(root+n)]))
console.log(Object.entries(Object.groupBy(rows,r=>[r.mode,r.status,r.reason,r.ondyadic])).map(([k,v])=>[k,v.length]))
writeFileSync(process.argv[2],JSON.stringify({rows,baseline},null,2)+'\n',{flag:'wx'})