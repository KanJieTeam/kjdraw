// Observe networkFaces without modifying any comparison, event or budget.
// Node 24. Run with a fresh JSON report path.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import {createHash} from 'node:crypto'
import {point,axis,binary,circle,chord,intersections} from './algebraic-audit-geometry.mjs'

assert.equal(process.argv.length,3)
const hash=x=>createHash('sha256').update(x).digest('hex')
const sdk='../../../packages/kjdraw-sdk/src/geometry/'
const file=new URL(sdk+'algebraic-boundary.js',import.meta.url)
const files=['./algebraic-slab-oracle.mjs','./algebraic-audit-geometry.mjs',
  ...['algebraic-boundary','network-order','arc-certificate','network-embedding','network-contact','network-sweep']
    .map(f=>sdk+f+'.js')]
const versions=()=>Object.fromEntries(files.map(f=>[f.split('/').at(-1),
  hash(readFileSync(new URL(f,import.meta.url),'utf8').replaceAll('\r\n','\n'))]))
const initial=versions()
let body=readFileSync(file,'utf8')
function hook(re,post) {
  assert.equal([...body.matchAll(re)].length,1,'ambiguous trace site '+re)
  body=body.replace(re,'$&\n'+post)
}
hook(/q = auditBetween\(left, xs\[lo\]\);/g,'globalThis.__slab.bounds(turn,q,left,xs[lo],xs);')
hook(/const q = auditBetween\(x, right\);/g,'globalThis.__slab.bounds(turn,q,x,right,xs);')
hook(/crossings.sort\(\(a, b\)=>compare\(a.hit, b.hit\)\);/g,
  'globalThis.__slab.direct(q,crossings);')
hook(/search\(0, queries.length, ranges\);/g,'globalThis.__slab.indexed(queries);')
const observer=registerHooks({load(u,c,next){
  return u===file.href?{format:'module',shortCircuit:true,source:body}:next(u,c)
}})
const {computeAuditedAlgebraicNetwork}=await import('../../../packages/kjdraw-sdk/src/index.js')
observer.deregister()

const value=({a,b,r,w})=>point(a,0n,w,b,0n,r)
const cmp=(a,b)=>axis(a,b)
function trace() {
  const slots=new Map(),events=new Map(),samples=[]
  globalThis.__slab={
    bounds(turn,q,left,right,xs){
      assert.ok(q&&q.d>0n&&!slots.has(q))
      if(!events.has(turn))events.set(turn,xs.map(value))
      slots.set(q,{turn,q,left:value(left),right:value(right)})
    },
    direct(q,rows){
      samples.push({...slots.get(q),method:'direct',hits:rows.map(r=>value(r.hit))})
    },
    indexed(queries){
      for(const {q,bottom,below} of queries)samples.push({...slots.get(q),method:'indexed',
        bottom:value(bottom.hit),below:below&&value(below.hit)})
    }
  }
  return {events,samples,slots}
}

