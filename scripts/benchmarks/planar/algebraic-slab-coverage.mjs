// Verify actual local inputs, even when a different partition builds the same graph.
import {registerHooks} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const uri=f=>pathToFileURL(resolve(f)).href
const root='packages/kjdraw-sdk/src/'
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
const inventory={}
const mods=new Map()
for(const [name,rules] of [
 ['join',[
  ['const { slabs, exponent } = partition(curves, axis, cuts, box);','const { slabs, exponent } = partition(curves, axis, globalThis.dy.cuts(cuts,"clipped"), box);'],
 ]],
 ['overlay',[
  ['const plan = schedule(unique, axis, cuts, box);','const plan = schedule(unique, axis, globalThis.dy.cuts(cuts,"overlay"), box);'],
  ['const { network } = await solve(input, ids, axis, fences, options);','globalThis.dy.slab(input,ids,fences); const { network } = await solve(input, ids, axis, fences, options);']
 ]]
]){
 const f=root+'geometry/network-'+name+'.js'
 inventory[f]=hash(f)
 let s=readFileSync(f,'utf8')
 for(const [a,b] of rules){
  assert.equal(s.split(a).length,2,a)
  s=s.replace(a,b)
 }
 mods.set(uri(f),s)
}
const hooks=registerHooks({load(u,c,next){return mods.has(u)?{format:'module',source:mods.get(u),shortCircuit:true}:next(u,c)}})
const {computeJoinedAlgebraicNetwork:join}=await import(uri(root+'planar-contours.js'))
hooks.deregister()
const rows=[]
for(const axis of ['x','y'])for(const rev of [false,true]){
 const pt=(x,y)=>axis==='x'?[x,y,0]:[y,x,0]
 const line=(y)=>({start:pt(rev?4:-4,y),end:pt(rev?-4:4,y),bulge:0})
 const arc={center:[0,0,0],radius:1,clockwise:rev,startAngle:rev?.75:.125,endAngle:rev?.125:.75}
 for(const route of ['clipped','overlay']){
  const inputs=route==='clipped'?[line(-1),line(1)]:[arc,line(-2),line(2)]
  const cuts=[-.5]
  let base
  for(const fault of route==='clipped'?['control','move']:['control','move','narrow','omit','tail']){
   let fires=0,visited=[]
   globalThis.dy={
    cuts(levels,phase){
     visited.push(phase)
     if(phase===route&&fault==='move'){fires++;return [-.25]}
     return levels
    },
    slab(input,ids,fences){
     if(!fences[0].low){
      if(fault==='omit'){
       const index=ids.indexOf(0)
       assert.equal(index,0)
       input.splice(index,1);ids.splice(index,1);fences[0].source--;fires++
      }
      if(fault==='tail'){
       const edge=input[ids.indexOf(1)]
       input[ids.indexOf(1)]={...edge,[rev?'start':'end']:pt(6,-2)}
       fires++
      }
     }
     if(fault==='narrow'){
      const edge=input[fences[0].source]
      input[fences[0].source]={...edge,start:pt(-.5,-3),end:pt(-.5,3.25)}
      fires++
     }
    }
   }
   const row={axis,rev,route,fault,visited}
   try{
    const {network:g}=await join(inputs,{axis,cuts})
    base??=g
    row.status='accepted'
    row.identical=JSON.stringify(g)===JSON.stringify(base)
    row.counts=[g.points.length,g.edges.length,g.faces.length]
   }catch(err){if(!err.details)throw err;row.status=err.details.code;row.reason=err.details.reason}
   row.fires=fires
   assert.equal(visited.at(-1),route)
   assert.equal(fault==='control',!fires)
   if(fault==='control')assert.equal(row.status,'accepted')
   rows.push(row)
  }
 }
}
for(const f of Object.keys(inventory))assert.equal(hash(f),inventory[f])
console.log(rows.slice(0,7))
writeFileSync(process.argv[2],JSON.stringify({node:process.version,script:hash(new URL(import.meta.url)),inventory,rows},null,2)+'\n',{flag:'wx'})