import {computeAlgebraicNetwork as net} from '../../../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from './algebraic-network-check.mjs'
import assert from 'node:assert/strict'
const T=Math.PI*2,P=T/2,H=P/2,Q=P/4,tiny=Number.MIN_VALUE
const c=(x,y,radius,clockwise=false)=>({center:[x,y,0],radius,clockwise})
const a=(x,y,r,s,t,cw=false)=>({...c(x,y,r,cw),startAngle:s,endAngle:t})
const l=(x,y,u,v,k=0)=>[x,y,k,u,v]
const cv=s=>Array.isArray(s)?{start:[s[0],s[1],0],end:[s[3],s[4],0],bulge:s[2]}:s
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
assert.equal(process.argv.length,3,'Supply a new report filename')
const hash=data=>createHash('sha256').update(data).digest('hex')
const files=['./algebraic-angle-stress.mjs','./algebraic-network-check.mjs','./algebraic-graph-check.mjs',
 ...['assets/kjcontour.wasm','geometry/arc-certificate.js','geometry/algebraic-boundary.js',
 'geometry/angular-cuts.js','geometry/angular-interval.js','geometry/contour-wasm.js',
 'geometry/planar-certificate.js','planar-contours.js'].map(p=>'../../../packages/kjdraw-sdk/src/'+p)]
const versions=()=>Object.fromEntries(files.map(p=>[p,hash(readFileSync(new URL(p,import.meta.url)))]))
const before=versions(),rows=[], summary={checked:0,refused:0,failed:0}
async function run(raw,expected) {
 const row={id:rows.length,input:hash(JSON.stringify(raw))}
 try{
  const text=JSON.stringify(await net(raw.map(cv)))
  const graph=JSON.parse(text)
  row.graph=hash(text)
  row.sections=checkNetwork(raw,graph)
  if(expected) assert.deepEqual([graph.points.length,graph.edges.length,graph.faces.length,row.sections.components],expected)
  row.status='checked'
 }catch(error){
  row.status=error.details?.status==='refused'?'refused':'failed'
  row.message=error.message
  row.raw=raw
  process.exitCode=1
 }
 summary[row.status]++
 rows.push(row)
}
const buf=new DataView(new ArrayBuffer(8))
buf.setFloat64(0,T)
assert.equal(buf.getBigUint64(0),0x401921fb54442d18n)
const M=884279719003555n
assert.equal(Number(M)*2**-47,T)
assert.equal(M%3n,1n)
assert.equal(M%5n,0n)
assert.equal(T/5,176855943800711*2**-47)
assert.equal(T/10,176855943800711*2**-48)
for (const r of [1,2**-50,2**-500,2**-1022,tiny,1e9]) {
 for (const x of [0,1e9]) {
  const y=-x
  for (const t of [tiny,2**-1022,2**-200,2**-48,Number.MAX_VALUE]) {
   const A=a(x,y,r,t,Q)
   const B=a(x,y,r,t,Q,true)
   await run([A,B])
   await run([A,c(x,y,r),B])
   await run([A,B,l(-1e9,1e9,1e9,-1e9)])
   await run([A,B,l(1e9,-1e9,0,0,tiny)])
   await run([A,B,l(-1e9,1e9,1e9,-1e9,1e6)])
   await run([A,B,c(x,y,r===tiny?2*r:r/2)])
  }
 }
}
for (const k of [44,47,52,53,54,56,100,200,500,999,1022,1074]) for (const scale of [0,20,-100,-500]) {
 const t=2**-k, r=2**scale,d=r*t
 if(!d) continue
 for (const start of [2*t,2*t-2*t*Number.EPSILON,2*t+2*t*Number.EPSILON]) {
   const A=a(0,0,r,start,Q),B=a(r,d,d,H+2*t,3*Q)
   const D=c(r,d,d)
   await run([A,B])
   await run([A,D])
   await run([A,D,c(0,0,r)])
   await run([A,B,c(0,0,r),D])
   await run([A,B,l(r,0,r,2*d)])
   await run([A,B,l(r,0,0,r/t>1e9?1:r/t)])
 }
}
let seed=235377
const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed*2**-32*n)}
const choice=a=>a[rand(a.length)]
for (let i=0;i<2500;i++) {
 const unit=choice([1,2**-48,2**-500,2**-1022,2**-1074,2**27])
 const shift=choice([0,0,0,2**28])
 const xy=()=>shift+(rand(5)-2)*unit
 const angles=[tiny,2**-48,2**-48+2**-100,0,Q,H,P,3*Q,-Q,-H,-.1,.1,.2,.2+2**-55]
 const raw=[]
 for (let j=0; j<2+rand(7);j++) {
  const x=xy(),y=xy(),u=xy(),v=xy(),r=unit*(1+rand(3))
  let t=choice(angles),z=choice(angles)
  if(t===z)z=1
  const cw=!!rand(2)
  if(!j||rand(3)===0)raw.push(a(x,y,r,t,z,cw))
  else if(rand(3)===0 || (u===x && v===y))raw.push(c(x,y,r,cw))
  else raw.push(l(x,y,u,v,choice([0,1,-1,.5,-.5,2,-2,1e6,-1e6,2**-100,tiny])))
 }
 await run(raw)
}
// 72*72 distinct support pairs, no common contact. The first two
// narrow arcs have coincident 96-bit start proxies but both true
// starts lie after the intersection. This reaches cut-planning mode.
for (const k of [48,52]) {
 const n=72,t=2**-k, raw=[]
 for(let i=0;i<n;i++) {
  const near=i===n-1
  const lo=near?2*t:(i+1)/128,hi=near?1/256:(i+1)/128+1/256
  raw.push(a(0,0,1,lo,hi),a(1,t,t,H+lo,H+hi))
 }
 await run(raw,[4*n,2*n,1,2*n])
}


assert.equal(rows.length,3618)
assert.deepEqual(before,versions())
console.log(summary)
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.angular-stress.v1',
 node:process.version,versions:before,summary,rows})+'\n',{flag:'wx'})
