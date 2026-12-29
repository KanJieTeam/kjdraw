// Internal rational separator and slab replay checks for Node 24.
import {stripTypeScriptTypes} from 'node:module'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,basename} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
const root=resolve('packages/kjdraw-sdk/src/geometry')
const files=[fileURLToPath(import.meta.url)]
for(const f of ['network-slab-budget','network-order','arc-certificate','algebraic-boundary'])
  for(const e of ['ts','js']) files.push(resolve(root,f+'.'+e))
const digest=b=>createHash('sha256').update(b).digest('hex')
const inventory=()=>Object.fromEntries(files.map(f=>[basename(f),digest(readFileSync(f,'utf8').replaceAll('\r\n','\n'))]))
const initial=inventory()
const val=(a,b=0,r=0,w=1)=>({a:BigInt(a),b:BigInt(b),r:BigInt(r),w:BigInt(w)})
const sig=x=>x<0n?-1:x>0n?1:0
// Compare a+b sqrt(r) with zero by squaring only nonnegative magnitudes.
function sign(a,b,r) {
  if (!b || !r) return sig(a)
  if (a===0n || sig(a)===sig(b)) return sig(b)
  return sig(a)*sig(a*a-b*b*r)
}
function cmpRat(v,x,d) {
  assert(d>0n)
  return sign(v.a*d-v.w*x,v.b*d,v.r)
}
// This only needs to decide equality. A valid returned fraction then
// independently certifies the strict order in one direction.
function equal(x,y) {
  const a=x.a*y.w-y.a*x.w,b=x.b*y.w,c=y.b*x.w
  return sign(a,b,x.r)===(y.r?sig(c):0) &&
    sign(a*a+b*b*x.r-c*c*y.r,2n*a*b,x.r)===0
}
function strict(q,x,y) {
  return q && q.d>0n && cmpRat(x,q.x,q.d)<0 && cmpRat(y,q.x,q.d)>0
}
// Sign of 4 q minus a linear combination of two quadratic values.
// Isolate one radical and square only for opposite signs.
function residual(q,x,y,leftWeight) {
  const L=BigInt(leftWeight),R=4n-L
  const A=4n*q.n*x.w*y.w-q.d*(L*x.a*y.w+R*y.a*x.w)
  const B=-L*x.b*q.d*y.w,C=-R*y.b*q.d*x.w
  const s=sign(A,B,x.r),t=y.r?sig(C):0
  if(!s || !t || s===t) return s||t
  return s*sign(A*A+B*B*x.r-C*C*y.r,2n*A*B,x.r)
}
function central(q,x,y) {
  assert(q.d>0n)
  assert(strict({x:q.n,d:q.d},x,y))
  assert(residual(q,x,y,3)>=0)
  assert(residual(q,x,y,1)<=0)
}
function separators(between,selector) {
  let pairs=0,equalities=0,strictPairs=0,maxDenominatorBits=0,controls=0
  function check(x,y) {
    pairs++
    const q=between(x,y),other=between(y,x)
    if(equal(x,y)) {
      assert.equal(q,undefined)
      assert.equal(other,undefined)
      equalities++
    } else {
      assert.equal(Number(Boolean(q))+Number(Boolean(other)),1)
      assert(q?strict(q,x,y):strict(other,y,x))
      const d=(q??other).d
      maxDenominatorBits=Math.max(maxDenominatorBits,d.toString(2).length)
      const [lo,hi]=q?[x,y]:[y,x]
      const p=selector([asPoint(hi,false),asPoint(lo,false)],false,0,0)
      central(p,lo,hi)
      strictPairs++
    }
  }
  const pool=[]
  for(const a of [-3,0,5])for(const b of [-2,-1,0,1,2])for(const r of [0,1,2,3,4,8])for(const w of [1,3])
    pool.push(val(a,b,r,w))
  for(const [i,x] of pool.entries()) for(let j=0;j<=i;j++) check(x,pool[j])
  for(const p of [10,53,1074,2048,4096]) {
    const m=1n<<BigInt(p),square=m*m
    check(val(1),val(m+1n,0,0,m))
    check(val(-m-1n,0,0,m),val(-1))
    check(val(0),val(1,0,0,m))
    check(val(-m,1,square+1n),val(0))
    check(val(m,-1,square+1n),val(0))
    check(val(0,1,square-1n),val(0,1,square+1n))
    check(val(0,-1,square-1n),val(0,-1,square+1n))
    check(val(-m,1,square+1n),val(m,-1,square-1n))
    check(val(3,2,2,m),val(3,1,8,m))
  }
  for(const x of [-5n,0n,7n]) for(const candidate of [x,x+1n]) {
    assert(!strict({x:candidate,d:1n},val(x),val(x+1n)))
    controls++
  }
  for(const k of [1n,7n]) {
    const probe={n:k,d:8n}
    assert(strict({x:k,d:8n},val(0),val(1)))
    assert(k===1n?residual(probe,val(0),val(1),3)<0:residual(probe,val(0),val(1),1)>0)
    controls++
  }
  for(const k of [1n,3n]) central({n:k,d:4n},val(0),val(1))
  return {pairs,equalities,strictPairs,maxDenominatorBits,controls}
}

