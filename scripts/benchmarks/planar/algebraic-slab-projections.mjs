// Run from a built checkout. The two private helpers are exposed only in memory.
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {basename,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
const root=resolve('packages/kjdraw-sdk/src/geometry')
assert.equal(process.argv.length,3)
const files=[fileURLToPath(import.meta.url)]
for(const f of ['network-slab-budget','network-order','arc-certificate','angular-cuts','angular-interval'])
  for(const e of ['ts','js']) files.push(resolve(root,f+'.'+e))
const sha=data=>createHash('sha256').update(data).digest('hex')
const inventory=()=>Object.fromEntries(files.map(f=>[basename(f),sha(readFileSync(f,'utf8').replaceAll('\r\n','\n'))]))
const before=inventory()
const sign=x=>x<0n?-1:x>0n?1:0
const scale=1n<<1074n,turn=360n*scale
// Independent degree lattice. Decode binary64 from its IEEE fields.
function fold(deg,y){
  const buf=new DataView(new ArrayBuffer(8))
  buf.setFloat64(0,deg)
  const bits=buf.getBigUint64(0),e=(bits>>52n)&2047n,m=bits&((1n<<52n)-1n)
  const n=e===0n?m:((1n<<52n)+m)<<(e-1n)
  const h=(deg<0?-n:n)-(y?90n*scale:0n)
  const u=(h%turn+turn)%turn
  return u>turn/2n?turn-u:u
}

// Independent continuous reference. Fixed point outward rounding for
// pi/4=atan(1/2)+atan(1/3), then cos directly, without half-angle charts.
const S=1n<<384n
const ceil=(a,b)=>(a+b-1n)/b
function atan(q){
  let t=0n,d=q,k=1n,s=1n
  for(;;k+=2n,s=-s,d*=q*q){
    const v=S/(k*d)
    if(!v) return [t-k,t+k] // at most one grid unit/term and one for tail
    t+=s*v
  }
}
const pi=atan(2n).map((v,i)=>4n*(v+atan(3n)[i]))
function oracle(deg,y,c,r){
  const a=fold(deg,y)
  const p=pi[0]*a/(turn/2n),q=ceil(pi[1]*a,turn/2n)
  let lo=S,hi=S,u=S,v=S
  for(let j=2n;j<=256n;j+=2n){
    const d=S*S*j*(j-1n)
    u=u*p*p/d
    v=ceil(v*q*q,d)
    if(j%4n){lo-=v;hi-=u}else{lo+=u;hi+=v}
    if(j>=6n&&v<=1n) return [c*S+r*(lo-1n),c*S+r*(hi+1n)]
  }
  assert.fail('Taylor tail not enclosed')
}
const rat=n=>({a:n,b:0n,w:1n,r:0n})
const scalar=(p,y)=>({a:y?p.y:p.x,b:y?p.v:p.u,w:p.w,r:p.r})
const labels=['x','y']
async function run(ext) {
  const {AngularCuts,normalizedArcPhase}=await import(pathToFileURL(resolve(root,'angular-cuts.js')))
  const url=pathToFileURL(resolve(root,'network-slab-budget.'+ext))
  let src=readFileSync(url,'utf8')
  if(ext==='ts') src=stripTypeScriptTypes(src,{mode:'transform'})
  src=src.replace(/from ['"](\..*?)['"]/g,(_,p)=>"from '"+new URL(p,url).href+"'")
  const module=await import('data:text/javascript;base64,'+Buffer.from(src+'\nexport {angularProjection,projectedOrder}\n').toString('base64'))
  const {angularProjection,projectedOrder}=module
  const summary={tests:0,equalities:0,strict:0,folded:0,quadratic:0,interval:0,subnormal:0}
  const witness=[],digest=createHash('sha256')
  function point(d,y,c=0n,r=1n,w=1n){
    const x0=y?11n:c,y0=y?c:-13n
    const a=new AngularCuts(0,96,x0,y0,r)
    const to=d===180?0:180
    const trim=a.split(0,0,0,false,d,to)[0]
    const p=trim.start
    assert.equal(trim.fromPhase,normalizedArcPhase(0,d))
    const circle={x:x0*w,y:y0*w,w,rr:r*r*w*w,c:(x0*x0+y0*y0-r*r)*w}
    const v=angularProjection(y,{circle,trim},p)
    return {v,p,d,c,r,y}
  }
  function check(a,b,expected,kind,tag){
    for(const [l,h,s] of [[a,b,expected],[b,a,expected===0?0:-expected]]){
      const actual=projectedOrder(l,h)
      assert(actual===s,JSON.stringify({tag,kind,actual,expected:s}))
      summary.tests++
      summary[s?'strict':'equalities']++
      summary[kind]++
      digest.update(JSON.stringify([tag,s]))
    }
  }
  for(const y of [false,true]){
    const tiny=2**-60,neighbor=tiny+2**-112,m=Number.MIN_VALUE
    const list=[-m,0,m,2*m,-tiny,tiny,neighbor,18,36,37,54,72,83,90,107,143,151,180,204,217,269,271,293,323,-37,397]
    const points=list.map((d,i)=>point(d,y,0n,1n,i%2?1n:4n))
    for(const [i,a] of points.entries()) for(const b of points.slice(i)){
      const s=sign(fold(b.d,y)-fold(a.d,y))
      const subnormal=[a,b].some(z=>Math.abs(z.d)>0&&Math.abs(z.d)<2**-1022)
      check(a.v,b.v,s,subnormal?'subnormal':'folded',[y,a.d,b.d])
      const u=scalar(a.p,y),v=scalar(b.p,y)
      if((a.d===37&&b.d===(y?143:-37))||(a.d===tiny&&b.d===neighbor)){
        assert(!u.b&&!v.b)
        const proxy=sign(u.a*v.w-v.a*u.w)
        assert((proxy===0)!==(s===0))
        witness.push({axis:labels[Number(y)],a:a.d,b:b.d,proxy,trueOrder:s})
      }
    }
    // cos(36°)=(1+sqrt(5))/4, cos(72°)=(-1+sqrt(5))/4.
    for(const shift of [0,180]) for(const side of [-1,1]) {
      const offset=(y?90:0)+shift,dir=shift?-1n:1n
      for(const degree of [36,72]) {
        const d=offset+side*degree
        const q=point(d,y,-7n,12n,4n)
        const value={a:-7n+dir*(degree===36?3n:-3n),b:3n*dir,w:1n,r:5n}
        check(q.v,value,0,'quadratic',[y,d,'quadratic'])
        for(const k of [-1n,1n]){
          const w=1n<<222n
          check(q.v,{...value,a:value.a*w+k,b:value.b*w,w},-Number(k),'quadratic',[y,d,Number(k)])
        }
      }
      const a=point(offset+side*36,y,0n,2n,4n)
      const b=point(offset+side*72,y,dir,2n)
      check(a.v,b.v,0,'quadratic',[y,shift,side,'translated'])
    }
    for(const d of [1,13,37,-37,83,89,91,107,121,145,179,201,235,271,359]){
      const c=(1n<<131n)-9n,r=29n
      const a=point(d,y,c,r,4n)
      const [l,h]=oracle(d,y,c,r)
      assert(h-l<1n<<64n)
      for(const k of [-1n,1n]){
        const near={...rat(k<0n?l-1n:h+1n),w:S}
        check(a.v,near,-Number(k),'interval',[y,d,'tight',Number(k)])
      }
      const b=point(23,y,c+3n,23n)
      const [u,v]=oracle(23,y,c+3n,23n)
      assert(l>v||h<u)
      check(a.v,b.v,l>v?1:-1,'interval',[y,d,'cross'])
    }
  }
  assert.equal(witness.length,4)
  return {summary,witness,decisionDigest:digest.digest('hex')}
}
const js=await run('js'),ts=await run('ts')
assert.deepEqual(js,ts)
assert.deepEqual(before,inventory())
const report={schema:'kjdraw.angular-projections.v1',node:process.version,sha256LF:before,js,ts,
  scope:['Private projection and order helpers on synthetic angular cuts.',
    'Degree folding, exact sqrt(5), and independent integer cosine enclosures.',
    'No claim of complete noding, topology correctness or all possible equalities.']}
writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(js.summary))