function fixture({layers,pins,j}) {
  const input=[],supports=new Map(),vertices=[]
  const h=2**-j
  const lift=x=>{
    const [m,e]=binary(x)
    assert.ok(e>=-j)
    return m<<BigInt(e+j)
  }
  function vertex(x,y) {
    const p=point(lift(x),lift(y))
    vertices.push(p)
    return p
  }
  function disk(x,y,r) {
    const s=circle(lift(x),lift(y),1n,lift(r)**2n)
    supports.set(s.key,s)
    vertex(x-r,y)
    vertex(x+r,y)
    const shape={center:[x,y,0],radius:r,clockwise:false}
    input.push(shape)
    return shape
  }
  function line(x,y,u,v,copy=false) {
    assert.ok((x===u)!==(y===v))
    const a=vertex(x,y),b=vertex(u,v)
    const s=chord(a,b,0)
    if(!supports.has(s.key))supports.set(s.key,{...s,ranges:[]})
    const list=supports.get(s.key)
    list.ranges.push({a,b})
    input.push({start:[x,y,0],end:[u,v,0],bulge:0})
    if(copy)input.push({start:[u,v,0],end:[x,y,0],bulge:0})
  }
  // The two positive intersections are closer to x=1 or y=1 than
  // h², even when h² is far below the least positive binary64 number.
  const ring=disk(0,0,1)
  input.push({...ring,startAngle:0,endAngle:Math.PI/2})
  vertex(0,1)
  line(-1,h,1,h,true)
  line(h,-1,h,1)
  line(2,-1,2,1,true)
  // A separate vertical component needs a rotated scan. Keep
  // multiple coincident x projections and exact tangencies.
  disk(8,0,2)
  disk(12,0,2)
  line(6,2,14,2,true)
  line(7,2,11,2)
  line(8,-3,8,-2)
  line(8,-8,8,-6)
  // Complementary arcs with bulges 1/2 and -2 form a complete circle.
  // Its projection extrema include points not present as vertices.
  const a=vertex(27,-4),b=vertex(27,4)
  const support=chord(a,b,0.5)
  supports.set(support.key,support)
  for(const bulge of [0.5,-2])input.push({start:[27,-4,0],end:[27,4,0],bulge})
  // A deep stack exhausts the direct scan naturally. Repeated starts
  // exercise indexed probe reuse. The two pin bands are disjoint.
  for(let i=0;i<layers;i++)disk(0,0,20000+i)
  for(let i=0;i<pins;i++) {
    const z=80+4*i
    line(z,9000,z+1,9000,i%13===0)
    if(i%3===0)line(z,9002,z+1,9002)
    line(9000,z,9000,z+1,i%11===0)
    if(i%5===0)line(9002,z,9002,z+1)
  }
  return {input,vertices,list:[...supports.values()],j}
}

// Independent complete event set: all raw endpoints, all support
// extrema and every root covered by both inputs. Duplicates matter
// to the binary search, but each distinct abscissa delimits one slab.
function covers(s,p) {
  return !!s.d||s.ranges.some(({a,b})=>{
    const y=!!s.A
    return axis(a,p,y)*axis(b,p,y)<=0
  })
}
function events({vertices,list}) {
  const all=vertices.slice()
  for(let i=0;i<list.length;i++) {
    const a=list[i]
    for(let j=0;j<i;j++) {
      const b=list[j]
      if(a.d&&b.d&&a.cx*b.d===b.cx*a.d&&a.cy*b.d===b.cy*a.d)continue
      if(!a.d&&!b.d&&a.A===b.A&&a.B===b.B)continue
      for(const p of intersections(a,b))if(covers(a,p)&&covers(b,p))all.push(p)
    }
  }
  return [false,true].map(turn=>{
    const values=all.map(p=>turn?point(p.y,0n,p.w,p.v,0n,p.r):p)
    for(const s of list)if(s.d)for(const u of [-1n,1n])
      values.push(point(turn?s.cy:s.cx,0n,s.d,u,0n,s.rr))
    return distinct(values.sort(cmp))
  })
}
function distinct(xs) {
  const unique=[]
  for(const p of xs) {
    const d=unique.length?cmp(unique.at(-1),p):-1
    assert.ok(d<=0)
    if(d<0)unique.push(p)
  }
  return unique
}

// Independently evaluate all roots on the observed rational column,
// using the horizontal projection -x after turning the axes.
function cross(list,{turn,q}) {
  const sec={A:turn?0n:q.d,B:turn?q.d:0n,C:q.x}
  const hits=[]
  for(const s of list)for(const p of intersections(s,sec)) {
    if(covers(s,p))hits.push(turn?point(-p.x,0n,p.w,-p.u,0n,p.r):point(p.y,0n,p.w,p.v,0n,p.r))
  }
  hits.sort(cmp)
  for(let i=1;i<hits.length;i++)assert.ok(cmp(hits[i-1],hits[i])<0)
  return hits
}

function rank(xs,p) {
  let l=0,r=xs.length
  while(l<r) {
    const m=(l+r)>>1
    if(cmp(xs[m],p)<0)l=m+1
    else r=m
  }
  return l
}

