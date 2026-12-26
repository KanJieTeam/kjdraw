// Offline oracle for two independently closed directed networks.
// Use the existing exact witness checker to establish every source split,
// angular ordering and left-face walk before sweeping the two windings.
import { checkNetwork } from './algebraic-network-check.mjs'
import { algebraicMath } from './algebraic-graph-check.mjs'
const {requireThat:check,dyadic,sign,sign1,order,support,onSpan,index,scalar,cmp,roots,interior,circleRows}=algebraicMath
const row=s=>'center' in s?s:[s.start[0],s.start[1],s.bulge,s.end[0],s.end[1]]
const ops=['union','intersection','difference','xor']

// All original support rows and the certified cut coordinates are lifted
// to a common integer grid. No floating-point evaluation of angular tips.
function spans(raw,g) {
  let base=g.exponent
  const pairs=raw.map(s=>{
    if (!Array.isArray(s)) {
      const [p,q]=circleRows('startAngle' in s?
        {center:s.center,radius:s.radius,clockwise:s.clockwise}:s)
      base=Math.min(base,p.x[1],p.y[1])
      return [[p,q],[q,p]]
    }
    if (s[0]===s[3] && s[1]===s[4]) return []
    const [x,y,k,u,v]=s.map(dyadic)
    base=Math.min(base,x[1],y[1],u[1],v[1])
    return [[{x,y,k},{x:u,y:v,k}]]
  })
  const lift=([m,e])=>m<<BigInt(e-base)
  const endpoint=({x,y,k})=>({x:lift(x),y:lift(y),k})
  const curves=pairs.map(list=>list.map(([p,q])=>support(endpoint(p),endpoint(q))))
  const scale=x=>BigInt(x)<<BigInt(g.exponent-base)
  const nodes=g.points.map(({x,y,u,v,r,w})=>({
    x:scale(x),y:scale(y),u:scale(u),v:scale(v),w:BigInt(w),r:BigInt(r),
  }))
  return g.edges.map(({from,to,uses},id)=>{
    const {source,half=0,reverse}=uses[0]
    const s=curves[source][half]
    const a=nodes[reverse?to:from], b=nodes[reverse?from:to]
    return {id,s,a,b,reverse}
  })
}

function section(parts,owner,deltas,observed) {
  const xs=[]
  for (const {a,b,s:{Q,X,Y,C}} of parts) {
    xs.push(scalar(a.x,a.u,a.r,a.w),scalar(b.x,b.u,b.r,b.w))
    if (Q) xs.push(...roots(4n*Q*Q,4n*Q*X,4n*Q*C-Y*Y))
  }
  xs.sort(cmp)
  const record=(face,w)=>{
    const prev=observed.get(face)
    check(!prev || (prev[0]===w[0] && prev[1]===w[1]),'inconsistent face winding')
    observed.set(face,w.slice())
  }
  let budget=2_000_000,slabs=0
  for (let i=1;i<xs.length;i++) {
    if (!cmp(xs[i-1],xs[i])) continue
    check((budget-=parts.length)>=0,'region sweep budget')
    const {a:x,w}=interior(xs[i-1],xs[i])
    const events=[]
    for (const {id,s,a,b,reverse} of parts) {
      const {Q,X,Y,C}=s
      if (!Q && !s.dx) continue
      for (const y of roots(Q*w*w,Y*w*w,Q*x*x+X*x*w+C*w*w)) {
        const p={x:x*y.w,y:y.a*w,u:0n,v:y.b*w,r:y.r,w:w*y.w}
        if (!onSpan(p,s) || order(a,p,s)>=0 || order(p,b,s)>=0) continue
        const dx=Q?-sign1(2n*Q*p.y+Y*p.w,2n*Q*p.v,p.r):sign(s.dx)
        check(dx,'section tangent')
        events.push({y,id,dir:reverse?-dx:dx})
      }
    }
    events.sort((a,b)=>cmp(a.y,b.y))
    const winding=[0,0]
    for (const {dir,id} of events) {
      const above=2*id+Number(dir<0)
      record(owner[above^1],winding)
      for (let j=0;j<2;j++) winding[j]+=dir*deltas[id][j]
      record(owner[above],winding)
    }
    check(!winding[0] && !winding[1],'open sweep')
    slabs++
  }
  return slabs
}

