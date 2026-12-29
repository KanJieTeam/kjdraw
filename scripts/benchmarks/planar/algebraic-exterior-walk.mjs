// Node 24+. Exercise the frozen network handoff and the independent
// minimum-abscissa test. All modifications are local to private modules.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {registerHooks,stripTypeScriptTypes} from 'node:module'
import {pathToFileURL} from 'node:url'
import {position} from '../../../packages/kjdraw-sdk/src/geometry/network-order.js'

const dir=new URL('../../../packages/kjdraw-sdk/src/geometry/',import.meta.url)
const names=['algebraic-boundary','network-embedding','network-directed','network-order']
const hash=s=>createHash('sha256').update(s).digest('hex')
const read=u=>readFileSync(u,'utf8').replace(/\r\n/g,'\n')
const versions=()=>Object.fromEntries([new URL(import.meta.url),
  ...names.flatMap(n=>['js','ts'].map(ext=>new URL(n+'.'+ext,dir)))]
  .map(u=>[u.pathname.split('/').at(-1),hash(read(u))]))
const initial=versions()
const line=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const disk=(x,r)=>({center:[x,0,0],radius:r,clockwise:false})
const reverse=s=>'center' in s?{...s,clockwise:true}:{start:s.end,end:s.start,bulge:-s.bulge}
const wire=line(-1,1,1,1)
const cases=[
  ['circle',[disk(0,10),wire]],
  ['interior-pole',[line(0,-3,0,3,-2),line(0,-3,0,3),line(-4,-1,-4,1)]],
  ['tangent',[disk(4,4),disk(3,3),disk(2,2),line(1,0,2,0)]],
  ['downward',[line(0,0,2,-2),line(0,0,1,-3),line(1,-3,2,-2),line(1,-1.5,1,-2)]],
  ['seam',[disk(0,3),line(-3,0,3,0),line(-1,-1,1,-1)]],
  ['vertical',[line(0,-5,0,5),line(0,6,0,9)]],
  ['nested',[disk(0,10),disk(0,8),disk(0,6),disk(0,4),wire]],
  ['thin',[disk(0,1),disk(0,1-2**-53),line(0,0,0,2**-500)]],
]
function once(s,re,to) {
  assert.equal([...s.matchAll(re)].length,1,String(re))
  return s.replace(re,to)
}
async function load(ext,bound) {
  const get=n=>{
    const s=read(new URL(n+'.'+ext,dir))
    return ext==='ts'?stripTypeScriptTypes(s,{mode:'transform'}):s
  }
  const suffix='?exterior-'+ext+'-'+bound
  let b=get('algebraic-boundary')
  b=once(b,/from '\.\/network-embedding\.js'/g,"from './network-embedding.js"+suffix+"'")
  b=once(b,/points: points\.map\(encode\),\s*edges,\s*walks,\s*faces/g,
    'points:points.map(encode), ...transform({edges,walks,faces})')
  if(!bound)b=once(b,/if \(audit && \(network.edges !== edges .*?'changed network topology', 'validation_failed'\);/g,'')
  b+='\nlet transform=t=>t;export function change(fn){transform=fn}\n'
  let e=get('network-embedding')
  // The connected join replay also calls checkNesting. This probe
  // specifically observes the ordinary audited handoff.
  const start=e.indexOf('export function checkEmbedding(')
  assert(start>=0)
  e=e.slice(0,start)+once(e.slice(start),/checkNesting\(points, edges, walks, faces, component, walk, param\);/g,
    'inputs=[points,edges,walks,faces,component,walk];$&')
  e+='\nexport let inputs;export {checkNesting}\n'
  const url=n=>new URL(n+'.js'+suffix,dir).href
  const modules=new Map([[url('algebraic-boundary'),b],[url('network-embedding'),e]])
  const hook=registerHooks({load(u,c,next){
    return modules.has(u)?{format:'module',source:modules.get(u),shortCircuit:true}:next(u,c)
  }})
  try{
    return {sdk:await import(url('algebraic-boundary')),test:await import(url('network-embedding'))}
  }finally{hook.deregister()}
}
const error=reason=>e=>e.details?.code==='validation_failed'&&e.details.reason===reason
export async function replay(ext){
  const {sdk,test}=await load(ext,true)
  const {sdk:prior}=await load(ext,false)
  const rows=[]
  for(const [id,raw] of cases)for(const reversed of [false,true]){
    const input=reversed?raw.map(reverse).reverse():raw
    const run=async m=>(await m.constructAuditedNetwork(structuredClone(input),{})).network
    sdk.change(t=>t)
    prior.change(t=>t)
    const g=await run(sdk)
    assert.deepEqual(g,await run(prior))
    const [points,edges,walks,faces,component,walk]=test.inputs
    assert.equal(g.faces,faces)
    assert.equal(g.walks,walks)
    const row={id,reversed,control:hash(JSON.stringify(g)),rotations:0,cycles:0,replaced:0}
    const check=fs=>test.checkNesting(points,edges,walks,fs,component,walk,position)
    check(faces)
    const byRoot=w=>component[edges[walks[w][0]>>1].a]
    // Swap the exterior walk with a bounded one from the same component.
    // Every walk still has exactly one owner, and all counts agree.
    for(const f of faces)if(f.shell!==null){
      const root=byRoot(f.shell)
      const changed=structuredClone(faces)
      const target=changed.find(c=>c.holes.some(w=>byRoot(w)===root))
      const i=target.holes.findIndex(w=>byRoot(w)===root)
      const bounded=changed.find(c=>c.shell===f.shell)
      ;[target.holes[i],bounded.shell]=[bounded.shell,target.holes[i]]
      assert.throws(()=>check(changed),error('incorrect exterior walk'))
      ++row.rotations
    }
    // Make a component own its own exterior. Keep every label and the
    // number of holes per face unchanged by swapping two exterior walks.
    for(const [j,f] of faces.entries())if(f.shell!==null&&f.holes.length){
      const root=byRoot(f.shell)
      const changed=structuredClone(faces)
      const source=changed.find(c=>c.holes.some(w=>byRoot(w)===root))
      const i=source.holes.findIndex(w=>byRoot(w)===root)
      ;[source.holes[i],changed[j].holes[0]]=[changed[j].holes[0],source.holes[i]]
      assert.throws(()=>check(changed),error('impossible component nesting'))
      ++row.cycles
    }
    for(const key of ['edges','walks','faces']){
      const change=t=>{
        const copy=structuredClone(t[key])
        if(key==='edges')copy.reverse()
        if(key==='walks')copy[0][0]^=1
        if(key==='faces'){
          if(copy.length===1)copy[0].holes.pop()
          else [copy[0].holes,copy[1].holes]=[copy[1].holes,copy[0].holes]
        }
        return {...t,[key]:copy}
      }
      prior.change(change)
      sdk.change(change)
      // With only the reference check removed the final atom-to-edge
      // binding must still reject a permutation of the published edges.
      if(key==='edges')await assert.rejects(run(prior),error('edge binding mismatch'))
      else {
        const old=await run(prior)
        assert.notDeepEqual(old[key],g[key])
      }
      await assert.rejects(run(sdk),error('changed network topology'))
      ++row.replaced
    }
    rows.push(row)
  }
  return rows
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  assert.equal(process.argv.length,3,'Supply a fresh output path')
  const rows=await replay('js')
  assert.deepEqual(await replay('ts'),rows)
  const sum=k=>rows.reduce((n,r)=>n+r[k],0)
  const summary={controls:rows.length,rotations:sum('rotations'),cycles:sum('cycles'),replaced:sum('replaced')}
  assert.deepEqual(versions(),initial)
  writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.exterior-walk.v1',node:process.version,
    scope:'Counts per implementation. The two selected modules use shipped JS and transformed TS. Synthetic changes only.',
    sha256LF:initial,summary,rows})+'\n',{flag:'wx'})
  console.log(summary)
}
