// Run from a built tree with Node >=22.15. --baseline expects the former unchecked handoff.
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {registerHooks} from 'node:module'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const out=process.argv[2]
assert(out&&!existsSync(out))
const root='packages/kjdraw-sdk/src/',bench='scripts/benchmarks/planar/'
const uri=f=>pathToFileURL(resolve(f)).href
const sha=b=>createHash('sha256').update(b).digest('hex')
const key=root+'geometry/network-join.js'
const overlay=root+'geometry/network-overlay.js'
const files=[key,overlay,root+'geometry/network-directed.js',root+'geometry/network-sweep.js',root+'geometry/network-embedding.js',root+'geometry/algebraic-boundary.js',root+'planar-contours.js']
const inventory=()=>Object.fromEntries(files.map(p=>[p,sha(readFileSync(p))]))
const before=inventory()
const src=readFileSync(key,'utf8'),other=readFileSync(overlay,'utf8')
const anchor='const network = freezeNetwork({'
assert.equal(src.split(anchor).length,2)
const replacement='globalThis.contactTrial.mutate(points,edges,walks,regions,exponent); '+anchor
const target='return target.finish(curves, occupied);'
assert.equal(other.split(target).length,2)
const mods=new Map([[uri(key),src.replace(anchor,replacement)],[uri(overlay),other.replace(target,'globalThis.contactTrial.overlay=true; '+target)]])
const hook=registerHooks({load(u,c,next){return mods.has(u)?{format:'module',source:mods.get(u),shortCircuit:true}:next(u,c)}})
const {computeJoinedAlgebraicNetwork:join}=await import(uri(root+'planar-contours.js'))
hook.deregister()
const {checkNetwork}=await import(uri(bench+'algebraic-network-check.mjs'))
const {auditNetwork}=await import(uri(bench+'algebraic-network-audit.mjs'))
const point=([x,y])=>({x:String(x),y:String(y),u:'0',v:'0',r:'0',w:'1'})
const fixtures={
 grid:{P:[[-3,0],[3,0],[3,-3],[0,-3],[0,3]],physical:-1},
 gridT:{P:[[-3,0],[3,0],[3,-3],[0,-3],[0,0]],physical:-1},
 extra:{P:[[-4,0],[4,0]],physical:-1},
 extraArc:{P:[[-5,0],[5,0]],physical:undefined,arc:true},

 chord:{P:[[-5,0],[5,0],[-15,10]],physical:-13,arc:true},
 cross:{P:[[-3,-3],[3,3],[-3,3],[3,-3]],physical:1},
 tee:{P:[[-3,-3],[3,3],[-3,3],[0,0]],physical:1},
 tangent:{P:[[-2,0],[2,0],[9,2],[-5,2]],physical:7.25,arc:true},
}
const rows=[]
function check(fn,raw,g){try{fn(raw,structuredClone(g));return 'accepted'}catch(e){return e.message}}
for(const [name,{P,physical,arc}]of Object.entries(fixtures)){
 const input=P.slice(1).map((q,i)=>({start:[...P[i],0],end:[...q,0],bulge:arc&&i===0?-1:0}))
 const raw=input.map(c=>[...c.start.slice(0,2),c.bulge,...c.end.slice(0,2)])
 const extra=name.startsWith('extra')
 for(const route of physical===undefined?['overlay']:['physical','overlay'])for(const mutation of extra?['control','extra']:['control','omit',...(['cross','chord','grid'].includes(name)?['split']:[])]){
  const observation={name,route,mutation,input,cuts:[route==='physical'?physical:name==='extra'?4:0],hook:0}
  globalThis.contactTrial={overlay:false,mutate(pts,edges,walks,faces,exp){
   observation.hook++
   assert.equal(exp,0)
   observation.before=[pts.length,edges.length,walks.length,faces.length]
   if(mutation==='control')return
   const split=mutation==='split'
   const points=extra?[P[0],arc?[0,5]:[0,0],P[1]]:split&&name==='grid'?[P[0],[0,0],P[1],P[2],P[3],[0,0],P[4]]:split&&name==='chord'?[P[0],[-3,4],P[1],[-3,4],P[2]]:split?[P[0],[0,0],P[1],P[2],[0,0],P[3]]:P
   const sources=extra?[0,0]:split&&name==='grid'?[0,0,1,2,3,3]:split&&name==='chord'?[0,0,1,1]:split?[0,0,1,2,2]:P.slice(1).map((_,i)=>i)
   pts.splice(0,pts.length,...points.map(point))
   edges.splice(0,edges.length,...sources.map((source,i)=>({from:i,to:i+1,uses:[{source,reverse:false}]})))
   const forward=sources.map((_,i)=>2*i)
   walks.splice(0,walks.length,[...forward,...forward.map(d=>d^1).reverse()])
   faces.splice(0,faces.length,{shell:null,holes:[0]})
   observation.after=[pts.length,edges.length,walks.length,faces.length]
   assert.equal(pts.length-edges.length+faces.length,2)
  }}
  try{
   const {network:g}=await join(input,{axis:'x',cuts:observation.cuts})
   observation.result={sdk:'accepted',check:check(checkNetwork,raw,g),audit:check(auditNetwork,raw,g)}
  }catch(e){if(!e.details)throw e;observation.result={sdk:e.details}}
  observation.overlay=globalThis.contactTrial.overlay
  console.log(name,route,mutation,observation.hook,observation.overlay,JSON.stringify(observation.result))
  rows.push(observation)
 }
}
assert.deepEqual(inventory(),before)
assert.equal(rows.length,36)
for(const row of rows){
 assert.equal(row.hook,1)
 assert.equal(row.overlay,row.route==='overlay')
 if(row.mutation==='control')assert.deepEqual(row.result,{sdk:'accepted',check:'accepted',audit:'accepted'})
 else if(process.argv.includes('--baseline'))assert.equal(row.result.sdk,'accepted')
 else assert.equal(row.result.sdk.code,'validation_failed',row.name+' '+row.mutation)
}
writeFileSync(out,JSON.stringify({node:process.version,script:sha(readFileSync(new URL(import.meta.url))),hashes:before,rows},null,2)+'\n',{flag:'wx'})
