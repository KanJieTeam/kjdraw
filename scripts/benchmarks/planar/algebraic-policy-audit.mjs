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
const code=readFileSync(file,'utf8'),match='this.occupied = occupied;'
assert.equal(code.split(match).length,2)
const edited=code.replace(match,'this.occupied = occupied || globalThis.dz(group);')
const hooks=registerHooks({load(u,c,next){return u===uri(file)?{format:'module',source:edited,shortCircuit:true}:next(u,c)}})
const {computeAuditedAlgebraicNetwork:run}=await import(uri(root+'planar-contours.js'))
hooks.deregister()
const rows=[]
for(const bits of [96,192,384])for(const rev of [false,true])for(const order of [false,true])for(const mode of ['control','occupied','all','exceptFirst']){
 const d=2**(-12-bits),t=2**(-24-bits)
 const arc=(x,y,r,a,b)=>({center:[x,y,0],radius:r,startAngle:rev?b:a,endAngle:rev?a:b,clockwise:rev})
 const distant=arc(10,10,1,0,Math.PI/2)
 const host=arc(d*d,0,1,t,Math.PI/2)
 const guest=arc(1,2*d,d*d,0,Math.PI/2)
 const input=[distant,...order?[guest,host]:[host,guest]]
 const row={bits,rev,order,mode,hits:0}
 globalThis.dz=group=>{if(mode==='all'||(mode==='exceptFirst'&&group!==0)){row.hits++;return true} return false}
 try{
  const {network:g}=await run(input,{maxAngularBits:bits,angularContacts:mode==='occupied'?'occupied':'support',angularWitness:'compact'})
  const b=g.angleBounds[order?2:1],p=g.points[rev?b.end:b.start],k=BigInt(-g.exponent)
  const w=BigInt(p.w),R=w<<k
  const x=BigInt(p.x)-(R>>BigInt(2*(bits+12))),y=BigInt(p.y)
  assert.equal(x*x+y*y,R*R)
  row.crossed=y<<BigInt(bits+12)>R+x
  row.status='ok';row.policy=g.angularContacts??'support';row.bitsUsed=b.bits
 }catch(e){if(!e.details)throw e;row.status=e.details.code;row.reason=e.details.reason}
 rows.push(row)
}
const files=['planar-contours.js','geometry/angular-cuts.js','geometry/algebraic-boundary.js','geometry/network-motion.js','geometry/network-source.js','geometry/network-directed.js']
const baseline=Object.fromEntries(files.map(n=>[n,hash(root+n)]))
console.log(Object.entries(Object.groupBy(rows,r=>[r.mode,r.status,r.policy,r.reason,r.crossed])).map(([k,v])=>[k,v.length]))
writeFileSync(process.argv[2],JSON.stringify({rows,baseline},null,2)+'\n',{flag:'wx'})