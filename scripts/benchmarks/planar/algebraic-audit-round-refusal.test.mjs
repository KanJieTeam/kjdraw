import assert from 'node:assert/strict'
import test from 'node:test'
import {auditRoundingRefusal,verifyRoundingRefusal} from './algebraic-audit-round.mjs'

const point=(x,y)=>({x:String(x),y:String(y),u:'0',v:'0',r:'0',w:'1'})
const edge=(from,to,source)=>({from,to,uses:[{source,reverse:false}]})
const segment=([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge})
const schema='kjdraw.algebraic-network.v1'

function refusal({raw,graph}) {
  const result=auditRoundingRefusal(raw,graph)
  const proof=JSON.parse(JSON.stringify(result))
  assert.deepEqual(proof,result)
  verifyRoundingRefusal(raw,graph,proof)
  // Removing a face owner changes none of the local data in the proof.
  const broken=structuredClone(graph)
  broken.faces[0].holes.pop()
  assert.throws(()=>verifyRoundingRefusal(raw,broken,proof))
  function reject(field,edit) {
    const copy=structuredClone(proof)
    edit(copy)
    assert.throws(()=>verifyRoundingRefusal(raw,graph,copy),field)
  }
  return {proof,reject}
}

// One unit here is a quarter of the spacing at 1.5. Both diameter
// endpoints at offsets +/-6 tie to the even offsets +/-8. A separate
// segment has exactly representable endpoints and misses the radius-6 disk.
const unit=2**-54,origin=3n<<53n
const X=i=>1.5+i*unit
function diskAndLine(x,y,u,v) {
  const disk={center:[1.5,0,0],radius:6*unit,clockwise:false}
  const line=[X(x),y*unit,0,X(u),v*unit]
  const arc=half=>({from:half,to:1-half,uses:[{source:0,half,reverse:false}]})
  const graph={schema,exponent:-54,sources:[structuredClone(disk),segment(line)],
    points:[point(origin-6n,0),point(origin+6n,0),point(origin+BigInt(x),y),point(origin+BigInt(u),v)],
    edges:[arc(0),arc(1),edge(2,3,1)],walks:[[0,2],[1,3],[4,5]],
    faces:[{shell:null,holes:[1,2]},{shell:0,holes:[]}]}
  return {raw:[disk,line],graph}
}

test('a diameter tie merges vertices of two distinct components',()=>{
  const {proof,reject}=refusal(diskAndLine(8,0,12,0))
  assert.deepEqual({...proof,vertices:[...proof.vertices].sort()},
    {reason:'rounded vertex collision',vertices:[1,2],point:[X(8),0]})
  reject('different vertex',p=>p.vertices[0]=0)
  reject('same vertex twice',p=>p.vertices[1]=p.vertices[0])
  reject('odd neighbor',p=>p.point[0]=X(4))
  reject('wrong ordinate',p=>p.point[1]=Number.MIN_VALUE)
  reject('wrong reason',p=>p.reason='rounded non-vertex contact')
})

// The upper unit semicircle meets the short horizontal at
// (sqrt(D^2-j^2), j) in units of 1/D. Store the small arc second.
function cut(j) {
  const D=1n<<1074n,h=Number(j)*Number.MIN_VALUE
  const raw=[[1,0,1,-1,0],[0,h,0,2,h]]
  const hit={...point(0,j),u:'1',r:String(D*D-j*j)}
  const graph={schema,exponent:-1074,sources:raw.map(segment),
    points:[point(D,0),point(-D,0),point(0,j),point(2n*D,j),hit],
    edges:[edge(4,1,0),edge(0,4,0),edge(2,4,1),edge(4,3,1)],
    walks:[[4,0,1,6,7,3,2,5]],faces:[{shell:null,holes:[0]}]}
  return {raw,graph}
}

test('only the short arc below the zero rounding midpoint underflows',()=>{
  const {proof,reject}=refusal(cut(1n))
  assert.deepEqual(proof,{reason:'bulge underflow',edge:1})
  reject('long arc',p=>p.edge=0)
  reject('straight edge',p=>p.edge=2)
  reject('opposite range',p=>p.reason='bulge overflow')
  // sin(4 atan b) = 4b(1-b^2)/(1+b^2)^2 at b=1/(2D) lies
  // strictly between 1/D and 2/D, so the next cut rounds away from zero.
  const {raw,graph}=cut(2n)
  assert.throws(()=>verifyRoundingRefusal(raw,graph,proof),/unproved bulge refusal/)
})

