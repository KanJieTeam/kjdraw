// Node 24, built checkout. Occupied-contact chain with shared endpoint variables.
import {point,onCircle,surd} from './algebraic-audit-geometry.mjs'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {computeAuditedAlgebraicNetwork as solve} from '../../../packages/kjdraw-sdk/src/index.js'
assert.equal(process.argv.length,3)
const sdk=new URL('../../../packages/kjdraw-sdk/src/',import.meta.url)
const files=['./algebraic-coupled-chain.mjs','./algebraic-audit-geometry.mjs','index.js','planar-contours.js',
  ...['algebraic-boundary','network-contact','network-directed','network-sweep','network-order',
    'network-embedding','network-motion','network-source','network-atoms','arc-certificate','angular-cuts'].flatMap(f=>['geometry/'+f+'.js','geometry/'+f+'.ts'])]
const hash=s=>createHash('sha256').update(s).digest('hex')
const read=f=>readFileSync(new URL(f,f.startsWith('./')?import.meta.url:sdk),'utf8').replaceAll('\r\n','\n')
const inventory=()=>Object.fromEntries(files.map(f=>[f,hash(read(f))]))
const sha256LF=inventory()

const R=2**28,r=5334481812020185*2**-147,deg=4775676464344631*2**-141
const q=66887831986320740963243483615n,D=1n<<96n,Y=6.257685455511072e-37,H=1.3328245969406797e-78
const opts={maxAngularBits:96,angularWitness:'compact',angularContacts:'occupied'}
const A=x=>({center:[x*H,-2*R*r,0],radius:R,startAngle:r,endAngle:r,endAngleDegrees:deg,clockwise:false})
const B=y=>({center:[0,Y+y*1e-49,0],radius:R,startAngle:-r,endAngle:-r,endAngleDegrees:-deg,clockwise:true})
const C=y=>({...B(y),startAngle:-Math.PI/2,endAngle:0,clockwise:false,endAngleDegrees:undefined})
const L=x=>({...A(x),endAngle:Math.PI/2,endAngleDegrees:undefined})
const F=x=>BigInt(x*2**400)
const site=i=>[1n,q-BigInt(i)]

const mid=1n<<300n
function atan(d) {
  let lo=0n,hi=0n
  for(let power=d,k=1n,sign=1n;;power*=d*d,k+=2n,sign=-sign) {
    const t=mid/(k*power)
    if(!t)return [lo-1n,hi+1n]
    lo+=sign>0n?t:-t-1n
    hi+=sign>0n?t+1n:-t
  }
}
const a=atan(5n),b=atan(239n),pi=[16n*a[0]-4n*b[1],16n*a[1]-4n*b[0]]
function interval(n,d){
  assert.ok((n*pi[1]<<95n)<d*mid)
  return [[n*pi[0],d*mid],[n*pi[1]+(d<<15n),d*mid]]
}
const s=interval(5334481812020185n,BigInt(Math.PI*2**48)<<100n)
const e=interval(4775676464344631n,360n<<141n)
function power(A,B,side,[n,d]){
  const x=(F(A.center[0])-F(B.center[0]))*side,y=F(A.center[1])-F(B.center[1])
  const z=(x*x+y*y)*(d*d+n*n)+2n*F(R)*(x*(d*d-n*n)+y*2n*d*n)
  return Number(z>0n)-Number(z<0n)
}