function asPoint(v,y) {
  return {x:y?0n:v.a,y:y?v.a:0n,u:y?0n:v.b,v:y?v.b:0n,w:v.w,r:v.r}
}
function decision(fn) {
  try {return fn()} catch(e) {
    assert.equal(e.details?.status,'refused')
    assert.equal(e.details?.code,'unsupported_geometry')
    assert.equal(e.details?.reason,'subdivision budget')
    return null
  }
}
// Enumerate all tie patterns. Compare with an exhaustive scan of the
// distinct gaps rather than the two neighbors of the middle run.
function gaps(separator) {
  const vals=[val(-3),val(0,-1,5),val(-2),val(0,-1,2),val(-1),val(0),val(1),val(0,1,2),val(2),val(0,1,5)]
  let accepted=0,refused=0,ties=0
  for(const [left,right,weighted] of [[0,0,false],[1,0,true],[0,1,true],[3,5,true],[5,3,true]])
  for(const y of [false,true]) for(let n=1;n<=vals.length;n++) for(let mask=0;mask<2**(n-1);mask++) {
    const seams=[],points=[]
    let rank=0
    for(let i=0;i<n;i++) {
      if(i && (mask&(1<<(i-1)))) {seams.push(i);rank++}
      const {a,b,r,w}=vals[rank]
      points.push(i%2?val(2n*a,b,4n*r,2n*w):vals[rank])
    }
    const masses=points.map((_,i)=>weighted?1+i%4:1)
    const total=masses.reduce((a,b)=>a+b,0)
    const gapScore=i=>Math.abs(total+2*(right-left)-2*masses.slice(0,i).reduce((a,b)=>a+b,0))
    const votes=points.map((v,i)=>masses[i]===1?asPoint(v,y):{point:asPoint(v,y),count:masses[i]})
    const q=decision(()=>separator(votes.reverse(),y,left,right))
    if(!seams.length) { assert.equal(q,null);refused++;continue }
    const best=Math.min(...seams.map(i=>gapScore(i)))
    const choices=seams.filter(i=>gapScore(i)===best)
    if(choices.length>1) ties++
    const k=choices[0]
    assert(q)
    central(q,points[k-1],points[k])
    accepted++
  }
  return {accepted,refused,ties}
}
function ledger(slabLedger,piece,at) {
  const EDGE=5
  // The projected line positions are consecutive integers. An initial
  // boundary on a line has three synthetic intervals. Every other
  // boundary has one. No added boundary can equal a line position.
  function model(weights,cuts,limit,extra) {
    let levels=cuts.slice()
    for(;;) {
      const inserted=[]
      for(let k=0;k<=levels.length;k++) {
        const left=levels[k-1]??-Infinity,right=levels[k]??Infinity
        const hits=[]
        function fence(x) {
          return !Number.isFinite(x)?0:Number.isInteger(x)&&x>=0&&x<weights.length?3:1
        }
        let charge=fence(left)+fence(right)
        weights.forEach((w,i)=>{
          if(i>=left&&i<=right) {
            for(let j=0;j<w;j++) hits.push(i,i)
            charge+=w
          }
        })
        if(charge<=limit) continue
        const options=[]
        for(let j=1;j<hits.length;j++) if(hits[j-1]<hits[j])
          options.push([Math.abs(hits.length-2*j+2*(fence(right)-fence(left))),j,(hits[j-1]+hits[j])/2])
        options.sort((a,b)=>a[0]-b[0]||a[1]-b[1])
        if(!options.length) return null
        inserted.push(options[0][2])
      }
      if(!inserted.length) return levels.length+1
      if(inserted.length>extra) return null
      extra-=inserted.length
      levels=levels.concat(inserted).sort((a,b)=>a-b)
    }
  }
  // A greedy refusal triggers a fresh search from the mandatory levels.
  // Enumerate every open-gap subset independently on this four-line grid.
  function exhaustive(weights,cuts,limit,extra) {
    const events=[...new Set([...cuts,...weights.keys()])].sort((a,b)=>a-b)
    const gaps=events.slice(1).map((b,i)=>(events[i]+b)/2)
    const span=x=>!Number.isFinite(x)?0:Number.isInteger(x)&&x>=0&&x<weights.length?3:1
    let best=Infinity
    for (let mask=0;mask<2**gaps.length;mask++) {
      const add=gaps.filter((_,i)=>mask&(1<<i))
      if (add.length>extra || cuts.length+add.length+1>=best) continue
      const fence=[-Infinity,...[...cuts,...add].sort((a,b)=>a-b),Infinity]
      if (fence.slice(1).every((b,j)=>{
        const a=fence[j]
        return span(a)+span(b)+weights.reduce((n,w,i)=>n+(a<=i&&i<=b?w:0),0)<=limit
      })) best=fence.length-1
    }
    return Number.isFinite(best)?best:null
  }
  function actual(weights,cuts,limit,maxExtraCuts,axis) {
    const point=(i,j)=>({x:BigInt(axis?j:i),y:BigInt(axis?i:j)})
    const copies=new Map()
    const rows=weights.map((w,i)=>{
      const a=point(i,0),b=point(i,1)
      const e={...piece(a,b,i,0n,1n),cuts:[at(a),at(b)]}
      copies.set(e,Array(w-1))
      return e
    })
    const adaptive={maxExtraCuts,blocks:cuts.length+1}
    return decision(()=>{
      slabLedger({axis,cuts,adaptive},0,limit,rows,copies)()
      assert(rows.every(e=>e.cuts.length===2))
      return adaptive.blocks
    })
  }
  let refused=0,accepted=0,maxBlocks=0,recovered=0
  for(let mask=0;mask<81;mask++) {
    const weights=Array.from({length:4},(_,i)=>1+Math.floor(mask/3**i)%3)
    for(const axis of [0,1]) for(const cuts of [[EDGE],[-1,1.5,EDGE],[0,EDGE],[-1,2,EDGE],[0,2,3]])
      for(const limit of [2,3,4,5,6,7]) for(const extra of [0,1,2,3]) {
        const initial=model(weights,cuts,limit,extra)
        const predicted=initial??exhaustive(weights,cuts,limit,extra)
        if (initial===null && predicted!==null) recovered++
        const found=actual(weights,cuts,limit,extra,axis)
        assert.equal(found,predicted)
        if(found===null) refused++
        else {accepted++;maxBlocks=Math.max(maxBlocks,found)}
      }
  }
  const weights=[1,1,4]
  const example={
    weights,initialCuts:[EDGE],limit:6,
    oneExtra:actual(weights,[EDGE],6,1,0),
    twoExtra:actual(weights,[EDGE],6,2,0),
    manualRight:actual(weights,[1.5,EDGE],6,0,0)
  }
  assert.equal(example.oneExtra,3)
  assert.equal(example.twoExtra,3)
  assert.equal(example.manualRight,3)
  const tie={
    weights:[1,1,1],initialCuts:[EDGE],limit:3,
    oneExtra:actual([1,1,1],[EDGE],3,1,0),
    manualRight:actual([1,1,1],[1.5,EDGE],3,0,0)
  }
  assert.equal(tie.oneExtra,3)
  assert.equal(tie.manualRight,3)
  function cross(cuts,maxExtraCuts) {
    const rows=[[0,1],[0,1],[0,2],[3,4]].map(([a,b],i)=>{
      const start={x:BigInt(a),y:BigInt(i)},end={x:BigInt(b),y:BigInt(i)}
      return {...piece(start,end,i,0n,1n),cuts:[at(start),at(end)]}
    })
    const adaptive={maxExtraCuts,blocks:cuts.length+1}
    return decision(()=>{
      slabLedger({axis:0,cuts,adaptive},0,4,rows,new Map())()
      return adaptive.blocks
    })
  }
  const crossing={segments:[[0,1],[0,1],[0,2],[3,4]],ordinates:[0,1,2,3],axis:'x',
    limit:4,initialCuts:[5],allowance:1,adaptive:cross([5],1),
    manualMiddle:cross([1.5,5],0),manualRight:cross([2.5,5],0),
    expectedChargesAt1_5:[5,5,1],expectedChargesAt2_5:[4,3,1]}
  assert.equal(crossing.adaptive,3)
  assert.equal(crossing.manualMiddle,null)
  assert.equal(crossing.manualRight,3)
  return {accepted,refused,maxBlocks,recovered,example,tie,crossing}
}