// Translate the submitted root back to local units, allowing a different
// grid and denominator. A secant can encode even a rational hit as a surd.
const integers=['x','y','u','v','r','w']
function localPoint(p) {
  assert.deepEqual(Object.keys(p).sort(),[...integers,'exponent'].sort())
  for (const key of integers) assert.match(p[key],/^-?\d+$/)
  assert.ok(Number.isInteger(p.exponent))
  const shift=p.exponent+54,scale=1n<<BigInt(Math.max(0,shift))
  const w=BigInt(p.w)<<BigInt(Math.max(0,-shift)),r=BigInt(p.r)
  assert.ok(w>0n && r>=0n)
  const x=BigInt(p.x)*scale-origin*w,y=BigInt(p.y)*scale
  const u=BigInt(p.u)*scale,v=BigInt(p.v)*scale
  function rational(a,b,expected) {
    const delta=expected*w-a
    assert.equal(delta*delta,b*b*r)
    assert.ok(delta*b>=0n)
  }
  return {x,u,r,w,atX:t=>rational(x,u,t),atY:t=>rational(y,v,t)}
}

function contact(input,{kind,arcInside,lineInside,fixed}) {
  const {proof,reject}=refusal(input)
  const {edges,atoms,interior}=proof
  assert.equal(proof.reason,'rounded non-vertex contact')
  assert.equal(edges.length,2)
  const line=edges.indexOf(2),arc=1-line
  assert.ok(line>=0)
  // Either half can witness a seam hit. Only the upper half reaches y>0.
  assert.ok(edges[arc]===1 || !arcInside && edges[arc]===0)
  const rounded=[[X(-8),0,1,X(8),0],[X(8),0,1,X(-8),0],input.raw[1]]
  assert.deepEqual(atoms,edges.map(i=>rounded[i]))
  assert.deepEqual(interior,edges.map(i=>i===2?lineInside:arcInside))
  assert.equal(proof.kind,kind)
  assert.equal(proof.fixed,fixed)
  reject('fixed',p=>p.fixed=!fixed)
  reject('kind',p=>p.kind=kind==='crossing'?'tangent':'crossing')
  reject('arc interior',p=>p.interior[arc]=!arcInside)
  reject('line interior',p=>p.interior[line]=!lineInside)
  reject('edge association',p=>p.edges.reverse())
  return {hit:localPoint(proof.point),reject,arc,line}
}

test('a rounded arc endpoint strictly inside a line is fixed',()=>{
  // 3x-2y=24 stays outside radius 6. At radius 8 the second
  // intersection has x=40/13, outside the segment [4,12].
  const {hit,reject,arc}=contact(diskAndLine(4,-6,12,6),
    {kind:'crossing',arcInside:false,lineInside:true,fixed:true})
  hit.atX(8n)
  hit.atY(0n)
  // This change preserves the endpoint crossing but leaves the bulge cell.
  reject('adjacent bulge',p=>p.atoms[arc][2]=1+Number.EPSILON)
})

test('a line endpoint tangent to the arc interior is not fixed',()=>{
  const {hit}=contact(diskAndLine(0,8,4,8),
    {kind:'tangent',arcInside:true,lineInside:false,fixed:false})
  hit.atX(0n)
  hit.atY(8n)
})

test('an interior crossing selects the positive root and binds every coordinate field',()=>{
  const input=diskAndLine(0,7,4,7)
  const {hit,reject,line}=contact(input,
    {kind:'crossing',arcInside:true,lineInside:true,fixed:false})
  // x^2 + 7^2 = 8^2 and 0 < x < 4.
  const {x,u,r,w}=hit
  hit.atY(7n)
  assert.equal(x,0n)
  assert.ok(u>0n)
  assert.equal(u*u*r,15n*w*w)
  // Supply the same crossing by hand on a grid twice as fine as the graph.
  verifyRoundingRefusal(input.raw,input.graph,{
    reason:'rounded non-vertex contact',edges:[2,1],
    atoms:[input.raw[1],[X(8),0,1,X(-8),0]],
    point:{...point(2n*origin,14),u:'2',r:'15',exponent:-55},
    interior:[true,true],kind:'crossing',fixed:false,
  })
  for (const key of integers)
    reject(key,p=>p.point[key]=String(BigInt(p.point[key])+1n))
  reject('exponent',p=>p.point.exponent++)
  reject('other support root outside the segment',p=>p.point.u=String(-BigInt(p.point.u)))
  // Extending the segment keeps the same local intersection.
  reject('wrong endpoint rounding',p=>p.atoms[line][3]=X(8))
})
