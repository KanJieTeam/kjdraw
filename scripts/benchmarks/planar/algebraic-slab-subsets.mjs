// Disjoint, crossing, coincident and overlapping rectilinear inputs.
// Direct helper calls take independently noded pieces. No builder is used.
import {stripTypeScriptTypes} from 'node:module'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {basename,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=resolve('packages/kjdraw-sdk/src/geometry')
const baseline=process.argv[3]==='--baseline'
assert.ok(process.argv[2] && process.argv.length===(baseline?4:3))
const files=[fileURLToPath(import.meta.url)]
for(const f of ['network-slab-budget','network-order','arc-certificate','algebraic-boundary','network-slab-plan'])
  for(const e of ['ts','js']) {
    const p=resolve(root,f+'.'+e)
    if(existsSync(p)) files.push(p)
  }
const sha=data=>createHash('sha256').update(data).digest('hex')
const inventory=()=>Object.fromEntries(files.map(f=>[basename(f),sha(readFileSync(f,'utf8').replaceAll('\r\n','\n'))]))
const before=inventory()
const sorted=a=>Array.from(new Set(a)).sort((a,b)=>a-b)
const inside=(v,x,y)=>Math.min(x,y)<=v&&v<=Math.max(x,y)
const covers=([a,b,c,d],x,y)=>inside(x,a,c)&&inside(y,b,d)
const vertical=s=>s[0]===s[2]
const backwards=([a,b,c,d])=>[c,d,a,b]
function noded(seq) {
  // Include every original endpoint lying on a segment, and the unique
  // support crossing of each occupied horizontal/vertical pair.
  const vertices=seq.flatMap(([a,b,c,d])=>[[a,b],[c,d]])
  for(const h of seq) if(!vertical(h)) for(const v of seq) if(vertical(v)) {
    const x=v[0],y=h[1]
    if(covers(h,x,y)&&covers(v,x,y)) vertices.push([x,y])
  }
  const pieces=seq.map(s=>{
    const y=Number(vertical(s))
    const ts=sorted(vertices.filter(([u,v])=>covers(s,u,v)).map(p=>p[y]))
    if(s[y]>s[y+2]) ts.reverse()
    return ts.map(v=>y?[s[0],v]:[v,s[1]])
  })
  const atoms=pieces.flatMap(row=>row.slice(1).map((q,i)=>[row[i],q]))
  return {pieces,atoms,projections:sorted(vertices.map(p=>p[0]))}
}

function exhaustive(graph,cuts,includeEvents=false) {
  const levels=sorted([...cuts,...graph.projections])
  const candidates=levels.slice(1).map((x,i)=>(x+levels[i])/2)
  if(includeEvents) candidates.push(...levels.filter(x=>!cuts.includes(x)))
  assert(candidates.length<20)
  const events=sorted([...cuts,...candidates])
  const f=new Map()
  for(const x of events) {
    const hits=new Set()
    for(const [[u,v],[r,s]] of graph.atoms) if(inside(x,u,r)) {
      hits.add(v)
      if(u===r) hits.add(s)
    }
    f.set(x,hits.size+1)
  }
  // Enumerate subsets, testing every atomic interval in each child slab.
  // A vertical use lying on the fence counts on both sides.
  const prices=new Map()
  function cost(a,b) {
    const id=a+','+b
    if(!prices.has(id)) {
      let value=(f.get(a)??0)+(f.get(b)??0)
      for(const [[x],[y]] of graph.atoms) {
        if(x===y ? a<=x&&x<=b : Math.min(x,y)<b&&a<Math.max(x,y)) value++
      }
      prices.set(id,value)
    }
    return prices.get(id)
  }
  const best=Array(candidates.length+1).fill(Infinity),example=[]
  const subsetCount=2**candidates.length
  for(let mask=0;mask<subsetCount;mask++) {
    const chosen=candidates.filter((_,i)=>mask&(1<<i))
    const boundaries=[-Infinity,...sorted([...cuts,...chosen]),Infinity]
    let peak=0
    for(let i=1;i<boundaries.length;i++) peak=Math.max(peak,cost(boundaries[i-1],boundaries[i]))
    if(peak<best[chosen.length]) {
      best[chosen.length]=peak
      example[chosen.length]=chosen
    }
  }
  const thresholds=best.slice()
  for(let k=1;k<thresholds.length;k++) thresholds[k]=Math.min(thresholds[k],thresholds[k-1])
  function verify(output,limit) {
    const positions=[-Infinity]
    for(const {n,d} of output) {
      assert(d>0n)
      const i=levels.findIndex(x=>2n*n<=BigInt(2*x)*d)
      assert(i>=0)
      const fixed=2n*n===BigInt(2*levels[i])*d
      assert(fixed?(includeEvents||cuts.includes(levels[i])):i>0)
      const point=fixed?levels[i]:candidates[i-1]
      assert(positions.at(-1)<point)
      positions.push(point)
    }
    assert(cuts.every(c=>positions.includes(c)))
    positions.push(Infinity)
    for(let k=1;k<positions.length;k++) assert(cost(positions[k-1],positions[k])<=limit)
  }
  return {subsetCount,thresholds,example,verify}
}

function* families() {
  const pool=[
    [0,0,1,0],[0,1,1,1],[0,2,2,2],[3,3,4,3],
    [1,2,4,2],[1,-1,1,3],[1,1,1,4],[3,-1,3,4],[4,2,1,2]
  ]
  for(let mask=1;mask<2**pool.length;mask++) {
    const seq=pool.filter((_,i)=>mask&(1<<i))
    for(const cuts of [[5],[-1,2,5],[1,3]]) yield {mask,seq,cuts}
  }
  // Every weight vector with 1..3 uses per representative. Copies
  // alternate direction. The two end slabs may have no external fence.
  for(let mask=0;mask<3**5;mask++) {
    const seq=[]
    for(let x=0;x<5;x++) for(let i=0;i<1+Math.floor(mask/3**x)%3;i++) {
      const v=[x,0,x,1]
      seq.push(i%2?backwards(v):v)
    }
    for(const cuts of [[5],[0,4],[-1,1,3,5]]) yield {mask:512+mask,seq,cuts}
  }
}

function build(geometry,seq,pieces,axis) {
  const point=([x,y])=>({x:BigInt(axis?y:x),y:BigInt(axis?x:y)})
  const groups=new Map(),copies=new Map()
  for(const [i,s] of seq.entries()) {
    const [a,b,c,d]=s
    const e=geometry.piece(point([a,b]),point([c,d]),i,0n,1n)
    e.cuts=pieces[i].map(p=>geometry.at(point(p)))
    const key=[Math.min(a,c),Math.min(b,d),Math.max(a,c),Math.max(b,d)].join(',')
    if(groups.has(key)) {
      const first=groups.get(key)
      if(!copies.has(first)) copies.set(first,[])
      copies.get(first).push({curve:e,flipped:e.dx!==first.dx||e.dy!==first.dy})
    } else groups.set(key,e)
  }
  return {edges:[...groups.values()],copies}
}

async function run(ext) {
  const load=f=>import(pathToFileURL(resolve(root,f+'.'+ext)).href)
  const geometry=await load('arc-certificate')
  const {slabLedger}=await load('network-slab-budget')
  let plan
  if(!baseline) {
    const url=pathToFileURL(resolve(root,'network-slab-budget.'+ext))
    let src=readFileSync(url,'utf8')
    if(ext==='ts') src=stripTypeScriptTypes(src,{mode:'transform'})
    src=src.replace(/from ['"](\..*?)['"]/g,(_,p)=>"from '"+new URL(p,url).href+"'")
    const module=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {planGaps as inspect}\n').toString('base64'))
    plan=module.inspect
  }
  const summary={eventSubsets:0,eventOnly:0,directOptimal:0,directRefusals:0,families:0,enumeratedSubsets:0,probes:0,optimal:0,extraCuts:0,
    expectedRefusals:0,missedFeasible:0,largestMinimum:0}
  const digest=createHash('sha256'),samples=[],over=[]
  for(const {mask,seq,cuts} of families()) {
    const graph=noded(seq)
    const {subsetCount,thresholds,example,verify}=exhaustive(graph,cuts)
    const expanded=baseline?undefined:exhaustive(graph,cuts,true)
    summary.eventSubsets+=expanded?.subsetCount??0
    summary.families++
    summary.enumeratedSubsets+=subsetCount
    digest.update(JSON.stringify([seq,cuts,thresholds]))
    for(const axis of [0,1]) {
      const {edges,copies}=build(geometry,seq,graph.pieces,axis)
      for(const [budget,peak] of thresholds.entries()) for(const limit of [peak-1,peak]) {
        if(limit<1) continue
        const best=thresholds.findIndex(x=>x<=limit),feasible=best>=0&&best<=budget
        const adaptive={maxExtraCuts:budget,blocks:cuts.length+1}
        const detail={mask,cuts,axis,limit,budget,minimum:best>=0?best:null,
          witness:best>=0?example[best]:null}
        if(plan) {
          let chosen
          try {
            const levels=cuts.map(x=>({n:BigInt(2*x),d:2n}))
            chosen=plan(axis===1,levels,limit,edges,copies,budget)
          } catch(e) {
            if(e.details?.code!=='unsupported_geometry'||e.details?.reason!=='subdivision budget') throw e
          }
          assert.equal(chosen!==undefined,feasible,JSON.stringify(detail))
          if(feasible) {
            assert.equal(chosen.length-cuts.length,best,JSON.stringify(detail))
            verify(chosen,limit)
            summary.directOptimal++
          } else summary.directRefusals++
        }
        // Preserve the original strict-gap thresholds above. Check the
        // public ledger against the larger domain at those same budgets.
        const minimum=expanded?expanded.thresholds.findIndex(x=>x<=limit):best
        const possible=minimum>=0&&minimum<=budget
        if(possible&&!feasible) summary.eventOnly++
        let result
        try {
          const recount=slabLedger({axis,cuts,adaptive},0,limit,edges,copies)
          recount()
          result=adaptive.blocks-cuts.length-1
        } catch(e) {
          if(e.details?.code!=='unsupported_geometry'||e.details?.reason!=='subdivision budget') {
            console.error(detail,e.details)
            throw e
          }
          result=null
        }
        summary.probes++
        digest.update(JSON.stringify([axis,budget,limit,result]))
        if(!possible) {
          assert.equal(result,null,JSON.stringify(detail))
          summary.expectedRefusals++
        } else {
          summary.largestMinimum=Math.max(summary.largestMinimum,minimum)
          if(result===null) {
            summary.missedFeasible++
            if(samples.length<3) samples.push(detail)
          } else {
            assert(Number.isInteger(result)&&minimum<=result&&result<=budget,JSON.stringify({...detail,result}))
            if(result===minimum) summary.optimal++
            else {
              if(over.length<3) over.push({...detail,result})
              summary.extraCuts++
            }
          }
        }
      }
    }
  }
  if(!baseline&&summary.missedFeasible) console.error(summary,samples)
  assert.equal(summary.missedFeasible>0,baseline)
  return {summary,decisionDigest:digest.digest('hex'),missedExamples:samples,nonminimalExamples:over}
}

const js=await run('js'),ts=await run('ts')
assert.deepEqual(js,ts)
assert.deepEqual(before,inventory())
const report={schema:'kjdraw.slab-subsets.v2',baseline,node:process.version,sha256LF:before,js,ts,
  scope:['All candidate subsets for the listed rectilinear families, both axes and threshold neighbors.',
    'The current ledger includes rational events. Internal ledger calls with independently constructed true split lists. No whole graph or angular checks.',
    'An in-memory named export separately checks optimal planGaps routes and exact gap membership in the current build.',
    'An early heuristic success may use more than the minimum. A missed feasible case fails the current-build test.']}
writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(js.summary))