function balanced(separator,between) {
  let rationalMidpoints=0,arcProjections=0,oldSkew=0,irrationalBounds=0
  const cut=(lo,hi,y)=>{
    const a=asPoint(lo,y),b=asPoint(hi,y)
    const before=[{...a},{...b}]
    const q=separator([b,a],y,0,0)
    assert.deepEqual([a,b],before)
    central(q,lo,hi)
    return q
  }
  const reflect=v=>({...v,a:-v.a,b:-v.b})
  for(const p of [4,32,53,96,192,768,3072,6144,12288,24576]) {
    const m=1n<<BigInt(p),w=m*m+1n
    for(const y of [false,true]) for (const flip of [false,true]) {
      for(const [a,b] of [[val(0),val(1,0,0,m)],[val(-1,0,0,m),val(7,0,0,3)],
                           [val(m*m-1n,0,0,w),val(1)],[val(0),val(2n*m,0,0,w)]]) {
        const [lo,hi]=flip?[reflect(b),reflect(a)]:[a,b]
        const q=cut(lo,hi,y)
        assert.equal(2n*lo.w*hi.w*q.n,(lo.a*hi.w+hi.a*lo.w)*q.d)
        rationalMidpoints++
        if(lo.w===w||hi.w===w) {
          arcProjections++
          const previous=between(lo,hi)
          assert(previous)
          // Before equalization, the distance from the large-denominator
          // endpoint is exactly the width of the open gap divided by W+1.
          const delta=hi.a*lo.w-lo.a*hi.w
          const close=lo.w===w?(previous.x*lo.w-lo.a*previous.d)*hi.w:
                                  (hi.a*previous.d-previous.x*hi.w)*lo.w
          assert.equal(close*(w+1n),delta*previous.d)
          oldSkew++
        }
      }
      // Equal denominators alone may leave the proposal too close to
      // one end. Check the old first estimate and the accepted probe.
      const a=val(0,1,2),b=val(2n*m+1n,0,0,m)
      const [lo,hi]=flip?[reflect(b),reflect(a)]:[a,b]
      const q=cut(lo,hi,y)
      const first={n:(flip?-1n:1n)*(4n*m+1n),d:2n*m}
      assert(strict({x:first.n,d:first.d},lo,hi))
      assert(flip?residual(first,lo,hi,3)<0:residual(first,lo,hi,1)>0)
      assert.notEqual(q.n*first.d,first.n*q.d)
      irrationalBounds++
    }
  }
  return {rationalMidpoints,arcProjections,oldSkew,irrationalBounds}
}

