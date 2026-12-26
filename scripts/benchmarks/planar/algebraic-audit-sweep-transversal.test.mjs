import assert from 'node:assert/strict'
import {test} from 'node:test'
import {transversalTemplates} from './algebraic-audit-sweep-transversal.mjs'

const sub=([x,y],[u,v])=>[x-u,y-v]
const dot=([x,y],[u,v])=>x*u+y*v
const cross=([x,y],[u,v])=>x*v-y*u
const lower=([x,y])=>y<0n || y===0n && x<0n

function arc(a,b,k) {
  assert.ok(Number.isFinite(k) && k>0,'positive bulge')
  let q=1n
  while (!Number.isInteger(k)) { k*=2; q*=2n }
  const p=BigInt(k),c=q*q-p*p,s=2n*p*q,l=q*q+p*p
  const [dx,dy]=sub(b,a)
  assert.ok(dx || dy,'collapsed chord')
  // Rotate the chord by -/+ half the sweep. Center coordinates
  // have a common positive denominator w, including for major arcs.
  const start=[c*dx+s*dy,c*dy-s*dx],end=[c*dx-s*dy,c*dy+s*dx]
  const center=[s*(a[0]+b[0])-c*dy,s*(a[1]+b[1])+c*dx]
  return {a,b,start,end,center,w:2n*s,c,l}
}

function ring(rows,n) {
  assert.ok(Array.isArray(rows) && rows.length===n,'ring size')
  const points=Array.from(rows,row=>{
    assert.ok(Array.isArray(row) && row.length===3,'arc row')
    const [x,y]=row
    assert.ok(Number.isSafeInteger(x) && Number.isSafeInteger(y),'integer grid')
    return [BigInt(x),BigInt(y)]
  })
  const arcs=points.map((a,i)=>arc(a,points[(i+1)%n],rows[i][2]))
  // Strictly positive curvature and one full turn of the continuous
  // tangent certify convexity without assuming a common outer center.
  let wraps=0
  for (const [i,{start,end}] of arcs.entries()) {
    const next=arcs[(i+1)%n].start
    assert.ok(cross(end,next)===0n && dot(end,next)>0n,'smooth join '+i)
    if (lower(start)===lower(end)?cross(start,end)<0n:lower(start)) wraps++
  }
  assert.equal(wraps,1,'tangent winding')
  return arcs
}

function circle(arcs) {
  const {a,center:[x,y],w}=arcs[0]
  const radius=([u,v])=>[w*u-x,w*v-y]
  const rr=dot(radius(a),radius(a))
  const power=z=>dot(radius(z),radius(z))-rr
  for (const {a,center,w:d} of arcs) {
    assert.ok(center[0]*w===x*d && center[1]*w===y*d,'inner center')
    assert.equal(power(a),0n,'inner radius')
  }
  return {radius,power,w}
}

// For u,t>0 the arc is Z = a + (u*t*start + l*t²*(b-a))/D,
// D = l*(u²+t²) + 2*c*u*t > 0. Since |Z-a|² = l*t²*|b-a|²/D,
// D times the signed power is quadratic A*u² + 2*B*u*t + C*t².
// A zero minimum in the open arc would be an extra tangency.
function staysOnSide({a,b,start,l,c},{radius,power,w},sign) {
  const f=sign*power(a),g=sign*power(b)
  const A=l*f,C=l*g,B=c*f+sign*w*dot(radius(a),start)
  if (A<0n || C<0n) return false
  return B<0n?B*B<A*C:A+B+C>0n
}

function chord(p,x,r) {
  const px=sub(x,p),xr=sub(r,x)
  assert.equal(cross(px,xr),0n,'collinear P-X-R')
  assert.ok(dot(px,xr)>0n,'X strictly between P and R')
  return px
}

function verify({outer,inner}) {
  const first=ring(outer,5),second=ring(inner,7)
  const [P,U,C,R,V]=first,[u,X,v]=second
  assert.deepEqual(U.a,u.a,'shared U')
  assert.deepEqual(V.a,v.a,'shared V')
  const line=chord(P.a,X.a,R.a)
  assert.ok(cross(P.start,line)>0n && cross(R.start,line)<0n,'chord endpoints')
  assert.ok(cross(line,X.start)>0n,'transverse exit at X')
  assert.ok(cross(U.start,u.start)>0n && cross(V.start,v.start)<0n,'crossings at U,V')

  const disk=circle(second)
  assert.ok(disk.power(P.a)<0n && disk.power(C.a)>0n && disk.power(R.a)>0n,'vertex sides')
  for (const [i,edge] of first.entries()) {
    const side=edge===P || edge===V?-1n:1n
    assert.ok(staysOnSide(edge,disk,side),'extra intersection on outer arc '+i)
  }
}

test('every five/seven template closes once with exactly U,V and a transverse chord at X',t=>{
  let count=0
  for (const pair of transversalTemplates(7)) {
    verify(pair)
    count++
  }
  assert.ok(count>0,'missing transversal templates')
  t.diagnostic(count+' templates checked')
})

test('sign reversals and one-ulp bulge damage break every arc, including closing arcs',()=>{
  for (const pair of transversalTemplates(7)) for (const name of ['outer','inner']) {
    const rows=pair[name]
    for (const [i,row] of rows.entries()) {
      const replace=k=>({...pair,[name]:rows.with(i,row.with(2,k))})
      const value=Float64Array.of(row[2])
      const bits=new BigUint64Array(value.buffer)
      bits[0]++
      assert.throws(()=>verify(replace(-row[2])),/positive bulge/)
      assert.throws(()=>verify(replace(value[0])),/smooth join/)
    }
  }
})

test('a smooth closed walk around the same circle twice is not a convex ring',()=>{
  const once=[[-1,0,1],[1,0,1]]
  ring(once,2)
  assert.throws(()=>ring(once.concat(once),4),/tangent winding/)
})

test('shared vertices, grid coordinates and the strict P-X-R order are necessary',()=>{
  const {outer,inner}=transversalTemplates(7).next().value
  const shifted=inner.slice(1).concat(inner.slice(0,1))
  assert.throws(()=>verify({outer,inner:shifted}),/shared U/)
  // A half turn about U preserves the complete inner circle and U alone.
  const [x,y]=inner[0]
  const turned=inner.map(([a,b,k])=>[2*x-a,2*y-b,k])
  assert.throws(()=>verify({outer,inner:turned}),/shared V/)
  const moved=inner.with(1,inner[1].with(0,inner[1][0]+1))
  assert.throws(()=>verify({outer,inner:moved}),/smooth join/)
  const [P,U,,R]=ring(outer,5),[,X]=ring(inner,7)
  assert.throws(()=>chord(P.a,U.a,R.a),/collinear/)
  assert.throws(()=>chord(P.a,R.a,X.a),/strictly between/)
})

test('outside endpoints alone miss an interior crossing pair or a tangency',()=>{
  const disk=circle([arc([-1n,0n],[1n,0n],1)])
  const outside=k=>staysOnSide(arc([-2n,0n],[2n,0n],k),disk,1n)
  assert.equal(outside(0.25),false)
  assert.equal(outside(0.5),false)
  assert.equal(outside(1),true)
})
