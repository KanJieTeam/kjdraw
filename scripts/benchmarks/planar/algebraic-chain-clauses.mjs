// Node 24. node scripts/benchmarks/planar/algebraic-chain-clauses.mjs FRESH.json
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {circle,intersections,surd,point,lex,onCircle} from './algebraic-audit-geometry.mjs'
import {solveRanks,checkRanks} from './algebraic-rank-solver.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'

const R=2**28,H=1.3328245969406797e-78,Y=6.257685455511072e-37
const r=5334481812020185*2**-147,deg=4775676464344631*2**-141
function make(n,lowers,uppers,arm,mirror=1){
  const items=[]
  function add(kind,x,y,sign){
    const sy=sign*mirror
    const raw={center:[H*x,mirror*y,0],radius:R,startAngle:sy*r,endAngle:sy*r,endAngleDegrees:sy*deg,clockwise:sy<0}
    if(kind!=='short'){
      raw.endAngle=sy*Math.PI/2
      delete raw.endAngleDegrees
      if(kind==='fixed')raw.startAngle=0
    }
    items.push({kind,sy,raw})
  }
  for(let i=0;i<n;i++){
    add('short',2*i+1,-2*R*r,1)
    add('short',2*i,Y,-1)
  }
  for(const y of lowers)add('fixed',0,Y+y*1e-49,-1)
  for(const x of uppers)add('fixed',x,-2*R*r,1)
  if(arm!==null)add('arm',arm,-2*R*r,1)
  return items
}

// Independent Machin bounds on the two nontrivial phases.
const unit=1n<<320n
function atan(k){
  let sum=0n,error=1n
  for(let i=1n,p=k,s=1n;;i+=2n,p*=k*k,s=-s){
    const term=unit/(p*i)
    if(!term)return [sum-error,sum+error]
    sum+=s*term
    error++
  }
}
const a=atan(5n),b=atan(239n),pi=[16n*a[0]-4n*b[1],16n*a[1]-4n*b[0]]

function bound(n,d){
  // x < tan(x) < x+x³, 0 < x < 2^-95.
  assert.ok((n*pi[1]<<95n)<d*unit)
  return [[n*pi[0],d*unit],[n*pi[1]+(d<<35n),d*unit]]
}
const S=bound(5334481812020185n,BigInt(Math.PI*2**48)<<100n)
const E=bound(4775676464344631n,360n<<141n)
const D=1n<<96n,site=i=>[1n,66887831986320740963243483615n-i]
const less=([n,d],[m,e])=>n*e<m*d
const grid=x=>BigInt(x*2**400)
const radius=grid(R)
function local([p,q],sy){
  const [n,d]=sy>0?[p,q]:[q-p,q+p]
  let a=n,b=d
  while(b)[a,b]=[b,a%b]
  return [n/a,d/a]
}

// In either chart the true tips lie in one order-D Farey gap. An ordered
// pair to its left can shrink toward the true tips to (-1,0), a pair to
// the right to (1,2), and a straddling pair to (0,1). Each individual
// motion shrinks, preserving every fixed separating side or required
// contact. A lone arm needs only 0 or 1. This is specific to these arcs
// and this fixed-side certificate, not arbitrary continuous motions.
function window(sy){
  assert.ok(less(site(0n),S[0]) && less(S[1],E[0]) && less(E[1],site(1n)))
  const [p,q]=local(S[0],sy),cell=p*D/q
  for(const t of [...S,...E,site(-1n),site(0n),site(1n),site(2n)]){
    const [n,d]=local(t,sy)
    assert.equal(n*D/d,cell)
  }
  for(let i=-1n;i<2n;i++){
    const [n,d]=local(site(i),sy),[m,e]=local(site(i+1n),sy)
    assert.ok(d<=D && e<=D && d+e>D && m*d-n*e===BigInt(sy))
  }
  const a=local([cell,D],sy),b=local([cell+1n,D],sy)
  return sy>0?{sy,lo:a,hi:b}:{sy,lo:b,hi:a}
}
function inspect(item,p){
  const {sy,support:{cx,cy},start,end}=item
  const dx=p.x-cx*p.w,dy=p.y-cy*p.w
  if(surd(dx,p.u,p.r)<0 || sy*surd(dy,p.v,p.r)<0)return {out:true}
  const compare=([n,d])=>surd(n*(radius*p.w+dx)-BigInt(sy)*d*dy,n*p.u-BigInt(sy)*d*p.v,p.r)
  const sides=[]
  for(const [index,bracket] of [[start,S],[end,E]]){
    if(index===undefined)continue
    const actual=compare(bracket[0])
    assert.ok(actual && actual===compare(bracket[1]))
    sides.push({index,op:actual<0?'lt':'gt',compare})
  }
  const excluded=sides.find(u=>u.index===start ? u.op==='gt' : u.op==='lt')
  return {sides,excluded}
}