async function run(ext) {
  const load=f=>import(pathToFileURL(resolve(root,f+'.'+ext)).href)
  const {between}=await load('network-order')
  const {piece,at}=await load('arc-certificate')
  const {slabLedger}=await load('network-slab-budget')
  // Only the private selector gets an extra in-memory export.
  const url=pathToFileURL(resolve(root,'network-slab-budget.'+ext))
  let text=readFileSync(url,'utf8')
  if(ext==='ts') text=stripTypeScriptTypes(text,{mode:'transform'})
  text=text.replace(/from ['"](\..*?)['"]/g,(_,p)=>"from '"+new URL(p,url).href+"'")
  const {selector}=await import('data:text/javascript;base64,'+Buffer.from(text+'\nexport {separator as selector}\n').toString('base64'))
  return {balanced:balanced(selector,between),separators:separators(between,selector),gaps:gaps(selector),ledger:ledger(slabLedger,piece,at)}
}
const js=await run('js'),ts=await run('ts')
assert.deepEqual(js,ts)
assert.deepEqual(initial,inventory())
const report={schema:'kjdraw.adaptive-separator.v1',node:process.version,sha256LF:initial,js,ts,
  scope:['One-radical independent rational containment and exhaustive small tie partitions.',
         'Direct internal ledger replay on disjoint segments. No public endpoint normalization or DCEL checks.',
         'Recovery of a balanced-gap rejection through a gap with fewer fence hits.']}
writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(js))
