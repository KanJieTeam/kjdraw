// Node 24+. Synthetic correlated faults, entirely in memory. Suppress
// contacts in a native batch AND the shared support oracle before the
// native cross-check. Never change either offline checker or branchContact.
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'

const sdk=new URL('../../../packages/kjdraw-sdk/src/geometry/',import.meta.url)
const boundary=new URL('algebraic-boundary.js',sdk)
const sweep=new URL('network-sweep.js',sdk)
const shared=new URL('arc-certificate.js',sdk)
const independent=new URL('network-contact.js',sdk)
const modules=[boundary,sweep,shared,...(existsSync(independent)?[independent]:[])]
const hash=s=>createHash('sha256').update(s).digest('hex')
const files=()=>Object.fromEntries(modules.map(u=>[u.pathname.split('/').at(-1),hash(readFileSync(u))]))
const originals=files()
const paths={direct:'all-pairs',indexed:'indexed-pairs',sweep:'atom-sweep'}
const line=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const upper=line(-5,0,5,0,-1)
const secant=line(-7,3,8,3)
const other=line(-5,6,5,6,1)
// Two open arcs / lines with 4 distinct ends and k interior contacts:
// V=4+k, E=2+2k, F=k when k>0; without contacts V=4, E=2, F=1.
// The tangent meets the upper semicircle at (3,4). The two horizontal
// secants (line and radical axis of two circles) meet it at (+/-4,3).
const fixtures=[
  ['line-line',[line(-7,0,8,0),line(-8,-1,9,5)],1],
  ['line-arc-tangent',[upper,line(-1,7,7,1)],1],
  ['line-arc-single',[upper,line(1,3,8,3)],1],
  ['line-arc-double',[upper,secant],2],
  ['arc-arc-tangent',[upper,line(-1,12,19,12,1)],1],
  ['arc-arc-single',[upper,line(2,3,12,3,-1)],1],
  ['line-arc-irrational',[upper,line(-8,2,8,2)],2],
  ['arc-arc-double',[upper,other],2],
  ['line-arc-drop-left',[upper,secant],2,'left'],
  ['line-arc-drop-right',[upper,secant],2,'right'],
  ['arc-arc-drop-left',[upper,other],2,'left'],
  ['arc-arc-drop-right',[upper,other],2,'right']
]
function once(s,regexp,replacement){
  assert.equal([...s.matchAll(regexp)].length,1,'missing or ambiguous hook '+regexp)
  return s.replace(regexp,replacement)
}
const clearance=process.argv[3]==='--clearance'||process.argv[5]==='--clearance'
function instrument(mode,path){
  let b=readFileSync(boundary,'utf8'),s=readFileSync(sweep,'utf8'),a=readFileSync(shared,'utf8')
  const extra=/^[ \t]*checkSweep\(points,\s*unique,\s*position\);[ \t]*$/gm
  const call=/branchContact\(a\.s,\s*b\.s\)/g
  // The optional additional tip pass is only undone for the baseline.
  // Preserve the sweepTips = checkSweepTips(all) fallback assignment.
  const tipPass=/^[ \t]*checkSweepTips\(all\);[ \t]*$/gm
  const independentImport=/import \{ branchContact \} from '\.\/network-contact\.js';/g
  const oldImport="import { intersections as branchContact } from './arc-certificate.js';"
  const tipGuard=!!b.match(tipPass)
  const patched=!!b.match(extra)
  assert.equal(patched,call.test(s),'inconsistent SDK generation')
  if(clearance){
    assert.ok(patched)
    // Omit the same root from the native batch, shared list, and
    // independent support pair at the point of use. Both paths retain
    // the complete sweep. The only difference is the final gap test.
    s=once(s,/branchContact\(a\.s, b\.s\)/g,
      "globalThis.__kjDrop('support',branchContact(a.s, b.s),(p,q)=>compare(X(p),X(q)))")
    if(mode==='baseline')s=once(s,/checkGap\(a, b\);/g,'')
  }else if(mode==='candidate')assert.ok(patched,'rebuild SDK or run --baseline-only')
  else if(patched){
    b=once(b,extra,'')
    s=once(s,independentImport,oldImport)
    // Reproduce the original shared-support control without the newer
    // independent open-interval clearance check.
    s=once(s,/checkGap\(a, b\);/g,'')
    if(tipGuard)b=once(b,tipPass,'')
    if(b.match(independentImport))b=once(b,independentImport,oldImport)
  }
  assert.match(b,/sweepTips = checkSweepTips\(all\);/)
  assert.match(b,/\.\.\.checkSweep\(points,\s*unique,\s*position\)/)
  if(path==='indexed')b=once(b,/const directAuditLimit = 128;/g,'const directAuditLimit = 0;')
  if(path==='sweep')b=once(b,/const switchAt = Math\.min\(contactPairBudget,.*?;/g,'const switchAt = 0;')
  b=once(b,/function decodeEvents\(e, f, row, exponent\) \{/g,
    "$&\n row=globalThis.__kjDrop('native',row,(x,y)=>cmp(nativePoint(x,exponent),nativePoint(y,exponent)));")
  // Wrap the exported predicate only once, also for line / circle
  // arguments which the original implementation swaps recursively.
  a=once(a,/export function intersections\(e, f\) \{/g,`
    export function intersections(e,f){
      const x=p=>({a:p.x,b:p.u,r:p.r,w:p.w})
      return globalThis.__kjDrop('shared',originalIntersections(e,f),(p,q)=>compare(x(p),x(q)))
    }
    function originalIntersections(e, f) {`)
  a=once(a,/return intersections\(f, e\);/g,'return originalIntersections(f,e);')
  const changed=new Map([[boundary.href,b],[sweep.href,s],[shared.href,a]])
  const hook=registerHooks({load(u,c,next){
    return changed.has(u)?{format:'module',shortCircuit:true,source:changed.get(u)}:next(u,c)
  }})
  return {hook,patched,tipGuard}
}
async function worker(mode,path){
  assert.ok(mode==='baseline'||mode==='candidate')
  assert.ok(Object.hasOwn(paths,path))
  const {hook,patched,tipGuard}=instrument(mode,path)
  const {computeAuditedAlgebraicNetwork:run}=await import('../../../packages/kjdraw-sdk/src/index.js')
  hook.deregister()
  const {checkNetwork}=await import('./algebraic-network-check.mjs')
  const {auditNetwork}=await import('./algebraic-network-audit.mjs')
  const rows=[]
  for(const [id,curves,k,which='all'] of fixtures){
    const raw=curves.map(s=>[s.start[0],s.start[1],s.bulge,s.end[0],s.end[1]])
    const row={id}
    for(const fault of ['none','native','shared','both']){
      const removed=clearance?{native:0,shared:0,support:0}:{native:0,shared:0}
      globalThis.__kjDrop=(source,roots,compare)=>{
        if(!roots?.length || fault!=='both'&&fault!==source)return roots
        if(which==='all'){
          removed[source]+=roots.length
          return []
        }
        assert.equal(roots.length,2,id)
        const sorted=roots.slice().sort(compare)
        assert.ok(compare(...sorted)<0)
        ++removed[source]
        return [sorted[which==='left'?1:0]]
      }
      let outcome
      try{
        const {audit,network}=await run(structuredClone(curves))
        assert.equal(audit.method,paths[path])
        const counts=[network.points.length,network.edges.length,network.faces.length]
        const n=k-removed.native
        assert.deepEqual(counts,[4+n,2+2*n,Math.max(n,1)],id)
        const offline={}
        for(const judge of [checkNetwork,auditNetwork]){
          try{
            judge(raw,JSON.parse(JSON.stringify(network)))
            offline[judge.name]='accepted'
          }catch(e){
            offline[judge.name]=e.message
          }
        }
        outcome={status:'accepted',counts,offline,sha256:hash(JSON.stringify(network))}
      }catch(e){
        if(e.details?.code!=='validation_failed')throw e
        outcome={status:'validation_failed',reason:e.details.reason??e.message}
      }
      row[fault]={removed,...outcome}
    }
    rows.push(row)
  }
  process.stdout.write(JSON.stringify({mode,path,patched,tipGuard,originals,rows}))
}
function collect(mode,path){
  const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--worker',mode,path,...(clearance?['--clearance']:[])],{encoding:'utf8'})
  if(result.status!==0)throw new Error(result.stderr||String(result.error||result.signal))
  const data=JSON.parse(result.stdout)
  assert.deepEqual(data.originals,originals)
  return data
}
if(process.argv[2]==='--worker'){
  await worker(process.argv[3],process.argv[4])
}else{
  const only=process.argv[3]==='--baseline-only'
  assert.equal(process.argv.length,only||clearance?4:3,'Supply new-report.json and optionally --baseline-only or --clearance')
  const output=process.argv[2]
  assert.ok(output&&!existsSync(output),'Use a new report filename')
  const runs=[]
  for(const path of Object.keys(paths)){
    const baseline=collect('baseline',path)
    const candidate=only?undefined:collect('candidate',path)
    runs.push({path,baseline,candidate})
  }
  let baselineAccepted=0,candidateRejected=0,controls=0,oneSidedRejected=0
  for(const {path,baseline,candidate} of runs){
    for(const [i,[id,,k,which='all']] of fixtures.entries()){
      const context=path+' '+id
      const removed=which==='all'?k:1
      for(const data of candidate?[baseline,candidate]:[baseline]){
        const row=data.rows[i]
        assert.equal(row.id,id)
        assert.equal(row.none.status,'accepted',context)
        assert.deepEqual(row.none.offline,{checkNetwork:'accepted',auditNetwork:'accepted'},context)
        assert.deepEqual(row.none.removed,clearance?{native:0,shared:0,support:0}:{native:0,shared:0})
        assert.equal(row.none.sha256,runs[0].baseline.rows[i].none.sha256,context)
        ++controls
        for(const side of ['native','shared']){
          const r=row[side]
          assert.equal(r.status,'validation_failed',context)
          assert.equal(r.reason,'native contact count',context)
          assert.equal(r.removed[side==='native'?'shared':'native'],0)
          assert.ok(r.removed[side]>=removed)
          ++oneSidedRejected
        }
        const bad=row.both
        assert.equal(bad.removed.native,removed,context)
        assert.ok(bad.removed.shared>=removed)
        if(data===baseline){
          assert.equal(bad.status,'accepted',context+' '+bad.reason)
          if(clearance)assert.ok(bad.removed.support>=removed,context)
          else assert.ok(bad.removed.shared>=2*removed,context)
          assert.notEqual(bad.sha256,row.none.sha256)
          assert.equal(bad.offline.checkNetwork,'missing contact',context)
          assert.equal(bad.offline.auditNetwork,'missing cross-support contact',context)
          ++baselineAccepted
        }else{
          assert.equal(bad.status,'validation_failed',context)
          if(clearance){
            assert.ok(bad.removed.support>=removed,context)
            assert.match(bad.reason,/^(?:inverted branch|nonpositive interior|zero branch) clearance$/,context)
          }else assert.equal(bad.reason,'unsplit interior contact',context)
          ++candidateRejected
        }
      }
    }
  }
  const summary={paths:Object.keys(paths),faults:fixtures.length,controls,oneSidedRejected,baselineAccepted,
    candidateRejected:only?null:candidateRejected}
  assert.deepEqual(files(),originals)
  writeFileSync(output,JSON.stringify({schema:clearance?'kjdraw.clearance.v1':'kjdraw.silent-contact.v1',node:process.version,clearance,
    scope:'Synthetic correlated omissions. No naturally occurring wrong output is asserted.',summary,
    scriptSha256:hash(readFileSync(new URL(import.meta.url))),fixtures,runs})+'\n',{flag:'wx'})
  console.log(summary)
}
