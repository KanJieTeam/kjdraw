// Run from a built checkout. The two private helpers are exposed only in memory.
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {basename,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=resolve('packages/kjdraw-sdk/src/geometry')
const baseline=process.argv[3]==='--baseline'
assert.equal(process.argv.length,baseline?4:3)
const files=[fileURLToPath(import.meta.url)]
for(const f of ['network-slab-budget','network-order','arc-certificate','angular-cuts','angular-interval'])
  for(const e of baseline?['js']:['ts','js']) files.push(resolve(root,f+'.'+e))
const sha=data=>createHash('sha256').update(data).digest('hex')
const inventory=()=>Object.fromEntries(files.map(f=>[basename(f),sha(readFileSync(f,'utf8').replaceAll('\r\n','\n'))]))
const before=inventory()

async function run(ext){
  const {AngularCuts}=await import(pathToFileURL(resolve(root,'angular-cuts.js')))
  const {piece,at}=await import(pathToFileURL(resolve(root,'arc-certificate.js')))
  const url=pathToFileURL(resolve(root,'network-slab-budget.'+ext))
  let src=readFileSync(url,'utf8')
  if(ext==='ts') src=stripTypeScriptTypes(src,{mode:'transform'})
  src=src.replace(/from ['"](\..*?)['"]/g,(_,p)=>"from '"+new URL(p,url).href+"'")
  src+='\nexport {angularProjection,projectedOrder,recountProjected'+(baseline?'':',projectionOwners')+'}\n'
  const mod=await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))
  const {angularProjection,projectedOrder,recountProjected}=mod
  const E={x:1n,y:0n},W={x:-1n,y:0n},N={x:0n,y:1n},S={x:0n,y:-1n}
  const summary={cases:0,wrongAttribution:0,missedFeasible:0,acceptedUndercost:0,required:{}}
  const digest=createHash('sha256'),examples=[]
  for(const y of [false,true]) for(const reverse of [false,true])
    for(const arcReverse of [false,true]) for(const swap of [false,true])
      for(const d of [18,19,23,36,37,42,54,62,72,83]){
        const owner=new AngularCuts(0,96,0n,0n,1n)
        const stop=y?90:180
        const [trim]=owner.split(0,0,0,arcReverse,arcReverse?stop:d,arcReverse?d:stop)
        const p=arcReverse?trim.end:trim.start
        const arc={...(arcReverse?piece(W,E,0,-1n,1n):piece(E,W,0,1n,1n)),trim,
          cuts:[trim.start,trim.end]}
        const A=y?S:E,B=y?N:W
        const edge=reverse?piece(B,A,1,-1n,1n):piece(A,B,1,1n,1n)
        const overlap={...edge,cuts:[at(edge.a),p,at(edge.b)]}
        const edges=swap?[overlap,arc]:[arc,overlap]
        const projection=angularProjection(y,arc,p)
        const owners=baseline?undefined:mod.projectionOwners(edges)
        if(!baseline) assert.equal(owners.get(p),arc)
        for(const axis of [y,!y]){
          const a=angularProjection(axis,arc,p),b=angularProjection(axis,overlap,p,owners)
          if(projectedOrder(a,b)!==0) summary.wrongAttribution++
        }
        let needed
        for(let limit=3;limit<10;limit++){
          try{
            recountProjected(y,[{projection}],limit,edges,new Map())
            needed=limit
            break
          } catch(e){
            if(e.details?.reason!=='subdivision budget') throw e
          }
        }
        assert(needed!==undefined)
        summary.cases++
        summary.required[needed]=(summary.required[needed]??0)+1
        // One monotone semicircle, with the subarc on exactly one
        // side of the level. One distinct hit hence two fence spans.
        // The common closed slab costs 2+2, the other costs 1+2.
        if(needed>4) summary.missedFeasible++
        if(needed<4) summary.acceptedUndercost++
        const row={y,reverse,arcReverse,swap,d,needed}
        digest.update(JSON.stringify(row))
        if(d===37&&!reverse&&!arcReverse&&!swap)examples.push(row)
      }
  assert.equal(summary.wrongAttribution>0,baseline)
  assert.equal(summary.missedFeasible>0,baseline)
  assert.equal(summary.acceptedUndercost,0)
  return {summary,examples,decisionDigest:digest.digest('hex')}
}
const js=await run('js')
const ts=baseline?null:await run('ts')
if(ts) assert.deepEqual(js,ts)
assert.deepEqual(before,inventory())
const report={schema:'kjdraw.slab-owners.v1',baseline,node:process.version,sha256LF:before,js,ts,
  scope:['Single shared angular point on two coincident sources. Direct private recount only.',
    'Late post-compaction fixtures use the same point object in each cut array.']}
writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(js.summary))
