import {test} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFileSync} from 'node:fs'

const url=new URL('../packages/kjdraw-sdk/src/geometry/algebraic-boundary.js',import.meta.url)
const source=readFileSync(url,'utf8')+'\nexport {gridEventIndex,sources}\n'
url.search='?test-grid-event-index'
const hook=registerHooks({load(id,ctx,next){
  if(id===url.href)return {format:'module',source,shortCircuit:true}
  return next(id,ctx)
}})
const {gridEventIndex,sources}=await import(url.href).finally(()=>hook.deregister())

// Encode an exact quadratic coordinate by its rational part and the sign
// and square of its irrational part. Collapse rational square roots first.
function root(r){
  if(r<2n)return r
  let x=2n**BigInt(Math.ceil(r.toString(2).length/2))
  while(true){
    const y=(x+r/x)/2n
    if(y>=x)return x*x===r?x:null
    x=y
  }
}
function ratio(a,b){
  assert(b)
  if(b<0n)return ratio(-a,-b)
  let u=a<0n?-a:a,v=b
  while(v)[u,v]=[v,u%v]
  return (a/u)+'/'+(b/u)
}
function key(x,y,w=1n,u=0n,v=0n,r=0n){
  const s=root(r)
  const term=(a,b)=>s!==null||!b ? ratio(a+b*(s??0n),w) :
    ratio(a,w)+(b*w>0n?'+':'-')+ratio(b*b*r,w*w)
  return term(x,u)+','+term(y,v)
}

// Solve the actual span parameter directly, without any support roots,
// chord-side test, spatial pruning or SDK radical comparison. The chart
// z in [0,infinity] traces the arc, including sweeps greater than pi.
function span([cx,cy,radius],[x,y,X,Y,m,n],out){
  const u=x-cx,v=y-cy,s=X-cx,t=Y-cy,rr=radius*radius
  const W=n*n+m*m,K=n*n-m*m
  const a=W*(s*s+t*t-rr),b=K*(u*s+v*t-rr)+2n*m*n*(u*t-v*s),c=W*(u*u+v*v-rr)
  if(!c)out.add(key(x,y))
  if(!a)out.add(key(X,Y))
  function add(j,k,r,d){
    if(d<0n)return add(-j,-k,r,-d)
    const sr=root(r)
    if(sr!==null){j+=k*sr;k=0n;r=0n}
    if(k>0n?j<0n&&j*j>=r:k<0n?j<=0n||j*j<=r:j<=0n)return
    // z=(j+k sqrt(r))/d. Evaluate H, A and B after clearing d².
    const square=j*j+k*k*r,rad=2n*j*k
    const h=W*(d*d+square)+2n*K*d*j,g=W*rad+2n*K*d*k
    const a=K*d*j+W*square,e=K*d*k+W*rad
    const b=2n*m*n*d*j,f=2n*m*n*d*k
    const den=h*h-g*g*r
    const A=a*h-e*g*r,E=e*h-a*g,B=b*h-f*g*r,F=f*h-b*g
    const dx=X-x,dy=Y-y
    out.add(key(x*den+A*dx+B*dy,y*den+A*dy-B*dx,den,E*dx+F*dy,E*dy-F*dx,r))
  }
  if(!a){
    if(b)add(-c,0n,0n,2n*b)
  }else{
    const r=b*b-a*c
    if(r>=0n)for(const sign of [-1n,1n])add(-b,sign,r,a)
  }
}

