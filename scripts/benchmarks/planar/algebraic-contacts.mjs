// Exact field witnesses for isolated contacts and collapsed pairs.
// Run with node algebraic-contacts.mjs new-report.json [repo] [WASM].
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const Q=1n<<54n, grid=x=>BigInt(x*2**54)
const dot=([x,y],[u,v])=>x*u+y*v
const sq=x=>x*x
const sub=(a,b)=>a.map((v,i)=>v-b[i])
const rot=([x,y])=>[-y,x]
const disk=([x,y],r,vertical=false)=>vertical?[[x,y-r,1],[x,y+r,1]]:[[x-r,y,1],[x+r,y,1]]
const reverse=p=>p.map((_,i)=>{
 const j=p.length-1-i
 return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
})
const frames=[([x,y])=>[x,y],([x,y])=>[-y,x],([x,y])=>[-x,-y],([x,y])=>[y,-x]]
const asWitness=(base,root,D,den)=>({
 count:D<0n?0:D===0n?1:2,base:base.map(String),root:root.map(String),
 radicand:String(D),denominator:String(den)
})
function disks(a,b){
 const p=a.slice(0,2).map(grid),q=b.slice(0,2).map(grid)
 const r=grid(a[2]),s=grid(b[2]),d=sub(q,p),S=dot(d,d)
 if(S===0n&&r===s)return ['same',{count:'coincident'}]
 assert.ok(S>0n && r>=s)
 const t=S+r*r-s*s,D=4n*r*r*S-t*t
 const relation=S>sq(r+s)?'gap':S===sq(r+s)?'external':
   S<sq(r-s)?'nested':S===sq(r-s)?'internal':'cross'
 return [relation,asWitness(p.map((x,i)=>2n*S*x+t*d[i]),rot(d),D,2n*S*Q)]
}
function clip(center,a,b){
 const p=a.slice(0,2).map(grid),d=sub(b.slice(0,2).map(grid),p)
 const v=sub(p,center.map(grid)),A=dot(d,d),B=dot(v,d),C=dot(v,v)-Q*Q
 const D=B*B-A*C
 if(D>=0n)assert.ok(B<0n&&A+B>0n&&B*B>D&&sq(A+B)>D)
 return [D<0n?'gap':D===0n?'external':'cross',
   asWitness(p.map((x,i)=>A*x-B*d[i]),d,D,A*Q)]
}
function expected(op,rel,swap){
 if(rel==='same')return [op==='difference'?0:1,0]
 if(rel==='external'||rel==='gap')return [op==='union'?2:op==='intersection'?0:1,0]
 if((rel==='nested'||rel==='internal')&&op==='difference')return swap?[0,0]:[1,1]
 return [1,0]
}
// In each collapse witness both roots are strictly inside a single
// binary64 rounding cell in each coordinate. No double square root.
function checkCollapse(w,center,unit){
 const D=BigInt(w.radicand),den=BigInt(w.denominator)
 assert.equal(w.count,2)
 for(let j=0;j<2;j++){
  const offset=BigInt(w.base[j])*Q-grid(center[j])*den
  const margin=grid(unit[j])*den-2n*(offset<0n?-offset:offset)
  assert.ok(margin>0n&&sq(margin)>4n*sq(BigInt(w.root[j])*Q)*D)
 }
 return true
}
export function* algebraicContacts(){
 const O=3*2**28,U=2**-23
 for(const [variant,map] of frames.entries()){
  function* emit(name,a,b,relation,witness,collapse){
   const swap=variant>=2
   const contours=[a,b].map((p,j)=>variant&(1<<j)?reverse(p):p)
   if(swap)contours.reverse()
   for(const operation of ['union','intersection','difference']){
    const [exteriors,holes]=expected(operation,relation,swap)
    yield {id:[name,variant,operation].join('/'),relation,variant,
     request:{operation,contours,tolerance:1e-7},
     expected:{exteriors,holes,witness,collapsedPair:!!collapse}}
   }
  }
  function* pair(name,p,r,q,s,collapse=false,distinctSeams=false){
   const a=map(p),b=map(q)
   const [rel,w]=disks([...a,r],[...b,s])
   if(collapse){
    assert.equal(rel,'cross')
    const m=map([(p[0]+q[0])/2,O])
    checkCollapse(w,m,map([2**-53,U]).map(Math.abs))
   }
   yield* emit(name,disk(a,r,variant%2),disk(b,s,distinctSeams?!(variant%2):variant%2),rel,w,collapse)
  }
  for(const sign of [-1,0,1]){
   const d=sign*2**-51
   yield* pair('external-'+sign,[0,O],1,[2+d,O],1,sign<0)
   yield* pair('internal-'+sign,[0,O],1,[0.5+d,O],0.5)
   yield* pair('local-'+sign,[0,0],1,[2+d,0],1)
   yield* pair('diagonal-'+sign,[O,O],5,[O+6-4*sign*U,O+8+3*sign*U],5)
  }
  yield* pair('same',[O,O],2,[O,O],2,false,true)
  for(const [name,y,delta,slope] of [
   ['horizontal-cap',0,-(2**-51),0],['horizontal-touch',0,0,0],
   ['horizontal-gap',0,2**-51,0],['sloping-cap',O,0,U],
   ['sloping-cap-mirror',O,0,-U],['sloping-gap',O,U,U],
   ['sloping-cross',O,-U,U],['axis-touch',O,0,0]
  ]){
   const c=map([O,y])
   const strip=[[-8,1],[8,1],[8,3],[-8,3]].map(([x,v])=>[...map([O+x,y+v+delta+Math.sign(x)*slope]),0])
   const [rel,w]=clip(c,strip[0],strip[1])
   const collapse=name.includes('cap')
   if(collapse)checkCollapse(w,map([O,y+1+delta]),map([U,y?U:2**-53]).map(Math.abs))
   yield* emit(name,disk(c,1,variant%2),strip,rel,w,collapse)
  }
  // The top two diamond edges meet the lower face of the strip
  // in the rational points (O +/- delta,1 - delta).
  for(const d of [2**-30,2**-21]){
   const diamond=[[0,-1],[1,0],[0,1],[-1,0]].map(([x,y])=>[...map([O+x,y]),0])
   const strip=[[-2,1-d],[2,1-d],[2,3],[-2,3]].map(([x,y])=>[...map([O+x,y]),0])
   const m=map([O,1-d])
   const w=asWitness(m.map(grid),map([d,0]).map(grid),1n,Q)
   if(d<U/2)checkCollapse(w,m,map([U,2**-53]).map(Math.abs))
   yield* emit('diamond-'+d,diamond,strip,'cross',w,d<U/2)
  }
 }
}
const ring=p=>({closed:true,vertices:p.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 assert.ok(process.argv[2],'Supply a new report filename')
 const sdk=resolve(process.argv[3]||'.','packages/kjdraw-sdk/src')
 const {computePlanarContours,certifyPlanarBoolean}=await import(pathToFileURL(resolve(sdk,'index.js')))
 const asset=process.argv[4]||resolve(sdk,'assets/kjcontour.wasm')
 const wasmSha256=hash(asset),options=process.argv[4]?{wasmBytes:readFileSync(asset)}:{}
 const tally={},rows=[]
 for(const row of algebraicContacts()){
  const request={...row.request,contours:row.request.contours.map(ring)}
  try{
   const g=await computePlanarContours(request,options)
   const p=certifyPlanarBoolean(request,g.contours)
   const holes=g.contours.filter(c=>c.hole).length
   row.actual={holes,exteriors:g.contours.length-holes,area:g.area,certificate:p.status,reason:p.reason}
   row.status=holes!==row.expected.holes||row.actual.exteriors!==row.expected.exteriors?'topology':p.status
  }catch(e){
   row.status=e.details?.status==='refused'||e.message.startsWith('Contour operation refused:')?'refused':'error'
   row.reason=e.message
  }
  tally[row.status]=(tally[row.status]||0)+1
  rows.push(row)
 }
 assert.equal(rows.length,276);assert.equal(hash(asset),wasmSha256)
 const result={schema:'kjdraw.algebraic-contacts.v1',node:process.version,wasmSha256,scriptSha256:hash(new URL(import.meta.url)),tally,rows}
 writeFileSync(process.argv[2],JSON.stringify(result)+'\n',{flag:'wx'})
 console.log(wasmSha256,tally)
 if(tally.verified_exact!==rows.length)process.exitCode=1
}
