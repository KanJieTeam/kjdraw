// In-memory corruption of the actual event stream, immediately after
// preparation. Exercise the sweep directly, with and without checkEvents.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {registerHooks,stripTypeScriptTypes} from 'node:module'
import {pathToFileURL} from 'node:url'
import {at,piece} from '../../../packages/kjdraw-sdk/src/geometry/arc-certificate.js'
import {position} from '../../../packages/kjdraw-sdk/src/geometry/network-order.js'

const base=new URL('../../../packages/kjdraw-sdk/src/geometry/',import.meta.url)
const read=u=>readFileSync(u,'utf8').replaceAll('\r\n','\n')
const versions=()=>Object.fromEntries([new URL(import.meta.url),...[
  'network-sweep','network-contact','network-order','arc-certificate'
].flatMap(n=>['js','ts'].map(ext=>new URL(n+'.'+ext,base)))].map(u=>[
  u.pathname.split('/').pop(),createHash('sha256').update(read(u)).digest('hex')]))
const sha256LF=versions()
let trial=0
async function get(ext,guard) {
  let s=read(new URL('network-sweep.'+ext,base))
  if(ext==='ts')s=stripTypeScriptTypes(s,{mode:'transform'})
  const call='= prepare(points, atoms, param);'
  const check='checkEvents(points, atoms, events, branches, verticals);'
  for(const hook of [call,check])assert.equal(s.split(hook).length,2)
  s=s.replace(call,'= alter(prepare(points, atoms, param));')
  if(!guard){
    // The historical control has no certified endpoints for checkGap.
    assert.equal(s.split('checkGap(a, b);').length,2)
    s=s.replace(check,'').replace('checkGap(a, b);','')
  }
  if(guard==='unreserved')for(const hook of [
    "if (i !== last && !byPoint.delete(z)) fail('reused turning event');",
    "if (byPoint.size) fail('unused turning event');",
  ]){
    assert.equal(s.split(hook).length,2)
    s=s.replace(hook,'')
  }
  s+='\nlet alter; export function change(f){alter=f}\n'
  const url=new URL('network-sweep.js?events-'+(++trial),base).href
  const hook=registerHooks({load(u,c,next){
    return u===url?{format:'module',source:s,shortCircuit:true}:next(u,c)
  }})
  try{return await import(url)}finally{hook.deregister()}
}
function build(rows,shift,reverse) {
  const pts=[],edges=[]
  for(const [x,y,u,v,m=0] of rows){
    const add=(x,y)=>pts.push(at({x:shift+BigInt(x),y:BigInt(y)-shift}))-1
    let a=add(x,y),b=add(u,v)
    if(reverse)[a,b]=[b,a]
    edges.push({a,b,source:piece(pts[a],pts[b],edges.length,BigInt(reverse?-m:m),1n)})
  }
  return [pts,edges]
}
const all=t=>t.events.flatMap(e=>e.starts)
function remove(t,b){
  assert(b)
  const start=t.events.find(e=>e.starts.includes(b)).starts
  const end=t.events.find(e=>e.ends.includes(b)).ends
  start.splice(start.indexOf(b),1)
  end.splice(end.indexOf(b),1)
  t.branches--
}
const major=[-4,0,4,0,2],single=[-4,0,4,0,-1]
const bad=[
  ['missing diagonal',[[-4,-4,4,4],[-4,4,4,-4]],t=>remove(t,all(t)[0])],
  ['missing vertical',[[-4,0,4,0],[0,-1,0,1]],t=>{
    delete t.events.find(e=>e.vertical).vertical
    t.verticals--
  }],
  ['missing middle leg',[major,[0,-9,0,-7]],t=>remove(t,all(t).find(b=>b.side===-1n))],
  ['wrong semicircle',[single,[0,3,0,5]],t=>{all(t)[0].side=-1n}],
  ['absent turning event',[[0,-5,0,5,1],[3,0,7,0]],t=>{
    const both=t.events.find(e=>e.starts.length===2||e.ends.length===2)
    for(const b of [...both.starts,...both.ends])remove(t,b)
    t.events.splice(t.events.indexOf(both),1)
  }],
]
const parallel=[[-3,0,3,0],[-3,1,3,1]]
const malformed=[
  ['wrong dart',parallel,t=>{all(t)[0].below^=1}],
  ['wrong atom',parallel,t=>{all(t)[0].below^=2}],
  ['duplicate use',parallel,t=>{
    const [a,b]=all(t)
    b.s=a.s
    b.below=a.below
  }],
  ['wrong identity',[single],t=>{const b=all(t)[0];b.s={...b.s}}],
  ['unmatched end',[single],t=>{const e=t.events.find(e=>e.ends.length);e.ends[0]={...e.ends[0]}}],
  ['false cache',[single],t=>{all(t)[0].column=1}],
  ['bad bound',[single],t=>{all(t)[0].left=all(t)[0].right}],
  ['wrong side',[major],t=>{all(t)[0].side*=-1n}],
  ['forged point',[major],t=>{const e=t.events.find(e=>e.starts.length===2);e.point={...e.point,v:1n}}],
  ['reordered events',parallel,t=>{[t.events[0],t.events[1]]=[t.events[1],t.events[0]]}],
  ['cloned vertex',[single],t=>{const e=t.events[0];e.point={...e.point}}],
  ['wrong vertical identity',[[0,-1,0,1]],t=>{const e=t.events[0];e.vertical={...e.vertical}}],
  ['unbalanced counts',[major],t=>{t.branches++}],
]
const failure=e=>e.details?.code==='validation_failed'
async function mergePole(api,reverse,shift) {
  const [points,atoms]=build([[0,-5,0,5,1],[5,0,7,0]],shift,reverse)
  const c=atoms[0].source.circle
  points[2]={x:c.x,y:c.y,u:1n,v:0n,r:c.rr,w:c.w}
  api.change(t=>t)
  assert.throws(()=>api.checkSweep(points,atoms,position),failure)
  api.change(t=>{
    const dst=t.events.find(e=>e.point===points[2])
    const extra=t.events.find(e=>!points.includes(e.point))
    dst.ends.push(...extra.ends)
    t.events.splice(t.events.indexOf(extra),1)
    t.events.push({point:at({x:shift+9n,y:shift}),starts:[],ends:[]})
    return t
  })
  return api.checkSweep(points,atoms,position)
}
export async function replay(ext) {
  const old=await get(ext,false),current=await get(ext,true)
  const weak=await get(ext,'unreserved')
  const rows=[]
  for(const bits of [0,65,1074])for(const reverse of [false,true]){
    const shift=bits?1n<<BigInt(bits):0n
    const before=await mergePole(weak,reverse,shift)
    assert.equal(before.branches,3)
    await assert.rejects(mergePole(current,reverse,shift),e=>failure(e)&&e.details.reason==='reused turning event')
    rows.push({bits,reverse,name:'real vertex reused as pole',unsplit:true,baseline:'accepted',reason:'reused turning event'})
    for(const [name,input,mutate] of [...bad,...malformed]){
      const [pts,atoms]=build(input,bits?1n<<BigInt(bits):0n,reverse)
      const run=(api,modify)=>{
        api.change(t=>{if(modify)mutate(t);return t})
        return api.checkSweep(pts,atoms,position)
      }
      const unsplit=bad.some(test=>test[0]===name)
      if(unsplit){
        for(const api of [old,current])assert.throws(()=>run(api,false),failure,name)
      }else assert.deepEqual(run(current,false),run(old,false),name)
      let baseline='accepted'
      try{run(old,true)}catch(e){
        if(!failure(e))throw e
        baseline=e.details.reason
      }
      if(unsplit)assert.equal(baseline,'accepted',name)
      let reason
      assert.throws(()=>run(current,true),e=>{
        reason=e.details?.reason
        return failure(e)&&/sweep|event|vertical/.test(reason)
      },name)
      rows.push({bits,reverse,name,unsplit,baseline,reason})
    }
  }
  return rows
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  assert.equal(process.argv.length,3)
  const rows=await replay('js')
  assert.deepEqual(await replay('ts'),rows)
  assert.deepEqual(versions(),sha256LF)
  const summary={rejected:rows.length,hiddenContacts:rows.filter(r=>r.unsplit).length,
    healthy:rows.filter(r=>!r.unsplit).length,baselineAccepted:rows.filter(r=>r.baseline==='accepted').length}
  writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.event-faults.v1',node:process.version,
    scope:'Internal synthetic sweep inputs, per implementation. Baseline omits checkEvents and its dependent checkGap except for the vertex merger, where only the reservation and exhaustion checks are disabled.',
    sha256LF,summary,rows})+'\n',{flag:'wx'})
  console.log(summary)
}