const less=([a,b],[c,d])=>a*d<b*c
const zero=[0n,1n],one=[1n,1n]
const band=[site(-1),site(0),...s,...e,site(1),site(2)]
for(let i=1;i<band.length;i++)assert.ok(less(band[i-1],band[i]))
assert.ok(less(band.at(-1),[1n,8n]))
assert.equal(deg*Math.PI/180,r)
function gcd(a,b){while(b)[a,b]=[b,a%b];return a}
function checkTip(t,trueInterval,negative){
  const local=([n,d])=>negative?[d-n,d+n]:[n,d]
  const [n,d]=local(t)
  assert.ok(n>0n&&n<d&&d/gcd(n,d)<=D)
  for(const v of trueInterval){
    const [a,b]=local(v)
    assert.ok((n*b-a*d)*D<=4n*b*d&&(a*d-n*b)*D<=4n*b*d)
  }
}
function problem(n){
  const rows=[]
  function add(key,raw,start,end){
    if(raw.endAngleDegrees===undefined)delete raw.endAngleDegrees
    rows.push({key,raw,start,end})
  }
  for(let i=0;i<n;i++){
    add('A',A(2*i+1),site(i?-1:0),site(i?0:1))
    const lower=B(0)
    lower.center[0]=2*i*H
    add('B',lower,site(i?-1:1),site(i?0:2))
  }
  const c=C(1.4)
  add('C',c,zero,one)
  add('L',L(-2.5),site(0),one)
  for(const h of [-4,0,4])rows.push({key:'T',raw:{start:[R,c.center[1],0],end:[R+8,h,0],bulge:0}})
  return rows
}
// Verify a concrete simultaneous motion. Each crossing is either
// occupied by both throughout, or excluded throughout by at least one.
function witness(rows,n,chain=false){
  for(const t of rows){
    if(t.key==='C'||t.key==='T')continue
    checkTip(t.start,s,t.key==='B')
    if(t.key!=='L')checkTip(t.end,e,t.key==='B')
    assert.ok(less(t.start,t.end))
    // All moving right tips stay strictly to the left of the hub.
    for(const [a,b] of [t.start,s[0]])
      assert.ok(F(t.raw.center[0])*(a*a+b*b)<2n*F(R)*a*a)
  }
  const top=rows.filter(t=>t.key==='A'||t.key==='L')
  const bottom=rows.filter(t=>t.key==='B'||t.key==='C')
  assert.equal(new Set(top.map(t=>t.raw.center[0])).size,n+1)
  assert.equal(new Set(bottom.slice(0,n).map(t=>t.raw.center[0])).size,n)
  const conflicts=[]
  for(const [i,a] of top.entries())for(const [j,b] of bottom.entries()){
    const rel=(side,t)=>power(a.raw,b.raw,side,t)
    for(const side of [1n,-1n]){
      assert.equal(rel(side,zero),1)
      assert.equal(rel(side,one),-1)
    }
    function status(row,side,mock=false){
      if(row.key==='C')return 1
      const start=[...s,mock?site(0):row.start].map(t=>rel(side,t))
      const end=row.key==='L'?[-1]:[...e,mock?site(1):row.end].map(t=>rel(side,t))
      if(Math.max(...start)<0||Math.min(...end)>0)return 0
      if(Math.min(...start)>0&&Math.max(...end)<0)return 1
      return -1
    }
    const l=status(a,1n),h=status(b,-1n)
    if(i===n&&j===n)assert.ok(l===1&&h===1)
    else assert.ok(!l||!h,'no fixed separating side')
    if(i<n&&j<n&&status(a,1n,true)===-1&&status(b,-1n,true)===-1)conflicts.push(i+':'+j)
  }
  // Adjacent pairs all forbid the *same* candidate on both arcs.
  if(chain)for(let i=0;i<n;i++){
    assert.ok(conflicts.includes(i+':'+i))
    if(i+1<n)assert.ok(conflicts.includes(i+':'+(i+1)))
  }
  return conflicts.length
}
function ordered(base,profile){
  const rows=base.slice()
  if(profile==='reverse')rows.reverse()
  if(profile==='swap')for(let i=0;i<rows.length-5;i+=2)
    [rows[i],rows[i+1]]=[rows[i+1],rows[i]]
  if(profile==='flipped')return rows.map(t=>{
    const {raw:r}=t
    if(t.key==='T')return {...t,flipped:true,raw:{start:r.end,end:r.start,bulge:0}}
    const raw={...r,startAngle:r.endAngle,endAngle:r.startAngle,clockwise:!r.clockwise}
    if('endAngleDegrees' in raw){raw.startAngleDegrees=r.endAngleDegrees;delete raw.endAngleDegrees}
    return {...t,flipped:true,raw}
  }).reverse()
  return rows
}
function validate(g,rows,n){
  assert.equal(g.angularContacts,'occupied')
  assert.deepEqual(g.sources,rows.map(t=>t.raw))
  assert.deepEqual([g.points.length,g.edges.length,g.faces.length],[4*n+8,2*n+7,1])
  const v=g.points.map(t=>point(...['x','y','w','u','v','r'].map(k=>BigInt(t[k]))))
  const z=x=>BigInt(x*2**-g.exponent)
  const edges=rows.map(()=>[])
  for(const edge of g.edges){
    assert.equal(edge.uses.length,1)
    const u=edge.uses[0]
    edges[u.source].push(u.reverse?[edge.to,edge.from]:[edge.from,edge.to])
  }
  const bounds=new Map(g.angleBounds.map(t=>[t.source,t]))
  assert.equal(bounds.size,2*n+2)
  function exact(id,x,y){
    const p=v[id]
    assert.ok(!surd(p.x-z(x)*p.w,p.u,p.r)&&!surd(p.y-z(y)*p.w,p.v,p.r))
  }
  const proxies=[]
  let crossing,hub
  for(const [i,t] of rows.entries()){
    if(t.key==='T')continue
    const b=bounds.get(i),[x,y]=t.raw.center
    assert.equal(b.bits,96)
    const long=t.key==='C'||t.key==='L'
    assert.equal(edges[i].length,long?2:1)
    const nodes=[b.start]
    for(let j=0;j<edges[i].length;j++){
      const choices=edges[i].filter(([a])=>a===nodes.at(-1))
      assert.equal(choices.length,1)
      const p=v[choices[0][1]]
      assert.ok(onCircle({cx:z(x),cy:z(y),d:1n,rr:z(R)**2n},p))
      nodes.push(choices[0][1])
    }
    assert.equal(nodes.at(-1),b.end)
    if(t.flipped)nodes.reverse()
    if(long){
      crossing??=nodes[1]
      assert.equal(crossing,nodes[1])
      const p=v[crossing]
      assert.ok(surd(p.x-z(x)*p.w,p.u,p.r)>0)
      assert.equal(surd(p.y-z(y)*p.w,p.v,p.r),t.key==='L'?1:-1)
    }
    if(t.key==='C'){
      hub=nodes.at(-1)
      exact(hub,R,y)
      const p=v[nodes[0]]
      assert.ok(!surd(p.x-z(x)*p.w,p.u,p.r)&&!surd(p.y+(z(R)-z(y))*p.w,p.v,p.r))
      proxies.push(t)
      continue
    }
    if(t.key==='L'){
      const p=v[nodes.at(-1)]
      assert.ok(!surd(p.x-z(x)*p.w,p.u,p.r)&&!surd(p.y-(z(R)+z(y))*p.w,p.v,p.r))
    }
    function recover(id){
      const p=v[id]
      assert.ok(!p.u&&!p.v&&onCircle({cx:z(x),cy:z(y),d:1n,rr:z(R)**2n},p))
      return [(p.y-z(y)*p.w)*(t.key==='B'?-1n:1n),p.x+(z(R)-z(x))*p.w]
    }
    proxies.push({...t,start:recover(nodes[0]),end:long?one:recover(nodes[1])})
  }
  for(const [i,t] of rows.entries())if(t.key==='T'){
    assert.equal(edges[i].length,1)
    assert.equal(edges[i][0][t.flipped?1:0],hub)
    exact(edges[i][0][t.flipped?0:1],...(t.flipped?t.raw.start:t.raw.end))
  }
  const sorted=proxies.sort((a,b)=>Number(a.key==='C'||a.key==='L')-Number(b.key==='C'||b.key==='L'))
  witness(sorted,n)
}
const cases=[]
for(const n of [3,6])for(const profile of ['forward','reverse','swap','flipped']){
  const base=problem(n),conflicts=witness(base,n,true)
  assert.equal(conflicts,2*n-1)
  const rows=ordered(base,profile),input=rows.map(t=>t.raw)
  const trials=[]
  let success
  for(const budget of [1,4,64,'all']){
    const start=performance.now()
    try{
      const {network:g}=await solve(input,{...opts,maxContactBranches:budget})
      validate(g,rows,n)
      const sha=hash(JSON.stringify(g))
      success??=sha
      assert.equal(sha,success)
      trials.push({budget,status:'success',sha})
    }catch(err){
      const info=err.details
      if(!info||info.code!=='precision_exhausted'||info.contactSearch!=='truncated'||budget==='all')throw err
      assert.equal(info.branchesTried,budget)
      assert.ok(!success&&info.pendingDepth>0)
      trials.push({budget,status:'truncated',depth:info.pendingDepth})
    }
    trials.at(-1).ms=Math.round(performance.now()-start)
  }
  cases.push({n,profile,conflicts,inputSha256:hash(JSON.stringify(input)),trials})
}
const trials=cases.flatMap(c=>c.trials)
const totals={cases:cases.length,attempts:trials.length,success:trials.filter(t=>t.status==='success').length,
  truncated:trials.filter(t=>t.status==='truncated').length,all:cases.filter(c=>c.trials.at(-1).status==='success').length}
assert.deepEqual(inventory(),sha256LF)
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.coupled-chain.v1',node:process.version,
  sha256LF,opts,totals,cases},null,2)+'\n',{flag:'wx'})
console.log(totals)
