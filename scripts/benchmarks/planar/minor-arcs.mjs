import {computePlanarContours,certifyPlanarBoolean} from '../../../packages/kjdraw-sdk/src/index.js'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const sha=()=>createHash('sha256').update(readFileSync(new URL('../../../packages/kjdraw-sdk/src/assets/kjcontour.wasm',import.meta.url))).digest('hex')
const wasm=sha()
// Counterclockwise input triples [x,y,bulge]. Major arcs are never needed.
// The tests construct the expected geometry directly, without native clipping.
const disk = (x,y,r) => [[x-r,y,1],[x+r,y,1]]
const box = (x,y,u,v) => [[x,y,0],[u,y,0],[u,v,0],[x,v,0]]
const cases=[]
for (const k of [1/1024,3/128,1/16,5/32,7/32,3/8,0.5,13/16,15/16,1-2**-10,1]){
  const x=2*k, h=1-k*k, r=1+k*k, d=k*k, u=d/2
  const a=[[-x,h,0],[x,h,k]]
  const b=disk(0,0,r)
  const c=disk(0,r-u,u)
  const c2=disk(0,h+d,d/2)
  const c3=disk(0,r+u,u)
  const p=disk(0,-h,r),q=disk(0,h,r)
  const north=box(-1,r,1,3)
  const notch=[[-x,h,-k],[x,h,0],[x,3,0],[-x,3,0]]
  const boxCutter=box(-3,h,3,3)
  const shell=[[-x,h,k],[x,h,0]]
  cases.push(
    ['subarc intersection '+k,'intersection',a,b,[a]],
    ['subarc subtraction '+k,'difference',a,b,[]],
    ['subarc union '+k,'union',a,b,[b]],
    ['chord cutter '+k,'intersection',b,boxCutter,[a]],
    ['mirrored cut '+k,'intersection',p,q,[[[-x,0,k],[x,0,k]]]],
    ['opposite shared '+k,'union',notch,a,[box(-x,h,x,3)]],
    ['opposite empty '+k,'intersection',notch,a,[]],
    ['opposite subtraction '+k,'difference',a,notch,[a]],
    ['internal tangent union '+k,'union',a,c,[a]],
    ['internal tangent intersection '+k,'intersection',a,c,[c]],
    ['internal tangent hole '+k,'difference',a,c,[a],[c]],
    ['outer tangent '+k,'union',a,c3,[a,c3]],
    ['outer tangent empty '+k,'intersection',a,c3,[]],
    ['partial diameter '+k,'intersection',a,shell,[]],
    ['partial diameter difference '+k,'difference',a,shell,[a]],
    ['inside '+k,'intersection',a,c2,[c2]],
    ['hole '+k,'difference',a,c2,[a],[c2]],
    ['roof union '+k,'union',a,north,[a,north]],
    ['roof intersection '+k,'intersection',a,north,[]],
    ['roof subtraction '+k,'difference',a,north,[a]],
  )
  for(const delta of [2**-25,2**-21]){
     const gapbox=box(-1,r+delta,1,3)
     const gapdisk=disk(0,r+u+delta,u)
     const almost=disk(0,r-u-delta,u)
     for(const [name,cutter] of [['disk',gapdisk],['box',gapbox]]){
       cases.push(['microgap '+name+' '+k+' '+delta,'union',a,cutter,[a,cutter]])
       cases.push(['microgap empty '+name+' '+k+' '+delta,'intersection',a,cutter,[]])
     }
     if(delta<u)cases.push(['nearly touching hole '+k+' '+delta,'difference',a,almost,[a],[almost]])
  }
}

function reverse(p) {
  return p.map((_,i)=>{
    const j=p.length-1-i
    return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
  })
}
const ring = p => ({closed:true,vertices:p.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})

function fixture([name,operation,a,b,outer,holes=[]],index) {
  // Similarities only. The transformed vertices still fit exactly into f64.
  const [m,n] = [[1,0],[0,1],[3,4],[-4,3],[5,12],[7,-24]][index%6]
  const o = [0,99_000_000,-99_000_000][index%3]
  const s = index===0 ? 1 : 2**(index%8-4)
  const sign = index%2 ? -1 : 1
  const transform = pts => {
    const q = pts.map(([x,y,k])=>[o+s*(m*x-n*y),-o+sign*s*(n*x+m*y),sign*k])
    const j = index%pts.length
    const p = q.slice(j).concat(q.slice(0,j))
    return sign<0 ? reverse(p) : p
  }
  const input = (p,bit)=>index&bit ? reverse(transform(p)) : transform(p)
  const raw = [input(a,1),input(b,2)]
  if(operation!=='difference' && index%2) raw.reverse()
  const request = {operation,contours:raw.map(ring),tolerance:1e-7}
  const contours = [
    ...outer.map(p=>({...ring(transform(p)),hole:false})),
    ...holes.map(p=>({...ring(reverse(transform(p))),hole:true})),
  ]
  if(index%2) contours.reverse()
  return {request,contours,name:name+' #'+index}
}



assert.equal(cases.length,329)
assert.equal(process.argv.length,3,'Supply a new report filename')
const rows=[]
const counts={verified_exact:0,unverified:0,topology:0,refused:0}
for(let i=0;i<12;i++)for(const item of cases){
  const {name,request,contours}=fixture(item,i)
  assert.equal(certifyPlanarBoolean(request,contours).status,'verified_exact',name)
  const holes=rings=>rings.filter(c=>c.hole).length
  let status, reason
  try{
    const g=await computePlanarContours(request)
    const proof=certifyPlanarBoolean(request,g.contours)
    status=g.contours.length!==contours.length || holes(g.contours)!==holes(contours) ? 'topology' : proof.status
    reason=proof.reason
  }catch(e){
    if(e.details?.status!=='refused' && !e.message.startsWith('Contour operation refused:'))throw e
    status='refused'
    reason=e.message
  }
  counts[status]++
  rows.push({name,request,status,reason})
}
assert.equal(sha(),wasm)
assert.equal(rows.length,3948)
console.log({wasm,counts})
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.geometry.minor-arcs.v1',node:process.version,
  wasm,scriptSha256:createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex'),
  counts,rows})+'\n',{flag:'wx'})
assert.equal(counts.verified_exact,rows.length)