function verify(data,captured) {
  const columns=events(data)
  const stats={events:columns.map(a=>a.length),duplicates:[0,0],direct:[0,0],indexed:[0,0],
    crossings:0,maxDenominatorBits:0,reused:0,discarded:0}
  const byProbe=new Map(),records=[],narrow=[]
  const one=1n<<BigInt(data.j),square=one*one-1n
  for(const [turn,xs] of captured.events) {
    const t=+turn,actual=distinct(xs)
    stats.duplicates[t]=xs.length-actual.length
    assert.equal(actual.length,columns[t].length,'event count '+t)
    for(const [j,v] of actual.entries())assert.ok(cmp(v,columns[t][j])===0,'event '+t+'/'+j)
  }
  for(const {turn,q,left,right} of captured.slots.values()) {
    const xs=columns[+turn],p=point(q.x,0n,q.d),i=rank(xs,p)
    assert.ok(i>0&&i<xs.length)
    assert.ok(cmp(xs[i-1],left)===0&&cmp(xs[i],right)===0,'not adjacent')
    assert.ok(cmp(left,p)<0&&cmp(p,right)<0,'outside open interval')
    stats.maxDenominatorBits=Math.max(stats.maxDenominatorBits,q.d.toString(2).length)
    const encode=v=>[v.x,v.u,v.r,v.w].map(String)
    const entry={axis:turn?'y':'x',left:encode(left),right:encode(right),x:String(q.x),d:String(q.d)}
    records.push(entry)
    // In world units 1-sqrt(1-h²)=h²/(1+sqrt(1-h²))<h².
    if(cmp(left,point(0n,0n,1n,1n,0n,square))===0&&cmp(right,point(one,0n))===0||
       cmp(left,point(-one,0n))===0&&cmp(right,point(0n,0n,1n,-1n,0n,square))===0)
      narrow.push({entry,q})
  }
  for(const sample of captured.samples) {
    const {method,q,turn}=sample
    stats[method][+turn]++
    if(!byProbe.has(q)) {
      const hits=cross(data.list,sample)
      stats.crossings+=hits.length
      byProbe.set(q,hits)
    }else stats.reused++
    const hits=byProbe.get(q)
    if(method==='direct') {
      assert.equal(sample.hits.length,hits.length)
      for(const [i,p] of hits.entries())assert.ok(cmp(p,sample.hits[i])===0,'direct crossing')
    }else {
      const i=rank(hits,sample.bottom)
      assert.ok(i<hits.length&&cmp(hits[i],sample.bottom)===0,'bottom crossing')
      if(i)assert.ok(sample.below&&cmp(hits[i-1],sample.below)===0,'lower neighbor')
      else assert.equal(sample.below,undefined)
    }
  }
  stats.discarded=captured.slots.size-byProbe.size
  stats.boundsHash=hash(JSON.stringify(records))
  stats.narrow=narrow.filter(({q})=>byProbe.has(q)).map(({entry,q})=>({
    ...entry,method:captured.samples.find(s=>s.q===q).method,
    unitsExponent:-data.j,gapLessThanPowerOfTwo:-2*data.j
  }))
  assert.ok(stats.narrow.length>0)
  return stats
}

const rows=[]
for(const config of [{layers:0,pins:0,j:1074},{layers:72,pins:160,j:127},{layers:384,pins:600,j:17}]) {
  const data=fixture(config),capture=trace()
  const row={config,curves:data.input.length,input:hash(JSON.stringify(data.input))}
  const start=performance.now()
  try {
    const {network:g,audit}=await computeAuditedAlgebraicNetwork(data.input)
    row.sdkMs=Math.round(performance.now()-start)
    assert.equal(g.exponent,-config.j)
    row.stats=verify(data,capture)
    if(!config.layers)assert.ok(row.stats.direct.every(Boolean))
    else assert.ok(row.stats.indexed.every(Boolean)&&row.stats.reused>0)
    Object.assign(row,{status:'checked',audit,graph:hash(JSON.stringify(g))})
  }catch(e) {
    row.status='failed'
    row.error=e.stack?.slice(0,720)
    process.exitCode=1
  }
  row.totalMs=Math.round(performance.now()-start)
  console.log(config,row.status,row.error??row.stats.narrow.map(v=>v.method+'-'+v.axis))
  rows.push(row)
  global.gc?.()
}
assert.deepEqual(versions(),initial)
writeFileSync(process.argv[2],JSON.stringify({schema:'kjdraw.slab-oracle.v1',node:process.version,
  encoding:'Each boundary [a,b,r,w] denotes (a+b*sqrt(r))/w. Probe x/d. Both in units of 2^unitsExponent.',
  sha256LF:initial,rows})+'\n',{flag:'wx'})
