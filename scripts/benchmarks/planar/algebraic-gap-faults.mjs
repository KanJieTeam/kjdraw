// Exercise the real witness lookup with a wrong candidate face supplied at
// the same time. All edits are restricted to private in-memory modules.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {registerHooks,stripTypeScriptTypes} from 'node:module'
import {pathToFileURL} from 'node:url'
import {at,piece} from '../../../packages/kjdraw-sdk/src/geometry/arc-certificate.js'
import {position} from '../../../packages/kjdraw-sdk/src/geometry/network-order.js'

const dir=new URL('../../../packages/kjdraw-sdk/src/geometry/',import.meta.url)
const read=u=>readFileSync(u,'utf8').replaceAll('\r\n','\n')
const versions=()=>Object.fromEntries([new URL(import.meta.url),...[
  'network-sweep','network-embedding','network-order','arc-certificate'
].flatMap(n=>['js','ts'].map(ext=>new URL(n+'.'+ext,dir)))].map(u=>[
  u.pathname.split('/').pop(),createHash('sha256').update(read(u)).digest('hex')]))
const initial=versions()
function once(s,from,to) {
  assert.equal(s.split(from).length,2,from)
  return s.replace(from,to)
}
let instance=0
async function load(ext,guarded) {
  const get=n=>{
    const s=read(new URL(n+'.'+ext,dir))
    return ext==='ts'?stripTypeScriptTypes(s,{mode:'transform'}):s
  }
  const suffix='?gap-check-'+(++instance)
  const url=n=>new URL(n+'.js'+suffix,dir).href
  let sweep=get('network-sweep')
  sweep=once(sweep,'const prev = predecessor(b);',
    'let prev=predecessor(b); if(b.s.ring===target) for(let i=0;i<skip;i++){if(!prev)throw Error("short stack");prev=predecessor(prev)}')
  sweep=once(sweep,'const side = prev ? prev.below ^ 1 : undefined;',
    'const side=prev?prev.below^(flip&&b.s.ring===target?0:1):undefined;')
  sweep+='\nlet target,skip,flip;export function fault(t,s,f){target=t;skip=s;flip=f}\n'
  if(!guarded)sweep=once(sweep,'links.check(b, prev, side);','')
  let embed=once(get('network-embedding'),'const sectionLimit = 8_388_608;','const sectionLimit=0;')
  embed=once(embed,"from './network-sweep.js'","from './network-sweep.js"+suffix+"'")
  const modules=new Map([[url('network-sweep'),sweep],[url('network-embedding'),embed]])
  const hook=registerHooks({load(u,c,next){
    return modules.has(u)?{format:'module',source:modules.get(u),shortCircuit:true}:next(u,c)
  }})
  try {
    const {checkEmbedding}=await import(url('network-embedding'))
    const {fault}=await import(url('network-sweep'))
    return {checkEmbedding,fault}
  }finally{hook.deregister()}
}
function stack(depth,vertical,reversed,shape) {
  const pts=[],edges=[],walks=[],faces=[{shell:null,holes:[]}]
  const vertex=(x,y)=>pts.push(at({x:BigInt(x),y:BigInt(y)}))-1
  function edge(a,b,m=0) {
    const i=edges.length
    const source=piece(pts[a],pts[b],i,BigInt(m),1n)
    edges.push({a,b,source})
    return 2*i
  }
  for(let i=0;i<depth;i++){
    const disk=shape==='disk'||(shape==='mixed'&&i%2===1)
    const r=shape==='mixed'?4*2**(depth-i):4*(depth-i)
    const vs=disk?[vertex(-r,0),vertex(r,0)]:[
      vertex(-r,-r),vertex(r,-r),vertex(r,r),vertex(-r,r)]
    const inside=vs.map((a,j)=>{
      const b=vs[(j+1)%vs.length],m=disk?1:0
      return reversed?edge(b,a,-m)^1:edge(a,b,m)
    })
    const shell=walks.push(inside)-1
    faces[i].holes.push(walks.push(inside.map(h=>h^1).reverse())-1)
    faces.push({shell,holes:[]})
  }
  const a=vertex(0,0),b=vertex(vertical?0:1,vertical?1:0)
  const h=reversed?edge(b,a):edge(a,b)
  const hole=walks.push([h,h^1])-1
  function run(api,skip=0,flip=false,owner=depth){
    api.fault(h>>1,skip,flip)
    const labels=structuredClone(faces)
    labels[owner].holes.push(hole)
    return api.checkEmbedding(pts,edges,walks,labels,position)
  }
  return run
}
const refused=reason=>e=>e.details?.code==='validation_failed'&&e.details.reason===reason
export async function replay(ext) {
  const old=await load(ext,false),sdk=await load(ext,true)
  const result={controls:0,wrongFaceAlone:0,wrongGapAlone:0,uncheckedWrong:0,skipped:0,flipped:0}
  for(const depth of [1,2,5,12])for(const vertical of [false,true])
    for(const reversed of [false,true])for(const shape of ['box','disk','mixed']){
      const run=stack(depth,vertical,reversed,shape)
      const expected=run(old)
      assert.equal(expected.method,'fan-and-witnesses')
      assert.deepEqual(run(sdk),expected)
      result.controls++
      const corrupt=(skip,flip,owner)=>{
        assert.throws(()=>run(old,0,false,owner),refused('incorrect face ownership'))
        result.wrongFaceAlone++
        assert.throws(()=>run(old,skip,flip,depth),refused('incorrect face ownership'))
        result.wrongGapAlone++
        assert.deepEqual(run(old,skip,flip,owner),expected)
        result.uncheckedWrong++
        assert.throws(()=>run(sdk,skip,flip,owner),refused(flip?'incorrect gap side':'broken active gap'))
        if(flip)result.flipped++
        else result.skipped++
      }
      for(let k=1;k<=depth;k++)corrupt(k,false,depth-k)
      corrupt(0,true,depth-1)
    }
  return result
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  assert.equal(process.argv.length,3)
  const summary=await replay('js')
  assert.deepEqual(await replay('ts'),summary)
  assert.deepEqual(versions(),initial)
  writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.gap-faults.v1',node:process.version,
    scope:'Forced witness path. Synthetic correlated errors. Counts per implementation. Control omits the final link check only.',
    sha256LF:initial,summary})+'\n',{flag:'wx'})
  console.log(summary)
}
