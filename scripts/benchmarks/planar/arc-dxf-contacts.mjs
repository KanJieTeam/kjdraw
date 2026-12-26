// Synthetic DXF exports. The oracle uses the input fields, not the solver's
// rounded endpoint coordinates. See algebraic-boundary.md for the limits.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createDXFFileAdapter, previewAlgebraicNetwork } from '../../../packages/kjdraw-sdk/src/index.js'

const [output, reference] = process.argv.slice(2)
if (!output || existsSync(output)) throw Error('Pass a new JSON report path and optional decimal fixture path')
const src = '../../../packages/kjdraw-sdk/src/'
const files = [import.meta.url, ...['geometry/arc-angle-units','geometry/arc-degree-plan',
  'geometry/arc-export-index','geometry/arc-writeback-contacts','geometry/angular-cuts',
  'geometry/angular-interval','geometry/arc-certificate','geometry/planar-certificate',
  'geometry/algebraic-boundary','planar-contours','dxf-adapter'].map(s=>src+s+'.js'),src+'assets/kjcontour.wasm']
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const versions = () => Object.fromEntries(files.map(f=>[f.split('/').at(-1), hash(readFileSync(new URL(f,import.meta.url)))]))
const initial = versions()
const dxf = createDXFFileAdapter()
const arc = (s,t) => ['ARC',10,0,20,0,40,2,50,s,51,t]
const line = (x,y,u,v) => ['LINE',10,x,20,y,11,u,21,v]
const circle = (x,r) => ['CIRCLE',10,x,20,0,40,r]
const ascii = (a,b) => [0,'SECTION',2,'ENTITIES',0,...a,0,...b,0,'ENDSEC',0,'EOF',''].join('\n')
const preview = async d => (await previewAlgebraicNetwork(d,{
  expectedRevision:d.revision,ids:d.listEntities().map(x=>x.id)
})).graph
const view = new DataView(new ArrayBuffer(8))
function adjacent(x,step){
  if (!step || !x) return step ? step*Number.MIN_VALUE : x
  view.setFloat64(0,x)
  view.setBigUint64(0,view.getBigUint64(0)+BigInt(step*Math.sign(x)))
  return view.getFloat64(0)
}
function units(x){
  assert.ok(Number.isFinite(x))
  view.setFloat64(0,x)
  const b=view.getBigUint64(0), e=Number((b>>52n)&2047n), m=b&((1n<<52n)-1n)
  const value=e?((1n<<52n)|m)<<BigInt(e-1):m
  return x<0?-value:value
}
const scale=units(1), pi=units(Math.PI), turn=360n*scale*pi
const rad=x=>180n*units(x)*scale, deg=x=>units(x)*pi
function delta(x){
  return ((x+turn/2n)%turn+turn)%turn-turn/2n
}
function side(x,y,cw){
  const gap=delta(x-y)*(cw?-1n:1n)
  return gap<0n?-1:gap>0n?1:0
}
function ray(d){
  const x=d>90&&d<270?-1:1, y=d>180?-1:1
  if(d%90===0)return d%180===0?line(0,0,3*x,0):line(0,0,0,3*y)
  if(d%45===0)return line(0,0,3*x,3*y)
  return d%60===0?line(x,0,x,3*y):line(0,y,3*x,y)
}
function incidence(g,twin,flipped){
  const owners=[new Set(),new Set()]
  for(const {uses,from,to} of g.edges){
    if(uses.length>1){assert.ok(twin);return 1}
    for(const {source} of uses){owners[source].add(from);owners[source].add(to)}
  }
  const common=[...owners[0]].filter(v=>owners[1].has(v))
  if(!common.length)return -1
  assert.equal(common.length,1)
  const bounds=g.angleBounds[0]
  if(common[0]===(flipped?bounds.start:bounds.end))return 0
  assert.ok(!twin && common[0]!== (flipped?bounds.end:bounds.start))
  return 1
}
function tags(bytes){
  const lines=(typeof bytes==='string'?bytes:new TextDecoder().decode(bytes)).trimEnd().split(/\r?\n/)
  const arcs=[]
  let current
  for(let i=0;i<lines.length;i+=2){
    const code=Number(lines[i])
    if(!code){
      current=undefined
      if(lines[i+1]==='ARC'){current=[];arcs.push(current)}
    }
    if(current && (code===50||code===51))current[code-50]=Number(lines[i+1])
  }
  return arcs
}
const rows=[], summary={}
const counts=g=>[g.points.length,g.edges.length,g.walks.length,g.faces.length]
async function run(kind,r,cw,start,peer,bound,peerEdit){
  const twin=kind.startsWith('twin'), expected=side(rad(r),bound,cw)
  const row={kind,r,cw,start,peer,peerEdit,expected}
  const stats=summary[kind]??={checked:0,refused:0,failed:0}
  rows.push(row)
  try{
    const doc=await dxf.read(ascii(arc(start,start+(cw?15:5)),peer))
    const [a,b]=doc.listEntities()
    await doc.transact('Move endpoint',tx=>{
      tx.updateObject(a.id,{payload:{endAngle:r,clockwise:cw}})
      if(peerEdit!==undefined)tx.updateObject(b.id,{payload:cw?{endAngle:peerEdit}:{startAngle:peerEdit}})
    })
    const before=await preview(doc)
    row.before=counts(before)
    assert.equal(incidence(before,twin,false),expected)
    let bytes
    try { bytes=await dxf.write(doc,{version:'2018'}) }
    catch (e) {
      if (e.details?.code!=='precision_exhausted') throw e
      row.refusal=e.details.code
      // A fixed endpoint one float away from the horizontal seam
      // and a mobile endpoint strictly between them leave no slot.
      // Fail the benchmark if a representable control is refused.
      const peerOffset=delta(bound-deg(180))
      const editedOffset=delta(rad(r)-deg(180))
      const spacing=deg(adjacent(180,1)-180)
      const sign=peerOffset<0n?-1n:1n
      assert.ok(kind==='twin-deg' && peerOffset*sign===spacing &&
        editedOffset*sign>0n && editedOffset*sign<spacing,'unexpected precision refusal')
      stats.refused++
      return
    }
    row.angles=tags(bytes)
    const pair=row.angles[0], written=deg(pair[cw?0:1])
    assert.equal(delta(deg(pair[cw?1:0])-deg(start)),0n)
    if(kind.startsWith('ordinary')){
      for(const v of [written,rad(r)]){
        const gap=delta(v-bound)
        assert.ok((gap<0n?-gap:gap)*10n**75n>scale*pi,'indeterminate reference')
      }
    }
    assert.equal(side(written,twin?deg(row.angles[1][cw?1:0]):bound,cw),expected)
    const after=await preview(await dxf.read(bytes))
    row.after=counts(after)
    assert.equal(incidence(after,twin,cw),expected)
    assert.deepEqual(row.before,row.after)
    stats.checked++
  }catch(error){
    row.failure=error.message.slice(0,220)
    stats.failed++
  }
}
const angles=Array.from({length:360},(_,i)=>i).filter(i=>i%30===0||i%45===0)
for(const t of angles)for(const round of [0,-1,1])for(const cw of [false,true])for(const step of [0,-1,1]){
  const d=t+360*round, r=adjacent(d*Math.PI/180,step), start=d+(cw?10:-10)
  await run('line',r,cw,start,ray(t),deg(d))
  const other=v=>cw?arc(d-10,v):arc(v,d+10)
  for(const k of [0,-1,1]){
    const v=adjacent(d,k), q=adjacent(r,k)
    await run('twin-deg',r,cw,start,other(v),deg(v))
    await run('twin-rad',r,cw,start,other(d+(cw?-4:4)),rad(q),q)
  }
}
assert.equal(rows.length,2016)
let referenceSha256
if(reference){
  const input=readFileSync(reference)
  referenceSha256=hash(input)
  const fixtures=JSON.parse(input)
  for(const kind of ['line','circle']){
    const selected=fixtures.filter(r=>r.kind===kind).slice(0,64)
    assert.equal(selected.length,64)
    for(const h of selected)for(const cw of [false,true])for(const step of [0,-1,1]){
      const [whole,f]=h.target.split('.')
      const target=BigInt(whole+f.slice(0,90).padEnd(90,'0'))*scale*pi/10n**90n
      const other=kind==='line'?line(0,0,h.x,h.y):circle(h.x,h.r)
      await run('ordinary-'+kind+(step?'-control':'-challenge'),adjacent(h.rad,step),cw,cw?180:0,other,target)
    }
  }
  assert.equal(rows.length,2784)
}
assert.deepEqual(versions(),initial)
console.log(summary)
writeFileSync(output,JSON.stringify({schema:'kjdraw.arc-dxf-contacts.v1',node:process.version,
  versions:initial,referenceSha256,summary,rows})+'\n',{flag:'wx'})
if(Object.values(summary).some(s=>s.failed))process.exitCode=1
