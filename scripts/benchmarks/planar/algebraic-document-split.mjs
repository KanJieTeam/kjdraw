import {registerHooks} from 'node:module'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const root='packages/kjdraw-sdk/src/'
const uri=p=>pathToFileURL(resolve(p)).href
const file=root+'geometry/algebraic-boundary.js'
const pins=()=>Object.fromEntries([file,root+'planar-contours.js',root+'geometry/network-embedding.js'].map(f=>[f,createHash('sha256').update(readFileSync(f)).digest('hex')]))
const baseline=pins()
const src=readFileSync(file,'utf8'),key='const network = freezeNetwork({'
assert.equal(src.split(key).length,2)
const patched=src.replace(key,'globalThis.checkSplit(walks,faces,edges); '+key)
const hook=registerHooks({load(u,c,next){return u===uri(file)?{format:'module',source:patched,shortCircuit:true}:next(u,c)}})
const {createKJDrawSDK,previewAlgebraicNetwork}=await import(uri(root+'index.js'))
hook.deregister()

// Canonical cyclic sequence, with orientation retained. Opposite uses on
// the same divider belong to different faces, even when it is a bridge
// between two contacts of the boundary.
function cycle(w){
  return w.map((_,i)=>[...w.slice(i),...w.slice(0,i)].join(' ')).sort()[0]
}
function signature(shell,holes=[]){
  return [shell?cycle(shell):'outside',...holes.map(cycle).sort()].join(' | ')
}
function expected(side){
  const outside=signature(null,[['-B','-B','-L','-T','-T','-R']])
  const left=['B','S','T','L'],right=['B','R','T','-S']
  const hole=['-C','-C'],disk=signature(['C','C'])
  if(side>0)return [outside,signature(left,[hole]),signature(right),disk].sort()
  const lc=signature(['B','S','-C','-C','S','T','L'])
  if(!side)return [outside,lc,signature(['B','R','T','-S','-S']),disk].sort()
  return [outside,lc,signature(['B','R','T','-S','-C','-C','-S']),
    signature(['C','C','S']),signature(['C','C','-S'])].sort()
}
function actual({graph:g,sourceIds},rev){
  const seen=new Set()
  const loops=g.walks.map(w=>w.map(h=>{
    assert(!seen.has(h));seen.add(h)
    const e=g.edges[h>>1],labels=new Set()
    for(const u of e.uses){
      const id=sourceIds[u.source],back=!!(Number(u.reverse)^(h&1)^Number(id==='S2')^Number(rev&&id[0]!=='C'))
      labels.add((back?'-':'')+id[0])
    }
    assert.equal(labels.size,1)
    return [...labels][0]
  }))
  assert.equal(seen.size,2*g.edges.length)
  return g.faces.map(f=>signature(f.shell===null?null:loops[f.shell],f.holes.map(i=>loops[i]))).sort()
}
const rows=[]
for(const dx of [0,2**26])for(const kind of ['circle','arc','bulge'])for(const rev of [false,true])for(const duplicate of [false,true])for(const side of [-1,0,1]){
 const doc=createKJDrawSDK().createDocument({units:'millimeter'})
 const X=dx+15+side*(dx?2**-26:2**-49)
 const pt=(x,y)=>[dx+x,dx+y,0],center=pt(10,15)
 await doc.transact('Pierced plate with divider',tx=>{
   const line=(id,start,end)=>tx.createEntity('LINE',rev?{start:end,end:start}:{start,end},{id})
   const p=[pt(0,0),pt(40,0),pt(40,30),pt(0,30)]
   p.forEach((a,i)=>line('BRTL'[i],a,p[(i+1)%4]))
   line('S',[X,dx,0],[X,dx+30,0])
   if(duplicate)line('S2',[X,dx+30,0],[X,dx,0])
   if(kind==='circle')tx.createEntity('CIRCLE',{center,radius:5},{id:'C'})
   if(kind==='arc')for(let j=0;j<2;j++)tx.createEntity('ARC',{center,radius:5,startAngle:j*Math.PI,endAngle:(1-j)*Math.PI},{id:'C'+j})
   if(kind==='bulge')tx.createEntity('LWPOLYLINE',{closed:true,vertices:[{point:pt(5,15),bulge:1},{point:pt(15,15),bulge:1}]},{id:'C'})
 })
 const ids=doc.listEntities().map(e=>e.id)
 if(rev)ids.reverse()
 const before=doc.serialize()
 for(const fault of ['control','walk',...(side>0?['hole']:[])]){
   const row={dx,kind,rev,duplicate,side,fault,hits:0}
   globalThis.checkSplit=(walks,faces)=>{
     row.hits++
     if(fault==='walk')[walks[0][0],walks[1][0]]=[walks[1][0],walks[0][0]]
     if(fault==='hole'){
       const left=faces.find(f=>f.shell!==null&&f.holes.length===1)
       const right=faces.find(f=>f.shell!==null&&!f.holes.length&&walks[f.shell].length===4)
       right.holes.push(left.holes.pop())
     }
   }
   try{
     const g=await previewAlgebraicNetwork(doc,{ids,expectedRevision:doc.revision})
     row.status='returned'
     row.faces=actual(g,rev)
     row.correct=JSON.stringify(row.faces)===JSON.stringify(expected(side))
   }catch(e){if(!e.details)throw e;row.status=e.details.code;row.reason=e.details.reason}
   assert.equal(doc.serialize(),before)
   rows.push(row)
 }
}
assert.deepEqual(pins(),baseline)
console.log(Object.entries(Object.groupBy(rows,r=>[r.fault,r.status,r.correct,r.reason])).map(([k,v])=>[k,v.length]))
writeFileSync(process.argv[2],JSON.stringify({baseline,rows},null,2),{flag:'wx'})