// windows and events use physical t=|dy|/(R+dx), increasing on every
// chain. For sy=-1 the bounded-denominator chart is (1-t)/(1+t).
// Event.compare([n,d]) is the sign of n/d minus the exact root parameter.
export function chainWindow(n,lowers,uppers,arm,mirror=1){
  const items=make(n,lowers,uppers,arm,mirror)
  const model={rows:[],chains:[],clauses:[]},windows=[],events=[],hits=[]
  for(const item of items){
    const {raw,kind,sy}=item
    item.support=circle(grid(raw.center[0]),grid(raw.center[1]),1n,radius*radius)
    if(kind==='fixed')continue
    item.start=model.rows.length
    windows.push(window(sy))
    if(kind==='short'){
      item.end=item.start+1
      windows.push(window(sy))
      model.chains.push([item.start,item.end])
      model.rows.push({lo:-1n,hi:2n},{lo:-1n,hi:2n})
    }else model.rows.push({lo:0n,hi:1n})
  }
  assert.equal(new Set(items.map(t=>t.support.key)).size,items.length)
  const holds=(e,t)=>e.compare(t)===(e.op==='lt'?-1:1)
  function literal(event){
    const {index}=event,{lo,hi}=model.rows[index]
    const op=event.op==='lt'?'le':'ge'
    let c=op==='le'?lo-1n:hi+1n
    for(let k=lo;k<=hi;k++)if(holds(event,site(k)) && (op==='le'||k<c))c=k
    for(let k=lo;k<=hi;k++)assert.equal(op==='le'?k<=c:k>=c,holds(event,site(k)))
    return [index,op,c]
  }
  for(const [i,item] of items.entries())for(let j=0;j<i;j++){
    for(const p of intersections(item.support,items[j].support)){
      const pair=[inspect(item,p),inspect(items[j],p)]
      if(pair.some(t=>t.out))continue
      const excludes=pair.map(t=>t.excluded).filter(Boolean)
      if(excludes.length)events.push(excludes)
      else{
        hits.push({i,j,p})
        for(const side of pair)for(const tip of side.sides)events.push([tip])
      }
    }
  }
  for(const [i,h] of hits.entries())for(let j=0;j<i;j++)assert.notEqual(lex(h.p,hits[j].p),0)
  model.clauses=events.map(clause=>clause.map(literal))
  function valid(positions){
    return model.chains.every(([a,b])=>less(positions[a],positions[b])) &&
      events.every(c=>c.some(e=>holds(e,positions[e.index])))
  }
  const result=solveRanks(model)
  assert.equal(checkRanks(model,result),true)
  if(result.ok)assert.ok(valid(result.ranks.map(site)))
  return {items,model,result,hits,valid,events,windows}
}

function ordered(items,mode){
  const result=items.map(({raw},i)=>{
    const flip=mode==='flipped'||mode==='shuffle'&&i%2===0
    if(!flip)return {raw,i,flip}
    const v={...raw,startAngle:raw.endAngle,endAngle:raw.startAngle,clockwise:!raw.clockwise}
    if('endAngleDegrees' in raw){
      v.startAngleDegrees=raw.endAngleDegrees
      delete v.endAngleDegrees
    }
    return {i,raw:v,flip}
  })
  if(mode==='shuffle'){
    let seed=137
    for(let i=result.length-1;i>0;i--){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const j=seed%(i+1)
      ;[result[i],result[j]]=[result[j],result[i]]
    }
  }else if(mode!=='forward')result.reverse()
  return result
}

