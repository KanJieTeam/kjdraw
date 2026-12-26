// Independent diagnostic projection for mixed-check.mjs. This intentionally
// rounds coordinates and sweeps. A successful comparison is not an exact proof.
import assert from 'node:assert/strict'
import {algebraicMath} from './algebraic-graph-check.mjs'

const bits=x=>x.toString(2).length
function root(n){
  if(n<2n)return n
  let x=1n<<BigInt(Math.ceil(bits(n)/2))
  for(;;){
    const y=(x+n/x)>>1n
    if(y>=x)return x
    x=y
  }
}

// Round n/d * 2^e once, using nearest-even integer division on the
// binary64 lattice. Converting enormous numerators to Number first loses
// the low bits and can turn otherwise finite coordinates into Infinity.
function quotient(n,d,e){
  if(!n)return 0
  if(n<0n)return -quotient(-n,d,e)
  let s=bits(n)-bits(d)
  if(s<0 ? (n<<BigInt(-s))<d : n<(d<<BigInt(s)))s--
  const power=Math.max(-1074,s+e-52)
  if(power>971)throw Error('projected coordinate overflow')
  if(e>power)n<<=BigInt(e-power)
  else d<<=BigInt(power-e)
  let q=n/d
  const rem=2n*(n%d)
  if(rem>d||rem===d&&(q&1n))q++
  const value=Number(q)*2**power
  assert(Number.isFinite(value),'projected coordinate overflow')
  return value
}

function coordinate(n,u,r,w,e){
  if(!u||!r)return quotient(n,w,e)
  if(u<0n)return -coordinate(-n,-u,r,w,e)
  // Rationalize opposite signs before bracketing. This prevents the
  // interval endpoints from overflowing during extreme cancellation.
  const num=n<0n?u*u*r-n*n:0n
  for(let b=96n;b<=24576n;b*=2n){
    const t=r<<(2n*b),a=root(t)
    const value=z=>n<0n
      ?quotient(num,w*(u*z-(n<<b)),e+Number(b))
      :quotient((n<<b)+u*z,w,e-Number(b))
    const low=value(a)
    if(a*a===t||low===value(a+1n))return low
  }
  throw Error('ambiguous algebraic rounding')
}

function dyadic(x){
  assert(Number.isFinite(x))
  if(!x)return [0n,0]
  const data=new DataView(new ArrayBuffer(8))
  data.setFloat64(0,Math.abs(x))
  const b=data.getBigUint64(0),k=b>>52n
  let m=(b&((1n<<52n)-1n))|(k?1n<<52n:0n),e=Number(k||1n)-1075
  while(!(m&1n)){m>>=1n;e++}
  return [x<0?-m:m,e]
}

function point(p,exponent){
  const [x,y,u,v,r,w]=['x','y','u','v','r','w'].map(key=>{
    assert(typeof p[key]==='string'&&/^-?\d+$/.test(p[key]),'invalid algebraic point')
    return BigInt(p[key])
  })
  assert(r>=0n&&w>0n)
  function relative(n,k,base){
    if(!base)return coordinate(n,k,r,w,exponent)
    const [m,f]=dyadic(base),e=Math.min(exponent,f)
    const shift=BigInt(exponent-e)
    return coordinate((n<<shift)-((m*w)<<BigInt(f-e)),k<<shift,r,w,e)
  }
  return ([ox,oy])=>[relative(x,u,ox),relative(y,v,oy)]
}

function arc(source,index,reverse,from,to,anchor){
  const a=source[index],b=source[(index+1)%source.length],k=a[2]??0
  if(!k)return 0
  const [x,y]=from(a),[u,v]=to(a)
  const dx=b[0]-a[0],dy=b[1]-a[1]
  if(!reverse&&x===0&&y===0&&u===dx&&v===dy)return k
  if(reverse&&u===0&&v===0&&x===dx&&y===dy)return -k
  const f=(1/k-k)/4,cx=dx/2-dy*f,cy=dy/2+dx*f
  const [x0,y0]=from(anchor),[x1,y1]=to(anchor)
  const r=Math.hypot(cx,cy),length=Math.hypot(x1-x0,y1-y0)
  const cross=(x-cx)*(y1-y0)-(y-cy)*(x1-x0)
  const sign=reverse?-Math.sign(k):Math.sign(k)
  // |chord| / (2R + 2 distance(centre,chord)) = tan(minor sweep / 4).
  // The signed turn identifies a major sweep. This keeps the short
  // complementary angle out of the unstable subtraction 2pi - angle.
  const minor=length/(2*(r+Math.abs(cross)/length))
  const bulge=sign*(sign*cross<0?1/minor:minor)
  assert(Number.isFinite(bulge)&&bulge!==0,'collapsed circular edge')
  return bulge
}

function sum(terms){
  let s=0,c=0
  for(const x of terms){
    const t=s+x
    c+=Math.abs(s)>=Math.abs(x)?s-t+x:x-t+s
    s=t
  }
  return s+c
}

function signed(vertices){
  const parts=[]
  for(const [i,[x,y,k]] of vertices.entries()){
    const [u,v]=vertices[(i+1)%vertices.length]
    parts.push((x*v-y*u)/2)
    if(k){
      const a=4*Math.atan(k)
      const cap=Math.abs(a)<0.01?a**3*(1/6-a*a/120+a**4/5040):a-Math.sin(a)
      const r=Math.hypot(u-x,v-y)*((k+1/k)/4)
      parts.push(r*r*cap/2)
    }
  }
  return sum(parts)
}

