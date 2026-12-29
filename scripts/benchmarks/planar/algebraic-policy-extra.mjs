import {registerHooks} from 'node:module'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const url=name=>pathToFileURL(resolve(name)).href
const root='packages/kjdraw-sdk/src/'
const overrides=new Map()
for(const name of ['algebraic-boundary','network-join','network-motion','angular-cuts']){
 const path='geometry/'+name+'.js'
 let src=readFileSync((process.argv[3]??root)+'/'+path,'utf8')
 if(name==='angular-cuts'){
  const sep='this.compact = compact;'
  const parts=src.split(sep)
  assert.equal(parts.length,2)
  // Alter point selection only. Leave the declared compact flag unchanged.
  src=parts[0]+sep+parts[1].replaceAll('this.compact','(this.compact || globalThis.forceCompact(this.group))')
  src=src.replace('this.adjacent = adjacent;', 'this.adjacent = adjacent || globalThis.forceAdjacent(group);')
 }
 if(name==='algebraic-boundary'){
  const key="const expected = angularContacts === 'occupied'"
  assert.ok(src.includes(key))
  const gate=src.indexOf('checkPolicies();\n                '+key)
  const index=gate<0?src.indexOf(key):gate
  src=src.slice(0,index)+'globalThis.late(circles); '+src.slice(index)
 }
 overrides.set(url(root+path),src)
}
const hook=registerHooks({load(u,c,next){return overrides.has(u)?{format:'module',source:overrides.get(u),shortCircuit:true}:next(u,c)}})
const {computeAuditedAlgebraicNetwork:run}=await import(url(root+'planar-contours.js'))
hook.deregister()
const rows=[]
for(const bits of [96,192,384])for(const rev of [false,true])for(const t of [1,1.1])for(const mode of ['control','select','late','adjacent']){
 const a=(x,u)=>({center:[x,0,0],radius:1,startAngle:rev?Math.PI/2:u,endAngle:rev?u:Math.PI/2,clockwise:rev})
 const input=[a(10,0),a(0,t)]
 const row={bits,rev,t,mode,hits:0}
 globalThis.forceCompact=i=>mode==='select' && i!==0 && !!++row.hits
 globalThis.forceAdjacent=i=>mode==='adjacent' && i!==0 && !!++row.hits
 globalThis.late=owners=>{if(mode==='late'){row.hits++;owners[1].occupied=true}}
 try{
   const {network:g}=await run(input,{maxAngularBits:bits})
   const b=g.angleBounds[1],p=g.points[rev?b.end:b.start]
   const x=BigInt(p.x),y=BigInt(p.y),R=BigInt(p.w)<<BigInt(-g.exponent)
   assert.equal(x*x+y*y,R*R)
   row.ondyadic=(y<<BigInt((rev?b.endBits:b.startBits)??b.bits))%(x+R)===0n
   row.status='ok'
 }catch(e){if(!e.details)throw e;row.status=e.details.code;row.reason=e.details.reason}
 rows.push(row)
}
console.log(Object.entries(Object.groupBy(rows,r=>[r.mode,r.status,r.ondyadic,r.reason,!!r.hits])).map(([k,v])=>[k,v.length]))
writeFileSync(process.argv[2],JSON.stringify(rows,null,2),{flag:'wx'})