function decode(problem,order,{network:g,audit},opts){
  const {items,hits,valid}=problem
  const input=order.map(t=>t.raw)
  assert.deepEqual(g.sources,input)
  assert.equal(auditNetwork(input,JSON.parse(JSON.stringify(g)),opts).uses,audit.uses)
  assert.equal(g.points.length,2*items.length+hits.length)
  assert.equal(g.edges.length,items.length+2*hits.length)
  const scale=BigInt(g.exponent+400)
  assert.ok(scale>=0n)
  const pts=g.points.map(p=>point(BigInt(p.x)<<scale,BigInt(p.y)<<scale,BigInt(p.w),
                                 BigInt(p.u)<<scale,BigInt(p.v)<<scale,BigInt(p.r)))
  const positions=[],edges=order.map(()=>[])
  for(const {from,to,uses} of g.edges){
    assert.equal(uses.length,1)
    const {source,reverse}=uses[0]
    edges[source].push(reverse?[to,from]:[from,to])
  }
  assert.equal(g.angleBounds.length,items.length)
  for(const [id,{i,flip}] of order.entries()){
    const {sy,support:circle,start,end}=items[i]
    const bound=g.angleBounds.find(b=>b.source===id)
    assert.equal(bound.bits,96)
    const path=[bound.start]
    for(const _ of edges[id]){
      const next=edges[id].filter(row=>row[0]===path.at(-1))
      assert.equal(next.length,1)
      path.push(next[0][1])
    }
    assert.equal(path.at(-1),bound.end)
    if(flip)path.reverse()
    for(const id of path)assert.ok(onCircle(circle,pts[id]))
    const interior=path.slice(1,-1)
    const expected=hits.filter(h=>h.i===i||h.j===i)
    assert.equal(interior.length,expected.length)
    for(const h of expected)assert.equal(interior.filter(j=>!lex(pts[j],h.p)).length,1)
    function tip(index,id,bracket){
      const p=pts[id],x=p.x-circle.cx*p.w,y=BigInt(sy)*(p.y-circle.cy*p.w)
      assert.ok(!p.u && !p.v)
      if(index===undefined){
        assert.equal(x,bracket===S?radius*p.w:0n)
        assert.equal(y,bracket===E?radius*p.w:0n)
        return
      }
      const t=[y,x+radius*p.w]
      const [n,d]=local(t,sy)
      assert.ok(n>0n && n<d && d<=D)
      for(const value of bracket){
        const [a,b]=local(value,sy)
        const diff=(n*b-a*d)*D
        assert.ok(diff<=4n*b*d && -diff<=4n*b*d)
      }
      positions[index]=t
    }
    tip(start,path[0],S)
    tip(end,path.at(-1),E)
  }
  assert.ok(valid(positions))
  // Classify each returned rational relative to the empty Farey gap.
  const ranks=positions.map(t=>{
    if(!less(site(0n),t))return 0n
    assert.ok(!less(t,site(1n)))
    return 1n
  })
  for(const [i,j] of problem.model.chains){
    if(ranks[i]===ranks[j]){
      if(ranks[i]===0n)ranks[i]=-1n
      else ranks[j]=2n
    }
  }
  assert.ok(valid(ranks.map(site)))
  assert.equal(checkRanks(problem.model,{ok:true,ranks}),true)
  return ranks
}
function brute(problem){
  // Enumerate only the three contracted placements per pair, independently
  // checking each root in physical coordinates instead of integer clauses.
  const positions=[]
  function visit(i){
    if(i===problem.items.length)return problem.valid(positions)
    const {kind,start,end}=problem.items[i]
    if(kind==='fixed')return visit(i+1)
    for(let k=kind==='arm'?0n:-1n;k<=1n;k++){
      positions[start]=site(k)
      if(kind==='short')positions[end]=site(k+1n)
      if(visit(i+1))return true
    }
    return false
  }
  return visit(0)
}