// Removing a filled/filled divider stitches the two local left-face
// walks across it. Pinched walks may be split into simple loops, but a
// single loop must not concatenate distinct left-face orbits.
function checkLoops(g,loops,owner,next,filled) {
  const boundary=new Set()
  for (let h=0;h<owner.length;h++) if (filled.has(owner[h]) && !filled.has(owner[h^1])) boundary.add(h)
  const orbit=new Map()
  let budget=next.length
  for (const start of boundary) {
    if (orbit.has(start)) continue
    let h=start
    do {
      check(!orbit.has(h),'boundary permutation')
      orbit.set(h,start)
      h=next[h]
      while (!boundary.has(h)) {
        check(--budget>=0 && filled.has(owner[h]) && filled.has(owner[h^1]),'invalid divider')
        h=next[h^1]
      }
    } while(h!==start)
  }
  const origin=h=>g.edges[h>>1][h&1?'to':'from']
  check(Array.isArray(loops) && loops.length<=g.edges.length,'invalid loop count')
  for (const loop of loops) {
    check(Array.isArray(loop) && loop.length>=2 && loop.length<=g.edges.length,'invalid loop')
    const visited=new Set()
    for (const [j,h] of loop.entries()) {
      check(boundary.delete(h),'not a unique oriented boundary')
      check(orbit.get(h)===orbit.get(loop[0]),'crossed left-face walks')
      check(!visited.has(origin(h)),'non-simple output')
      visited.add(origin(h))
      check(origin(h)===origin(loop[(j+loop.length-1)%loop.length]^1),'broken loop')
    }
  }
  check(!boundary.size,'incomplete boundary')
}

export function checkNetworkRegion(request,result) {
  const {operation,operands}=request
  const {network:g,filledFaces,loops}=result
  check(ops.includes(operation) && Array.isArray(operands) && operands.length===2,'invalid request')
  for (const op of operands) check(['evenodd','nonzero'].includes(op.fillRule) && Array.isArray(op.curves),'invalid operand')
  check(result.schema==='kjdraw.algebraic-network-region.v1' && result.operation===operation &&
    Array.isArray(result.operands) && result.operands.length===2 && operands.every((o,i)=>
      o.fillRule===result.operands[i].fillRule && o.curves.length===result.operands[i].count),'incorrect region metadata')
  const raw=operands.flatMap(o=>o.curves.map(row))
  checkNetwork(raw,g,{closed:true})
  const owner=[],next=[]
  for (const [i,{shell,holes}] of g.faces.entries()) {
    for (const id of shell===null?holes:[shell,...holes]) {
      const walk=g.walks[id]
      for (const [j,h] of walk.entries()) {
        owner[h]=i
        next[h]=walk[(j+1)%walk.length]
      }
    }
  }
  const balance=g.points.map(()=>[0,0])
  const deltas=g.edges.map(({from,to,uses})=>{
    const d=[0,0]
    for (const {source,reverse} of uses) d[Number(source>=operands[0].curves.length)]+=reverse?-1:1
    for (let i=0;i<2;i++) {
      balance[from][i]+=d[i]
      balance[to][i]-=d[i]
    }
    return d
  })
  check(balance.every(([a,b])=>!a&&!b),'open directed operand')
  const observed=new Map([[0,[0,0]]])
  const parts=spans(raw,g)
  const x=section(parts,owner,deltas,observed)
  const rotate=p=>({...p,x:p.y,y:-p.x,u:p.v,v:p.u===undefined?undefined:-p.u})
  const y=section(parts.map(p=>({...p,a:rotate(p.a),b:rotate(p.b),
    s:support(rotate(p.s.a),rotate(p.s.b))})),owner,deltas,observed)
  check(observed.size===g.faces.length,'unobserved face')
  check(Array.isArray(filledFaces) && filledFaces.length<g.faces.length,'invalid fill')
  const filled=new Set(filledFaces)
  check(filled.size===filledFaces.length,'duplicate face')
  for (const i of filled) index(i,g.faces)
  check(filledFaces.every((v,i)=>!i || filledFaces[i-1]<v),'unordered face list')
  for (const [id,w] of observed) {
    const [a,b]=w.map((k,i)=>operands[i].fillRule==='nonzero'?k!==0:k%2!==0)
    check(filled.has(id)===[a||b,a&&b,a&&!b,a!==b][ops.indexOf(operation)],'incorrect face selection')
  }
  checkLoops(g,loops,owner,next,filled)
  return {x,y,faces:observed.size,filled:filled.size,loops:loops.length}
}
