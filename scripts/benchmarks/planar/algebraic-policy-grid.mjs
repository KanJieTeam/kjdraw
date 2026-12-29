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
const code=readFileSync(file,'utf8'),match='this.grid = grid;'
assert.equal(code.split(match).length,2)
const edited=code.replace(match,'this.grid = globalThis.dz(group,grid);')
const hooks=registerHooks({load(u,c,next){return u===uri(file)?{format:'module',source:edited,shortCircuit:true}:next(u,c)}})
const {computeAuditedAlgebraicNetwork:run}=await import(uri(root+'planar-contours.js'))
hooks.deregister()
const rows=[]
for (const bits of [96,192,384]) for(const s of [1,-1])for(const rev of [false,true])for(const mode of ['control','grid','force','suppress']){
 const arc=(x,a)=>({center:[x,0,0],radius:1,startAngle:rev?a:0,endAngle:rev?0:a,clockwise:(s<0)!==rev})
 const easy=arc(10,s),hard=Array.from({length:s>0?4:8},(_,i)=>arc(0,(i+1)*s*2**-bits/16))
 const input=mode==='suppress'?[...hard,easy]:[easy,...hard]
 const row={bits,s,rev,mode,hits:0}
 globalThis.dz=(group,grid)=>{
   if(mode==='force' && group!==0&&!grid){row.hits++;return true}
   if(mode==='suppress'&&group!==0&&grid){row.hits++;return false}
   return grid
 }
 try{
  const opts={maxAngularBits:bits}
  if(mode==='suppress'||mode==='grid')opts.contactRecovery='grid'
  const {network:g}=await run(input,opts)
  row.status='ok';row.size=[g.points.length,g.edges.length,g.faces.length]
  row.sites=[]
  for (const b of g.angleBounds) if(!input[b.source].center[0]){
    const p=g.points[rev?b.start:b.end]
    const R=BigInt(p.w)<<BigInt(-g.exponent), x=BigInt(p.x),y=BigInt(p.y)
    assert.equal(x*x+y*y,R*R)
    const den=s===1?R+x:R-y,n=s===1?y:x
    const t=n<<BigInt(b.endBits??b.startBits??b.bits)
    assert.equal(t%den,0n)
    row.sites.push(String(s===1?t/den:(1n<<BigInt(bits))-t/den))
  }
 }catch(e){if(!e.details)throw e;row.status=e.details.code;row.reason=e.details.reason}
 rows.push(row)
}
const files=['planar-contours.js','geometry/angular-cuts.js','geometry/algebraic-boundary.js','geometry/network-motion.js','geometry/network-source.js','geometry/network-directed.js']
const baseline=Object.fromEntries(files.map(n=>[n,hash(root+n)]))
console.log(Object.entries(Object.groupBy(rows,r=>[r.mode,r.status,r.reason,!!r.hits])).map(([k,v])=>[k,v.length]))
writeFileSync(process.argv[2],JSON.stringify({rows,baseline},null,2)+'\n',{flag:'wx'})