function scene(seed,count,scale,shift){
  let state=seed
  const rand=n=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return (state>>>8)%n}
  const disks=[[0,0,1],[0,-9,1],[0,0,4],[0,0,4],[0,0,5],[0,3,5],[8,0,4],[0,1,3],[1,0,1]]
  const spans=[]
  const slopes=[[0,0],[1,0],[-1,0],[2,0],[-1,1],[1,1],[-2,0],[1,30],[1,1074],[-1,1074],[1000000,0]]
  for(const [m,w] of slopes){
    spans.push([-4,0,4,0,m,w],[4,0,-4,0,-m,w],[0,-4,0,4,m,w])
  }
  for(let j=0;j<count;j++){
    const p=()=>rand(81)-40
    disks.push([p(),p(),1+rand(32)])
    const x=p(),y=p(),X=p(),Y=p()
    if(x!==X||y!==Y)spans.push([x,y,X,Y,...slopes[rand(slopes.length)]])
  }
  const unit=2**scale
  const xyz=(x,y)=>[(shift+x)*unit,(-shift+y)*unit,0]
  const data=disks.map(([x,y,r],i)=>({center:xyz(x,y),radius:r*unit,clockwise:!!(i%2),
    ...(i%3?{startAngle:.125,endAngle:.25}:{})})).concat(
    spans.map(([x,y,X,Y,m,w])=>({closed:true,vertices:[{point:xyz(x,y),bulge:m*2**-w},{point:xyz(X,Y)}]})))
  const {inputs,exponent}=sources(data,false,true)
  assert.equal(exponent,Math.min(0,scale))
  const mul=1n<<BigInt(scale-exponent)
  const point=(x,y)=>[BigInt(shift+x)*mul,BigInt(-shift+y)*mul]
  const full=disks.map(([x,y,r])=>[...point(x,y),BigInt(r)*mul])
  const finite=spans.map(([x,y,X,Y,m,w])=>[...point(x,y),...point(X,Y),BigInt(m),1n<<BigInt(w)])
  const query=gridEventIndex(inputs)
  // Later phases of reconstruction reuse source rows with scaled boxes.
  for(const row of inputs)for(const item of row)item.box={left:0n,right:0n,low:0n,high:0n}
  let distinct=0
  for(const [i,host] of full.entries()){
    const expected=new Set()
    for(const [x,y,r] of full){
      if(host[0]===x&&host[1]===y&&host[2]===r)continue
      for(const m of [-1n,1n])span(host,[x-r,y,x+r,y,m,1n],expected)
    }
    for(const piece of finite)span(host,piece,expected)
    const actual=new Set(query(inputs[i][0]).map(({x,y,w,u,v,r})=>key(x,y,w,u,v,r)))
    assert.deepEqual(actual,expected,'world-grid contact set on host '+i)
    distinct+=actual.size
  }
  return {seed,count,scale,shift,hosts:full.length,finite:finite.length,distinct}
}
for(const [seed,size,scale,shift] of [[17,36,0,0],[38,32,-1074,0],[107,24,-12,2**40],[89,16,19,256]]){
  test('fixed contact set from rational span roots '+seed,()=>{
    const result=scene(seed,size,scale,shift)
    assert(result.distinct>100)
  })
}

test('a single tangency must survive both pruning directions',()=>{
  const P=(x,y)=>[x,y,0]
  const disk=(x,y,radius)=>({center:P(x,y),radius,clockwise:false})
  const arc=(a,b,bulge)=>({closed:true,vertices:[{point:a,bulge},{point:b}]})
  const cases=[
    [disk(0,-9,1),arc(P(-4,0),P(4,0),2),[[0,-8]]],
    [disk(0,-9,1),arc(P(-4,0),P(4,0),-.5),[]],
    [disk(0,0,5),arc(P(3,4),P(-3,4),.5),[[3,4],[-3,4]]],
    [disk(0,0,5),arc(P(3,4),P(-3,4),-2),[[3,4],[-3,4]]],
    [disk(0,0,5),arc(P(-5,0),P(5,0),1),[[-5,0],[5,0]]],
    [disk(0,0,5),arc(P(5,-1),P(5,1),0),[[5,0]]],
    [disk(0,0,5),arc(P(3,0),P(3,5),0),[[3,4]]],
    [disk(0,0,5),arc(P(3,0),P(3,4),0),[[3,4]]],
    [disk(0,0,5),disk(7,0,2),[[5,0]]],
    [disk(0,0,5),disk(3,0,2),[[5,0]]],
    [disk(0,0,5),disk(0,0,5),[]],
    [disk(0,0,5),{...disk(0,7,2),startAngle:.125,endAngle:.25},[[0,5]]]
  ]
  for(const [host,other,expected] of cases){
    const {inputs}=sources([host,other],false,true)
    const actual=gridEventIndex(inputs)(inputs[0][0])
    assert.deepEqual(actual.map(({x,y,w,u,v,r})=>key(x,y,w,u,v,r)).sort(),
      expected.map(([x,y])=>key(BigInt(x),BigInt(y))).sort())
  }
})