const sdk=new URL('../../../packages/kjdraw-sdk/src/',import.meta.url)
const hash=s=>createHash('sha256').update(s).digest('hex')
const json=x=>JSON.stringify(x,(_,v)=>typeof v==='bigint'?String(v):v)
const files=['./algebraic-chain-clauses.mjs','./algebraic-rank-solver.mjs','./algebraic-audit-geometry.mjs',
  './algebraic-network-audit.mjs','index.js','planar-contours.js','geometry/angular-cuts.js',
  'geometry/algebraic-boundary.js','geometry/angular-interval.js','geometry/network-motion.js']
const inventory=()=>Object.fromEntries(files.map(f=>[f,hash(readFileSync(
  new URL(f,f.startsWith('./')?import.meta.url:sdk),'utf8').replaceAll('\r\n','\n'))]))

async function main(output){
  const sha256LF=inventory()
  const {computeAuditedAlgebraicNetwork:run}=await import(new URL('index.js',sdk))
  const opts={angularContacts:'occupied',angularWitness:'compact',maxAngularBits:96}
  const cases=[],summary={models:0,feasible:0,infeasible:0,inputs:0,recovered:0,truncatedThenRefused:0}
  const budgets={},failures=[]
  const fixtures=[[[1.4],[],null],[[1.4],[],-2.5],[[1.4,-.5],[],null],[[-.5],[-1],null],
    [[.3],[.5],-2.5],[[.1],[4],null],[[1.6],[-1.5],-2.5],[[],[],null]]
  for(const n of [1,2,3])for(const [lower,upper,arm] of fixtures)for(const mirror of [1,-1]){
    const args=[n,lower,upper,arm,mirror]
    const problem=chainWindow(...args)
    const {model,result,hits,items}=problem
    assert.equal(brute(problem),result.ok)
    summary.models++
    summary[result.ok?'feasible':'infeasible']++
    const profiles=[]
    cases.push({args,model,result,hits:hits.length,profiles})
    for(const mode of ['forward','reverse','flipped','shuffle']){
      const order=ordered(items,mode),input=order.map(t=>t.raw)
      const trials=[]
      profiles.push({mode,inputSha256:hash(json(input)),trials})
      summary.inputs++
      let known
      for(const budget of [1,4,'all']){
        const bucket=budgets[budget]??={success:0,truncated:0,refused:0}
        const options={...opts,maxContactBranches:budget}
        let ret
        try{ret=await run(input,options)}
        catch(error){
          const details=error.details
          if(details?.status!=='refused'||details.code!=='precision_exhausted')throw error
          const status=details.contactSearch==='truncated'?'truncated':'refused'
          if(status==='truncated')assert.ok(budget!=='all' && details.branchesTried===budget && details.pendingDepth>0)
          else if(result.ok)failures.push({args,mode,budget,input,details})
          assert.equal(known,undefined)
          bucket[status]++
          trials.push({budget,status,details})
          continue
        }
        const contracted=decode(problem,order,ret,options)
        assert.ok(result.ok)
        const sha=hash(json(ret))
        known??=sha
        assert.equal(known,sha)
        bucket.success++
        trials.push({budget,status:'success',sha,contracted})
      }
      if(trials[0].status==='truncated')summary[known?'recovered':'truncatedThenRefused']++
    }
  }
  assert.deepEqual(inventory(),sha256LF)
  const report={schema:'kjdraw.chain-clauses.v1',node:process.version,sha256LF,opts,summary,budgets,failures,
    scope:'Only these 96-bit fixtures and fixed-side contact certificates. The four sites are complete here by Farey contraction. No claim for arbitrary inputs or unrestricted motions.',
    casesSha256:hash(json(cases)),cases}
  writeFileSync(output,json(report)+'\n',{flag:'wx'})
  console.log({summary,budgets,failures:failures.length,casesSha256:report.casesSha256})
  if(failures.length)process.exitCode=1
}
if(import.meta.main){
  assert.equal(process.argv.length,3)
  await main(process.argv[2])
}