// Build new supports from the rounded coordinates AND the rounded
// bulges. A correct area and distinct vertices cannot exclude a
// crossing of non-neighboring spans, even on one straight-edged loop.
function conflict(contours){
  const {support,onSpan,sameSupport,contacts,compare,sign}=algebraicMath
  let e=0
  const rows=contours.map(({vertices})=>vertices.map(([u,v,k])=>{
    const x=dyadic(u),y=dyadic(v)
    e=Math.min(e,x[1],y[1])
    return {x,y,k:dyadic(k)}
  }))
  const lift=([m,p])=>m<<BigInt(p-e)
  const spans=rows.flatMap(row=>{
    const ring=row.map(({x,y,k})=>({x:lift(x),y:lift(y),k}))
    return ring.map((v,i)=>support(v,ring[(i+1)%ring.length]))
  })
  const vertex=({x,y})=>({x,y,u:0n,v:0n,r:0n,w:1n})
  const end=(p,s)=>!compare(p,vertex(s.a))||!compare(p,vertex(s.b))
  const inside=(p,s)=>!end(p,s)&&onSpan(p,s)
  for (const [i,a] of spans.entries()) for(let j=0;j<i;j++){
    const b=spans[j]
    if (sameSupport(a,b)){
      const p=vertex(a.a),q=vertex(a.b)
      const repeated=end(p,b)&&end(q,b)&&
        sign(a.Q)===(compare(p,vertex(b.a))?-1:1)*sign(b.Q)
      if(repeated||inside(p,b)||inside(q,b)||inside(vertex(b.a),a)||inside(vertex(b.b),a))
        return [i,j]
      continue
    }
    for(const p of contacts(a,b)) if(onSpan(p,a)&&onSpan(p,b))
      if(!end(p,a)||!end(p,b))return [i,j]
  }
}

// Even a quarter circle needs an irrational bulge. Rounding it can
// introduce another crossing beside an exact contact. Search only the
// adjacent binary64 values of *subdivided* arcs in failing pairs.
// Every candidate is checked against the entire rounded arrangement.
// This is an exchange diagnostic, independent of the CGAL oracle.
function projectContacts(contours,adjustable){
  const first=conflict(contours)
  if(!first)return []
  const vertices=contours.flatMap(c=>c.vertices)
  const buffer=new DataView(new ArrayBuffer(8))
  const moves=[],fixed=new Set()
  let remaining=512
  function search(pair){
    if(!pair)return true
    for(const i of pair){
      if(!adjustable[i]||fixed.has(i))continue
      const v=vertices[i],k=v[2]
      buffer.setFloat64(0,k)
      const bits=buffer.getBigUint64(0)
      fixed.add(i)
      for(const step of [-1n,1n]){
        // Each descent fixes a new edge and spends one trial. A cap
        // on depth alone would rule out many independent contacts.
        assert(remaining>0,'projection contact search exhausted')
        remaining--
        buffer.setBigUint64(0,bits+step)
        const candidate=buffer.getFloat64(0)
        if(!candidate||!Number.isFinite(candidate))continue
        v[2]=candidate
        moves.push({edge:i,from:k,to:candidate})
        if(search(conflict(contours)))return true
        moves.pop()
      }
      fixed.delete(i)
      v[2]=k
    }
    return false
  }
  assert(search(first),'projection creates a non-vertex contact or overlap')
  return moves
}

export function project(request,graph){
  const {exponent,points,edges,loops}=graph
  assert(Number.isInteger(exponent)&&Math.abs(exponent)<=16384)
  const at=points.map(p=>point(p,exponent))
  const world=at.map(f=>f([0,0]))
  const used=new Set(),adjustable=[]
  // Contact loops can refer to the same graph vertex. Distinct IDs
  // must never become the same binary64 point, even across two loops.
  const projectedIds=new Map()
  const contours=loops.map(loop=>{
    assert(loop.length>=2,'short loop')
    const vertices=loop.map((id,i)=>{
      assert(Number.isInteger(id)&&edges[id]&&!used.has(id),'invalid/repeated edge')
      used.add(id)
      const {from,to,ring,index,reverse}=edges[id]
      assert(Number.isInteger(from)&&Number.isInteger(to)&&at[from]&&at[to]&&from!==to)
      assert.equal(to,edges[loop[(i+1)%loop.length]].from,'open loop')
      assert((ring===0||ring===1)&&Number.isInteger(index)&&request.contours[ring][index])
      assert.equal(typeof reverse,'boolean')
      const key=world[from].join(',')
      const previous=projectedIds.get(key)
      assert(previous===undefined || previous===from,'projection collapsed distinct vertices')
      projectedIds.set(key,from)
      const k=arc(request.contours[ring],index,reverse,at[from],at[to],world[from])
      adjustable.push(k!==0 && Math.abs(k)<Math.abs(request.contours[ring][index][2]))
      return [...world[from],k]
    })
    assert.equal(new Set(vertices.map(([x,y])=>x+','+y)).size,vertices.length,
      'projection collapsed distinct vertices')
    return {vertices}
  })
  assert.equal(used.size,edges.length,'unconsumed edges')
  const adjustments=projectContacts(contours,adjustable)
  const areas=contours.map(c=>{
    const [u,v]=c.vertices[0]
    const area=signed(c.vertices.map(([x,y,k])=>[x-u,y-v,k]))
    assert(Number.isFinite(area)&&area!==0,'indeterminate orientation')
    c.hole=area<0
    return area
  })
  const area=sum(areas)
  assert(Number.isFinite(area)&&area>=0,'invalid filled area')
  return {contours,area,adjustments}
}
