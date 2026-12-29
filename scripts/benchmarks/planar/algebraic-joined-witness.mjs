import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {registerHooks} from 'node:module'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const path=process.argv[2];assert(path&&!existsSync(path))
const root='packages/kjdraw-sdk/src/',bench='scripts/benchmarks/planar/'
const uri=f=>pathToFileURL(resolve(f)).href,sha=b=>createHash('sha256').update(b).digest('hex')
const key=root+'geometry/network-join.js',overlay=root+'geometry/network-overlay.js'
const files=[key,overlay,...['network-directed','network-sweep','network-embedding','algebraic-boundary'].map(n=>root+'geometry/'+n+'.js'),root+'planar-contours.js']
const hashes=()=>Object.fromEntries(files.map(k=>[k,sha(readFileSync(k))]))
const baseline=hashes()
const src=readFileSync(key,'utf8'),other=readFileSync(overlay,'utf8')
const anchor='const network = freezeNetwork({',target='return target.finish(curves, occupied);'
assert.equal(src.split(anchor).length,2)
assert.equal(other.split(target).length,2)
const mods=new Map([[uri(key),src.replace(anchor,'globalThis.DX.inject(points,edges,walks,regions,angles,exponent); '+anchor)],[uri(overlay),other.replace(target,'globalThis.DX.overlay=true; '+target)]])
const hook=registerHooks({load(u,c,next){return mods.has(u)?{format:'module',source:mods.get(u),shortCircuit:true}:next(u,c)}})
const {computeJoinedAlgebraicNetwork:join}=await import(uri(root+'planar-contours.js'))
hook.deregister()
const {checkPublishedNetwork}=await import(uri(bench+'algebraic-network-check.mjs'))
const {auditPublishedNetwork}=await import(uri(bench+'algebraic-network-audit.mjs'))
const t=2**-96
const A=(a,b)=>({center:[0,0,0],radius:1,clockwise:false,startAngle:a*t,endAngle:b*t})
const H=y=>({start:[.5,y*t,0],end:[10,y*t,0],bulge:0})
const reverse=c=>({...c,startAngle:c.endAngle,endAngle:c.startAngle,clockwise:true})
const copies=b=>[A(0,b),reverse(A(0,b)),H(5)]
const cases=[['insert',[A(0,3),H(5)],[A(0,6),H(5)]],['lose',[A(0,6),H(5)],[A(0,3),H(5)]]]
cases.push(
 ['switch-line',[A(3,9),H(5),H(10)],[A(6,12),H(5),H(10)]],
 ['switch-arc',[A(0,3),A(3,12),H(5)],[A(0,6),A(6,12),H(5)]],
 ['same-order-violation',[A(0,3),A(6,12),H(50)],[A(0,6),A(3,12),H(50)]],
 ['excess',[A(0,3),H(5)],[A(0,30),H(5)]]
)
const B={center:[1,5*t,0],radius:t/2,clockwise:false}
cases.push(['circle-enter',[A(0,3),B,H(50)],[A(0,6),B,H(50)]],
 ['circle-move',[A(0,3),A(3,12),B,H(50)],[A(0,6),A(6,12),B,H(50)]])
cases.push(['replicas',copies(3),copies(6)],['reverse',[reverse(A(0,6)),H(5)],[reverse(A(0,3)),H(5)]])
const size=g=>[g.points.length,g.edges.length,g.walks.length,g.faces.length]
function check(fn,input,g){
 const raw=input.map(c=>c.center?c:[...c.start.slice(0,2),0,...c.end.slice(0,2)])
 try{fn(raw,structuredClone(g));return 'accepted'}catch(e){return e.message}
}
const incidences=g=>{
 const out=g.points.map(()=>new Set())
 for(const e of g.edges)for(const u of e.uses){out[e.from].add(u.source);out[e.to].add(u.source)}
 return out.filter(s=>s.size>1).map(s=>[...s].sort()).sort()
}
const records=[]
for(const [name,input,replacement]of cases)for(const cut of [6.25,.75]){
 const options={axis:'x',cuts:[cut]}
 globalThis.DX={inject(){}}
 const real=(await join(input,options)).network
 const donor=(await join(replacement,options)).network
 const row={name,cut,input,replacement,real:size(real),donor:size(donor),trueContacts:incidences(real),proxyContacts:incidences(donor),realBounds:real.angleBounds,donorBounds:donor.angleBounds}
 row.truthCheck=[check(checkPublishedNetwork,input,real),check(auditPublishedNetwork,input,real)]
 row.donorCheck=[check(checkPublishedNetwork,replacement,donor),check(auditPublishedNetwork,replacement,donor)]
 let called=0
 globalThis.DX={overlay:false,inject(pts,edges,walks,faces,angles,e){
  called++
  assert.equal(e,donor.exponent)
  const other=structuredClone(donor)
  for(const [a,b] of [[pts,other.points],[edges,other.edges],[walks,other.walks],[faces,other.faces],[angles,other.angleBounds]])a.splice(0,a.length,...b)
 }}
 try{
  const result=(await join(input,options)).network
  assert.deepEqual(result.sources,input)
  row.response={sdk:'accepted',check:check(checkPublishedNetwork,input,result),audit:check(auditPublishedNetwork,input,result)}
 }catch(e){if(!e.details)throw e;row.response={sdk:e.details}}
 row.called=called;row.overlay=globalThis.DX.overlay
 assert.equal(called,1)
 assert.equal(row.overlay,cut===.75)
 assert.deepEqual(row.truthCheck,['accepted','accepted'])
 assert.deepEqual(row.donorCheck,['accepted','accepted'])
 if(process.argv.includes('--baseline')&&!['excess','same-order-violation'].includes(name)){
   assert.equal(row.response.sdk,'accepted')
   assert.notEqual(row.response.check,'accepted')
   assert.notEqual(row.response.audit,'accepted')
 }else assert.equal(row.response.sdk.code,'validation_failed')
 records.push(row)
}
assert.deepEqual(baseline,hashes())
console.log({controls:2*records.length,mutations:records.length,accepted:records.filter(r=>r.response.sdk==='accepted').length})
writeFileSync(path,JSON.stringify({node:process.version,hashes:baseline,script:sha(readFileSync(new URL(import.meta.url))),records},null,2)+'\n',{flag:'wx'})
