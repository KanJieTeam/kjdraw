// Node 24+. Compare ordinary audited results with paired redundant cuts
// injected in memory. Both subdivision and pair replay see the same cut.
import assert from 'node:assert/strict'
import {registerHooks,stripTypeScriptTypes} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

const dir=new URL('../../../packages/kjdraw-sdk/src/geometry/',import.meta.url)
const file=new URL('algebraic-boundary.js',dir)
const names=['algebraic-boundary','network-source','network-sweep','network-order','network-atoms','network-directed','arc-certificate']
const hash=x=>createHash('sha256').update(x).digest('hex')
const read=u=>readFileSync(u,'utf8').replaceAll('\r\n','\n')
const versions=()=>Object.fromEntries([new URL(import.meta.url),...names.flatMap(n=>['ts','js']
  .map(ext=>new URL(n+'.'+ext,dir)))].map(u=>[u.pathname.split('/').at(-1),hash(read(u))]))
const sha256LF=versions()
const piece=(x,y,bulge)=>({start:[-x,y,0],end:[x,y,0],bulge})
const reverse=s=>({start:s.end,end:s.start,bulge:-s.bulge})
const raw=(arc,mask)=>{
  const a=arc?piece(5,0,-1):piece(5,0,0),b=arc?piece(4,3,-.5):piece(3,0,0)
  const pair=[mask&1?reverse(a):a,mask&2?reverse(b):b]
  return mask&4?pair.reverse():pair
}
const padding=Array.from({length:127},(_,i)=>piece(1,20+i,0))
function replace(s,pattern,to){
  assert.equal([...s.matchAll(pattern)].length,1,String(pattern))
  return s.replace(pattern,to)
}
let serial=0
async function variant(ext,mode,bound){
  let s=read(new URL('algebraic-boundary.'+ext,dir))
  if(ext==='ts')s=stripTypeScriptTypes(s,{mode:'transform'})
  // A private URL gives each configuration a fresh module instance.
  const url=file.href+'?cut-witness='+serial++
  if(!bound)s=replace(s,/checkCutWitnesses\(witnesses, unique, sweepTips !== undefined\);/g,'')
  if(mode==='atom-sweep')s=replace(s,/const switchAt = Math.min\(contactPairBudget, .*?;/g,'const switchAt=0;')
  s=replace(s,/const ids = new Map\(\);\s*const points = \[\];/g,
    'if(extra)for(const e of edges)if(e.ring<2)e.cuts.push(extra); $&')
  const k=s.indexOf('function auditContacts(')
  assert.ok(k>0)
  s=s.slice(0,k)+replace(s.slice(k),/const roots = intersections\(e, f\);/g,
    'const roots=intersections(e,f)??(extra&&e.ring<2&&f.ring<2?[...tips[i],...tips[j],extra]:undefined);')
  s+='\nlet extra;export function setExtra(x){ extra=x }\n'
  const hook=registerHooks({load(u,c,next){
    return u===url?{source:s,format:'module',shortCircuit:true}:next(u,c)
  }})
  try{return await import(url)}finally{hook.deregister()}
}

export async function replay(ext,mode){
  const pad=mode==='indexed-pairs'?padding:[]
  const active=await variant(ext,mode,true)
  // The earlier sweep path already had a justification check. Only
  // disable the new call for the two paths that lacked the check.
  const prior=mode==='atom-sweep'?null:await variant(ext,mode,false)
  const rows=[]
  for(const arc of [false,true])for(let mask=0;mask<8;mask++){
    const input=raw(arc,mask).concat(pad)
    const run=async(mod,extra)=>{
      mod.setExtra(extra)
      const {network:g,audit}=await mod.constructAuditedNetwork(structuredClone(input),{})
      assert.equal(audit.method,mode)
      assert.equal(g.points.length,4+2*pad.length+Number(!!extra))
      assert.equal(g.edges.length,3+pad.length+Number(!!extra))
      assert.equal(audit.uses,4+pad.length+2*Number(!!extra))
      return hash(JSON.stringify(g))
    }
    const extra={x:0n,y:arc?5n:0n,u:0n,v:0n,w:1n,r:0n}
    const control=await run(active)
    const row={arc,mask,control}
    if(prior){
      assert.equal(await run(prior),control)
      row.redundant=await run(prior,extra)
      assert.notEqual(row.redundant,control)
    }
    const reason=mode==='atom-sweep'?'unjustified sweep vertex':'unjustified contact vertex'
    await assert.rejects(run(active,extra),e=>e.details?.code==='validation_failed'&&e.details.reason===reason)
    rows.push({...row,reason})
  }
  return rows
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  assert.equal(process.argv.length,3,'Supply a fresh JSON path')
  const runs=[]
  for(const mode of ['all-pairs','indexed-pairs','atom-sweep']){
    const rows=await replay('js',mode)
    assert.deepEqual(await replay('ts',mode),rows)
    runs.push({mode,rows})
  }
  const all=runs.flatMap(r=>r.rows)
  const summary={perImplementation:true,controls:all.length,rejected:all.filter(r=>r.reason).length,
    unguardedAccepted:all.filter(r=>r.redundant).length}
  assert.deepEqual(versions(),sha256LF)
  writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.cut-witness.v1',sha256LF,
    scope:'Synthetic redundant cuts. Sweep threshold forced. JS and transformed TS of algebraic-boundary.',
    node:process.version,summary,runs})+'\n',{flag:'wx'})
  console.log(summary)
}
