// Direct test of the private gap planner, run from a built checkout.
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {basename,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=resolve('packages/kjdraw-sdk/src/geometry')
const baseline=process.argv[3]==='--baseline'
assert.ok(process.argv[2]&&process.argv.length===(baseline?4:3))
const files=[fileURLToPath(import.meta.url)]
for(const f of ['network-slab-budget','network-order','arc-certificate','algebraic-boundary'])
  for(const e of ['ts','js']) files.push(resolve(root,f+'.'+e))
const sha=data=>createHash('sha256').update(data).digest('hex')
const inventory=()=>Object.fromEntries(files.map(f=>[basename(f),sha(readFileSync(f,'utf8').replaceAll('\r\n','\n'))]))
const before=inventory()

// Twice lcm(1,...,10). The fixtures have integer line slopes and
// integer intercepts, with all nonzero slope differences at most 10.
const K=5040
const ordered=a=>Array.from(new Set(a)).sort((a,b)=>a-b)
const between=(v,a,b)=>Math.min(a,b)<=v&&v<=Math.max(a,b)
const reverse=([a,b,c,d])=>[c,d,a,b]
const vertical=([a,,c])=>a===c
function equation([a,b,c,d]) {
  if(a===c) return null
  const m=(d-b)/(c-a)
  assert(Number.isSafeInteger(m))
  return [m,(b-m*a)*K]
}
function contains(line,[x,y]) {
  const [a,b,c,d]=line
  if(!between(x,a*K,c*K)||!between(y,b*K,d*K)) return false
  const eq=equation(line)
  return !eq||y===eq[0]*x+eq[1]
}
function graph(seq) {
  const vertices=seq.flatMap(([a,b,c,d])=>[[a*K,b*K],[c*K,d*K]])
  for(const [i,a] of seq.entries()) for(const b of seq.slice(0,i)) {
    let e=equation(a),f=equation(b)
    if(!e&&!f) continue
    let x
    if(!e||!f) {x=(e?b[0]:a[0])*K;e=e??f}
    else {
      if(e[0]===f[0]) continue
      assert(Math.abs(e[0]-f[0])<=10)
      x=(f[1]-e[1])/(e[0]-f[0])
    }
    const y=e[0]*x+e[1]
    assert(Number.isSafeInteger(x)&&Number.isSafeInteger(y)&&x%2===0)
    if(contains(a,[x,y])&&contains(b,[x,y])) vertices.push([x,y])
  }
  const spans=[]
  const points=seq.map(s=>{
    const j=Number(vertical(s)),seen=new Map()
    for(const p of vertices) if(contains(s,p)) seen.set(p[j],p)
    const row=ordered(seen.keys()).map(k=>seen.get(k))
    if(s[j]>s[j+2]) row.reverse()
    for(let i=1;i<row.length;i++) spans.push([row[i-1][0],row[i][0]])
    return row
  })
  return {points,spans,events:ordered(vertices.map(v=>v[0]))}
}

function exhaustive(seq,mandatory,g) {
  const fixed=new Set(mandatory.map(v=>v*K))
  const events=ordered([...fixed,...g.events])
  const gaps=events.slice(1).map((v,i)=>(v+events[i])/2)
  const nodes=[-Infinity,...ordered([...events,...gaps]),Infinity]
  const hitCount=x=>{
    if(!Number.isFinite(x)) return 0
    assert(Number.isSafeInteger(x))
    const hits=new Set()
    for(const s of seq) if(between(x,s[0]*K,s[2]*K)) {
      const eq=equation(s)
      if(eq) hits.add(eq[0]*x+eq[1])
      else {hits.add(s[1]*K);hits.add(s[3]*K)}
    }
    return hits.size+1
  }
  const fees=nodes.map(hitCount)
  const prices=nodes.map((a,i)=>nodes.map((b,j)=>{
    if(i>=j) return Infinity
    let amount=fees[i]+fees[j]
    for(const [x,y] of g.spans) {
      const occupied=x===y?a<=x&&x<=b:Math.min(x,y)<b&&a<Math.max(x,y)
      if(occupied) amount++
    }
    return amount
  }))
  const optional=events.length+gaps.length-fixed.size
  assert(optional<=15)
  const best=Array(optional+1).fill(Infinity),strict=best.slice()
  let subsets=0
  // Each branch picks its next boundary or skips it. A mandatory level
  // cannot be skipped. No dominance pruning, objective or SDK route reuse.
  function visit(i,n,peak,usesEvent) {
    for(let j=i+1;j<nodes.length;j++) {
      const charge=Math.max(peak,prices[i][j]),x=nodes[j]
      if(j===nodes.length-1) {
        best[n]=Math.min(best[n],charge)
        if(!usesEvent) strict[n]=Math.min(strict[n],charge)
        subsets++
      } else if(fixed.has(x)) {
        visit(j,n,charge,usesEvent)
        break
      } else visit(j,n+1,charge,usesEvent||events.includes(x))
    }
  }
  visit(0,0,0,false)
  assert.equal(subsets,2**optional)
  for(let i=1;i<=optional;i++) {
    best[i]=Math.min(best[i],best[i-1])
    strict[i]=Math.min(strict[i],strict[i-1])
  }
  function verify(output,limit) {
    const levels=[0]
    let optionalEvents=0,nonDyadic=0
    for(const {n,d} of output) {
      assert(d>0n)
      const k=events.findIndex(v=>n*BigInt(K)<=BigInt(v)*d)
      assert(k>=0)
      const equal=n*BigInt(K)===BigInt(events[k])*d
      assert(equal||k>0)
      const x=equal?events[k]:gaps[k-1]
      if(equal&&!fixed.has(x)) {
        optionalEvents++
        if((x*2**4)%K!==0) nonDyadic++
      }
      const id=nodes.indexOf(x)
      assert(id>levels.at(-1))
      levels.push(id)
    }
    assert(mandatory.every(v=>levels.includes(nodes.indexOf(v*K))))
    levels.push(nodes.length-1)
    for(let i=1;i<levels.length;i++) assert(prices[levels[i-1]][levels[i]]<=limit)
    return {optionalEvents,nonDyadic}
  }
  return {best,strict,subsets,verify}
}

function* families() {
  const pool=[
    [0,0,1,0],[0,1,1,1],[0,2,2,2],[3,3,4,3],
    [1,2,4,2],[1,-1,1,3],[1,1,1,4],[3,-1,3,4],[4,2,1,2]
  ]
  for(let mask=1;mask<2**pool.length;mask++) {
    const seq=pool.filter((_,i)=>mask&(1<<i))
    for(const cuts of [[5],[-1,2,5],[1,3]]) yield {tag:'grid-'+mask,seq,cuts}
  }
  for(let mask=0;mask<3**4;mask++) {
    const seq=[]
    for(let x=0;x<4;x++) for(let i=0;i<1+Math.floor(mask/3**x)%3;i++) {
      const v=[x,0,x,1]
      seq.push(i%2?reverse(v):v)
    }
    for(const cuts of [[5],[0,3],[-1,1,3,5]]) yield {tag:'copies-'+mask,seq,cuts}
  }
  // Both original and reversed contributors at one common event.
  // The second pencil has the exact non-dyadic event (1/3,1/3).
  for(const rational of [false,true]) for(let mask=0;mask<16;mask++) {
    const beam=rational?[[0,0,2,2],[0,1,2,-3],[0,-1,2,7],[0,-2,2,12]]:
      [[-2,-2,2,2],[-2,0,2,0],[-2,2,2,-2],[-2,-4,2,4]]
    const main=beam.map((s,i)=>mask&(1<<i)?reverse(s):s)
    for(const seam of [false,true]) {
      const seq=seam?[...main,[0,-5,0,5],[0,3,0,-1]]:main
      for(const cuts of [[3],[-3,3],[0,3]]) yield {tag:'fan-'+Number(rational)+'-'+mask+'-'+Number(seam),seq,cuts}
    }
  }
}

function build(geometry,seq,g,axis) {
  const point=([x,y])=>({x:BigInt(axis?y:x),y:BigInt(axis?x:y)})
  const groups=new Map(),copies=new Map()
  for(const [i,s] of seq.entries()) {
    const [a,b,c,d]=s
    const e=geometry.piece(point([a,b]),point([c,d]),i,0n,1n)
    e.cuts=g.points[i].map(p=>({...point(p),u:0n,v:0n,r:0n,w:BigInt(K)}))
    const key=[s.join(','),reverse(s).join(',')].sort()[0]
    if(groups.has(key)) {
      const first=groups.get(key)
      if(!copies.has(first)) copies.set(first,[])
      copies.get(first).push({curve:e,flipped:e.dx!==first.dx||e.dy!==first.dy})
    } else groups.set(key,e)
  }
  return {edges:[...groups.values()],copies}
}

async function run(ext) {
  const geometry=await import(pathToFileURL(resolve(root,'arc-certificate.'+ext)))
  const url=pathToFileURL(resolve(root,'network-slab-budget.'+ext))
  let src=readFileSync(url,'utf8')
  if(ext==='ts') src=stripTypeScriptTypes(src,{mode:'transform'})
  src=src.replace(/from ['"](\..*?)['"]/g,(_,p)=>"from '"+new URL(p,url).href+"'")
  const module=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {planGaps as inspect}\n').toString('base64'))
  const summary={families:0,subsets:0,probes:0,accepted:0,refused:0,missedFeasible:0,nonminimal:0,
    optionalEventUses:0,nonDyadicEventUses:0,largestMinimum:0}
  const digest=createHash('sha256'),samples=[]
  for(const {tag,seq,cuts} of families()) {
    const g=graph(seq),o=exhaustive(seq,cuts,g)
    summary.families++
    summary.subsets+=o.subsets
    digest.update(JSON.stringify([tag,cuts,o.best,o.strict]))
    for(const axis of [0,1]) {
      const {edges,copies}=build(geometry,seq,g,axis)
      const levels=cuts.map(x=>({n:BigInt(x),d:1n}))
      for(const [budget,peak] of o.best.entries()) for(const limit of [peak-1,peak]) {
        if(limit<1) continue
        const minimum=o.best.findIndex(x=>x<=limit)
        const oracle=baseline?o.strict:o.best
        const expected=oracle.findIndex(x=>x<=limit)
        const valid=expected>=0&&expected<=budget
        const detail={tag,cuts,axis,limit,budget,minimum,expected}
        let chosen
        try {
          chosen=module.inspect(axis===1,levels,limit,edges,copies,budget,true)
        } catch(e) {
          if(e.details?.code!=='unsupported_geometry'||e.details?.reason!=='subdivision budget') {
            console.error(detail,e.details)
            throw e
          }
        }
        summary.probes++
        digest.update(JSON.stringify([axis,budget,limit,chosen?.length??null]))
        if(Boolean(chosen)!==valid) console.error(detail,chosen)
        assert.equal(Boolean(chosen),valid,JSON.stringify(detail))
        if(!chosen) {
          summary.refused++
          if(minimum>=0&&minimum<=budget) {
            summary.missedFeasible++
            if(samples.length<3) samples.push(detail)
          }
          continue
        }
        assert.equal(chosen.length-cuts.length,expected,JSON.stringify(detail))
        const {optionalEvents,nonDyadic}=o.verify(chosen,limit)
        summary.optionalEventUses+=optionalEvents
        summary.nonDyadicEventUses+=nonDyadic
        summary.accepted++
        summary.largestMinimum=Math.max(summary.largestMinimum,minimum)
        if(expected>minimum) summary.nonminimal++
      }
    }
  }
  assert.equal(summary.missedFeasible>0,baseline)
  if(!baseline) assert(summary.nonDyadicEventUses>0&&summary.nonminimal===0)
  return {summary,decisionDigest:digest.digest('hex'),samples}
}
const js=await run('js'),ts=await run('ts')
assert.deepEqual(js,ts)
assert.deepEqual(before,inventory())
const report={schema:'kjdraw.slab-events.v1',baseline,node:process.version,sha256LF:before,js,ts,
  scope:['Internal fallback planner. All subsets of rational event and strict-gap candidates in the stated families.',
    'A separate rectilinear and integer-slope model computes intersections and clips open atoms.',
    'No statement about public heuristic optimality, arbitrary circular arcs or angular proxy motion.']}
writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(js.summary))
