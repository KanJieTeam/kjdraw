import assert from 'node:assert/strict'
import test from 'node:test'
import {auditRounding} from './algebraic-audit-round.mjs'
import {solveBulge} from './algebraic-audit-repair-bulge.mjs'
import {verifyBulge} from './algebraic-audit-repair-bulge-proof.mjs'

const quarter={center:[0,0,0],radius:1,clockwise:false,startAngle:0,endAngle:Math.PI/2}
const point=(x,y)=>({x:String(x),y:String(y),w:'1',u:'0',v:'0',r:'0'})
const tips=(source,start,end)=>({source,start,end,bits:96,startExact:true,endExact:true})
const segment=([x,y,bulge,u,v])=>({start:[x,y,0],end:[u,v,0],bulge})
// Nearest binary64 to sqrt(2)-1, common to every quarter in these drawings.
const n=3730904090310553n,d=1n<<53n,k=Number(n)/Number(d)

function chain(exponent,sources,points,angleBounds,uses) {
  return {schema:'kjdraw.algebraic-network.v1',exponent,sources,points,angleBounds,
    edges:uses.map((use,source)=>({from:source,to:source+1,uses:[{source,reverse:false,...use}]})),
    walks:[[0,2,3,1]],faces:[{shell:null,holes:[0]}]}
}

// The common vertex emits h1 (reverse of edge 0) and h2 (forward on
// edge 1). Keep h2 fixed and preserve the original relative sense.
function repair(raw,graph,expected,sense,kind,answer) {
  const {projection,tangents}=auditRounding(raw,graph)
  assert.deepEqual(projection,expected)
  const {counts,labels,deflection}=tangents
  assert.equal(counts.incidentPairs,1)
  assert.equal(counts.lost,1)
  assert.deepEqual(deflection[kind].pair,[1,2])
  assert.equal(labels.before[1],sense*labels.before[2])
  assert.notEqual(Math.abs(labels.after[1]),Math.abs(labels.after[2]))

  // All projected vertices lie on the drawing grid. The fixed bulge
  // is 0, n/d or 1, so multiplying its tangent by d² is exact.
  const {points,bulges}=projection, [x,y]=points[1],unit=2**graph.exponent
  const vector=([u,v])=>({x:BigInt((u-x)/unit),y:BigInt((v-y)/unit)})
  const chord=vector(points[0]),turn=-Math.sign(bulges[0])
  const {x:dx,y:dy}=vector(points[2]),p=BigInt(bulges[1]*Number(d))
  const a=d*d-p*p,b=2n*p*d
  const target={x:BigInt(sense)*(a*dx+b*dy),y:BigInt(sense)*(a*dy-b*dx)}
  const proof=solveBulge(chord,target,turn)
  assert.deepEqual(proof,answer)
  verifyBulge(chord,target,turn,JSON.parse(JSON.stringify(proof)))
  // The unmodified quarter has the correct sign but misses the target.
  assert.throws(()=>verifyBulge(chord,target,turn,{kind:'exact',
    numerator:String(BigInt(turn)*n),denominator:String(d),value:-bulges[0]}))
  return {projection,proof}
}

for (const x of [-1,1]) test(`quarter touching a line to (${x},1) has no rational repair`,()=>{
  // Both line senses require h1 to point east. For chord (1,-1)
  // the vertical component vanishes at k²-2k-1=0, giving 1-sqrt(2).
  const line=[0,1,0,x,1]
  const graph=chain(0,[quarter,segment(line)],[point(1,0),point(0,1),point(x,1)],
    [tips(0,0,1)],[{half:1},{}])
  repair([quarter,line],graph,{points:[[1,0],[0,1],[x,1]],bulges:[k,0]},
    x,'external',{kind:'irrational'})
})

test('fixing the rounded neighbor of a quarter allows only a non-dyadic repair',()=>{
  const raw=[quarter,{...quarter,startAngle:Math.PI/2,endAngle:Math.PI}]
  const graph=chain(0,raw,[point(1,0),point(0,1),point(-1,0)],
    [tips(0,0,1),tips(1,1,2)],[{half:1},{half:1}])
  // The aligned chords differ by pi/2. The required magnitude is
  // tan(pi/4 - atan(n/d)) = (d-n)/(d+n). Both terms are odd and
  // coprime since any common divisor divides 2d, a power of two.
  repair(raw,graph,{points:[[1,0],[0,1],[-1,0]],bulges:[k,k]},-1,'same',
    {kind:'non-dyadic',numerator:String(n-d),denominator:String(d+n)})
})

test('a quarter against a semicircle recovers tangency at the fixed projected vertex',()=>{
  // In local units the centers are 0 and 8, with radii 3 and 5.
  // The x spacing is four units, so the shared tip 3 rounds to 4
  // and the far tip 13 rounds to 12. The semicircle still leaves south.
  const x=2**28,unit=2**-26,X=BigInt(x/unit)
  const raw=[{...quarter,center:[x,0,0],radius:3*unit},
    {center:[x+8*unit,0,0],radius:5*unit,clockwise:false,startAngle:Math.PI,endAngle:0}]
  const graph=chain(-26,raw,[point(X,3),point(X+3n,0),point(X+13n,0)],
    [tips(0,1,0),tips(1,1,2)],[{half:1,reverse:true},{half:0}])
  // At k=1/2 the outgoing chord (-4,3) gives 4T = 3D - 4JD = (0,25).
  const {projection,proof}=repair(raw,graph,{
    points:[[x,3*unit],[x+4*unit,0],[x+12*unit,0]],bulges:[-k,1]},
    -1,'external',{kind:'exact',numerator:'1',denominator:'2',value:0.5})

  // Store h1 backwards again. Audit this new drawing with the same
  // projected vertices and the original projected second arc.
  const [a,b,c]=projection.points
  const fixed=[[...a,-proof.value,...b],[...b,projection.bulges[1],...c]]
  const repaired=chain(-26,fixed.map(segment),[point(X,3),point(X+4n,0),point(X+12n,0)],[],[{},{}])
  const {projection:after,tangents}=auditRounding(fixed,repaired)
  assert.deepEqual(after,{points:projection.points,bulges:[-0.5,1]})
  assert.equal(tangents.counts.lost,0)
  assert.equal(tangents.labels.before[1],-tangents.labels.before[2])
  assert.equal(tangents.labels.after[1],-tangents.labels.after[2])
})
