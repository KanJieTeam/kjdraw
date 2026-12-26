import assert from 'node:assert/strict'
import test from 'node:test'
import {auditRounding,replayRounding} from './algebraic-audit-round.mjs'

const quarter={center:[0,0,0],radius:1,clockwise:false,startAngle:0,endAngle:Math.PI/2}
const point=(x,y)=>({x:String(x),y:String(y),w:'1',u:'0',v:'0',r:'0'})
const tipPair=(source,start,end)=>({source,start,end,bits:96,startExact:true,endExact:true})

// The nearest double to sqrt(2)-1 is n/d. The next midpoint is 1/(4d)
// higher. At (0,1) the reversed chord (1,-1) times (1+i*n/d)^2
// gives the outgoing tangent (a,-b) after clearing denominators.
const n=3730904090310553n,d=1n<<53n,k=Number(n)/Number(d)
const a=2n*d*d-(d-n)**2n,b=2n*d*d-(d+n)**2n

function checkRadians(radians,cross,dot,exponent) {
  const lo=BigInt(radians.lo),hi=BigInt(radians.hi)
  assert.deepEqual(radians,{lo:String(lo),hi:String(hi),exponent})
  assert.ok(lo>0n && hi>lo && hi-lo<=6n)
  // Both slopes are tiny. For t=cross/dot, t-t^3/3 < atan(t) < t
  // certifies a full tick on either side using integer products only.
  const scale=1n<<BigInt(-exponent)
  assert.ok((lo+1n)*3n*dot**3n <= scale*cross*(3n*dot*dot-cross*cross))
  assert.ok(scale*cross <= (hi-1n)*dot)
}

function check(raw,graph,kind,pair,cross,dot,exponent) {
  const proof=auditRounding(raw,graph)
  assert.deepEqual(proof.topology,{vertices:3,edges:2,halfEdges:4,walks:1,faces:1,components:1})
  const {counts,deflection}=proof.tangents
  assert.equal(counts.incidentPairs,1)
  assert.equal(counts.lost,1)
  assert.equal(counts.sameSupportLost,Number(kind==='same'))
  assert.ok(deflection?.[kind],`missing ${kind} deflection`)
  const {radians}=deflection[kind]
  assert.deepEqual(deflection,{same:null,external:null,
    [kind]:{pair,cross:String(cross),dot:String(dot),radians}})
  checkRadians(radians,cross,dot,exponent)

  assert.deepEqual(replayRounding(raw,graph,JSON.parse(JSON.stringify(proof))),proof)
  const shift=x=>String(BigInt(x)+8n)
  for (const change of [{pair:[0,pair[1]]},{cross:String(cross+1n)},{dot:String(-dot)},
    {radians:{lo:shift(radians.lo),hi:shift(radians.hi),exponent}}]) {
    const bad=structuredClone(proof)
    Object.assign(bad.tangents.deflection[kind],change)
    assert.throws(()=>replayRounding(raw,graph,bad),`accepted forged ${kind} ${Object.keys(change)[0]}`)
  }
  return proof.projection
}

for (const x of [-1,1]) test(`unit quarter arc loses its endpoint tangency to (${x},1)`,()=>{
  // h1 points east and h2 points along (x,0). Aligning the original
  // senses must give the same small angle for either tangent segment.
  assert.ok(b>0n && (4n*(d+n)+1n)**2n>32n*d*d)
  const raw=[quarter,[0,1,0,x,1]]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,
    sources:[quarter,{start:[0,1,0],end:[x,1,0],bulge:0}],
    points:[point(1,0),point(0,1),point(x,1)],angleBounds:[tipPair(0,0,1)],
    edges:[{from:0,to:1,uses:[{source:0,half:1,reverse:false}]},
      {from:1,to:2,uses:[{source:1,reverse:false}]}],
    walks:[[0,2,3,1]],faces:[{shell:null,holes:[0]}]}
  const projection=check(raw,graph,'external',[1,2],b,a,-124)
  assert.deepEqual(projection,{points:[[1,0],[0,1],[x,1]],bulges:[k,0]})
})

test('two quarter arcs from distinct sources on one circle double the deflection',()=>{
  // Store the second edge backwards. At the top h1 and h3 become
  // (a,-b) and (-a,-b). After alignment divide both products by 2
  // since a and b are odd and coprime.
  const raw=[quarter,{...quarter,startAngle:Math.PI/2,endAngle:Math.PI}]
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources:raw,
    points:[point(1,0),point(0,1),point(-1,0)],angleBounds:[tipPair(0,0,1),tipPair(1,1,2)],
    edges:[{from:0,to:1,uses:[{source:0,half:1,reverse:false}]},
      {from:2,to:1,uses:[{source:1,half:1,reverse:true}]}],
    walks:[[0,3,2,1]],faces:[{shell:null,holes:[0]}]}
  const projection=check(raw,graph,'same',[1,3],a*b,(a*a-b*b)/2n,-123)
  assert.deepEqual(projection,{points:[[1,0],[0,1],[-1,0]],bulges:[k,-k]})
})
