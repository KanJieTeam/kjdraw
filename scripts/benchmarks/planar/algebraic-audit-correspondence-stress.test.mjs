import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {verifyCorrespondence} from './algebraic-audit-correspondence-proof.mjs'

const point=(x,y,w=1n)=>({x:String(x),y:String(y),w:String(w),u:'0',v:'0',r:'0'})
const backward=path=>path.map(h=>h^1).reverse()

function control(raw,graph,expected,uses,options) {
  const evidence=auditNetwork(raw,graph,options)
  assert.equal(evidence.uses,uses)
  const {routes,vertices,edges,upper}=evidence.correspondence
  assert.equal(routes.length,expected.routes.length)
  for (const [i,route] of expected.routes.entries()) {
    assert.equal(routes[i].path.length,route.path.length)
    assert.deepEqual(routes[i],route,'route for source '+route.source)
  }
  assert.deepEqual(vertices,expected.vertices)
  assert.deepEqual(edges,expected.edges)
  assert.deepEqual(upper,expected.upper)
  verifyCorrespondence(raw,graph,evidence)
  // Keep the accepted input, graph and all other proofs unchanged.
  return (label,damage)=>{
    const correspondence=structuredClone(evidence.correspondence)
    damage(correspondence)
    assert.throws(()=>verifyCorrespondence(raw,graph,{...evidence,correspondence}),Error,label)
  }
}

function swap(rows,i) {
  const next=rows[i+1]
  rows[i+1]=rows[i]
  rows[i]=next
}

// Counterclockwise slots 0..n go from right through n close tips to left.
// Slot n+1 is the entire lower half. Arc i omits exactly slot i, so the
// two ends at each interior vertex belong to consecutive, opposite arcs.
function ring(n,exponent,relabel=false) {
  const left=n+1,size=n+2,radius=5*2**exponent
  const id=k=>relabel?left-k:k
  const edge=k=>relabel?(k%2)*Math.ceil(size/2)+Math.floor(k/2):k
  const flip=k=>relabel && k%3!==1
  const rim=Array.from({length:size},(_,k)=>2*edge(k)+Number(flip(k)))
  const points=[],edges=[],raw=[],angleBounds=[],routes=[]
  points[id(0)]=point(5,0)
  points[id(left)]=point(-5,0)
  // Both the requested direction and the proxy 2 atan(k/q) are
  // within 2^-390 radians of zero, even at the finest 384-bit bound.
  const q=1n<<400n
  for (let k=1;k<=n;k++) {
    const m=BigInt(k)
    points[id(k)]=point(5n*(q*q-m*m),10n*m*q,q*q+m*m)
  }
  const angle=k=>k===left?Math.PI:k*2**-400
  const bits=[384,96,192,192]
  const arcs=Array.from({length:n+1},(_,gap)=>({gap,clockwise:gap%2===0}))
  // Only the full circles have no gap. Both start at the left seam.
  const spans=[{clockwise:false},...arcs,{clockwise:true}]
  if (relabel) spans.reverse()
  for (const [source,{gap,clockwise}] of spans.entries()) {
    const row={center:[0,0,0],radius,clockwise}
    let path
    if (gap===undefined) path=[rim[left],...rim.slice(0,left)]
    else {
      const [a,b]=clockwise?[gap,gap+1]:[gap+1,gap]
      row.startAngle=angle(a)
      row.endAngle=angle(b)
      angleBounds.push({source,start:id(a),end:id(b),bits:bits[gap%4],
        startExact:a===0 || a===left,endExact:b===0 || b===left})
      path=rim.slice(gap+1).concat(rim.slice(0,gap))
    }
    raw.push(row)
    routes.push({source,path:clockwise?backward(path):path})
  }
  for (let k=0;k<size;k++) {
    const a=id(k),b=id((k+1)%size),uses=[]
    for (const [source,{gap,clockwise}] of spans.entries()) {
      if (gap===k) continue
      uses.push({source,half:Number((k!==left)!==clockwise),reverse:flip(k)!==clockwise})
    }
    if (relabel) uses.reverse()
    edges[edge(k)]={from:flip(k)?b:a,to:flip(k)?a:b,uses}
  }
  const graph={schema:'kjdraw.algebraic-network.v1',exponent,sources:structuredClone(raw),
    points,angleBounds,edges,walks:[rim,backward(rim)],
    faces:[{shell:null,holes:[1]},{shell:0,holes:[]}]}

  // At odd k both references are ends, at even k both are starts.
  // For k%4 = 0,1,2,3 the winning gap is k, k-1, k, or a tie.
  // Reversing the source order changes the tie winner from k-1 to k.
  const tip=(i,k)=>2*(relabel?n-i:i)+k%2
  const offset=[0,-1,0,relabel?0:-1]
  const best=k=>tip(k+offset[k%4],k)
  const precision=k=>k%4<2?384:192
  const vertices=[],moving=[]
  for (let k=1;k<=n;k++) vertices.push({id:id(k),tip:best(k)})
  for (let k=0;k<=n;k++) {
    const ends=[k,k+1].filter(j=>j!==0 && j!==left)
    ends.sort((a,b)=>precision(a)-precision(b) || best(a)-best(b))
    moving.push({edge:edge(k),tip:best(ends[0])})
  }
  vertices.sort((a,b)=>a.id-b.id)
  moving.sort((a,b)=>a.edge-b.edge)
  const upper={mantissa:'5',exponent:exponent+3-192}
  const reject=control(raw,graph,{routes,vertices,edges:moving,upper},2*size+(n+1)**2)
  return {reject,id,edge,tip,best}
}

test('dense major arcs preserve ordered routes and shared tips under reversal and relabelling',()=>{
  const n=192
  ring(n,-1074)
  const {reject}=ring(n,-1074,true)
  const i=Math.floor(3*n/4)
  reject('transposed interior steps',c=>swap(c.routes[i].path,i))
  reject('missing interior step',c=>c.routes[i].path.splice(i,1))
  reject('connected full circle rotated to the right seam',c=>{
    const path=c.routes.at(-1).path
    path.push(path.shift())
  })
})

test('large-radius ring rejects missing, permuted and noncanonical witnesses',()=>{
  // Start a full precision cycle about three quarters along the chain.
  const n=96,i=4*Math.floor(3*n/16)
  const {reject,id,edge,tip,best}=ring(n,27,true)
  reject('transposed shared tips',c=>swap(c.vertices,i))
  reject('missing shared tip',c=>c.vertices.splice(i,1))
  reject('transposed moving edges',c=>swap(c.edges,i))
  reject('missing moving edge',c=>c.edges.splice(i,1))
  for (const k of [i+2,i+3]) {
    reject('weaker or later proof of endpoint '+k,c=>{
      c.vertices.find(v=>v.id===id(k)).tip=tip(k-1,k)
    })
  }
  // At i+1 the second endpoint is looser. At i+2 it wins the tie
  // because its source was numbered first in the reversed input.
  for (const k of [i+1,i+2]) {
    reject('wrong incident tip for edge '+k,c=>{
      c.edges.find(e=>e.edge===edge(k)).tip=best(k)
    })
  }
  reject('using the unmerged 96-bit maximum',c=>c.upper.exponent+=96)
})

// Each interval [i,i+n] is traversed in both directions. All n pairs
// cross the middle atom. A discarded zero chord leaves a source ID gap.
function overlaps(n) {
  const points=Array.from({length:2*n},(_,i)=>point(i,0))
  const edges=points.slice(1).map((_,i)=>({
    from:i+i%2,to:i+1-i%2,uses:[],
  }))
  const forward=edges.map((_,i)=>2*i+i%2)
  const raw=[],routes=[]
  for (let i=0;i<n;i++) {
    if (i===Math.floor(n/2)) raw.push([i,0,0,i,0])
    const path=forward.slice(i,i+n)
    for (const reverse of [false,true]) {
      const source=raw.length
      raw.push(reverse?[i+n,0,0,i,0]:[i,0,0,i+n,0])
      routes.push({source,path:reverse?backward(path):path})
      for (let j=i;j<i+n;j++) edges[j].uses.push({source,reverse:reverse!==(j%2===1)})
    }
  }
  const sources=raw.map(([a,,,b])=>({start:[a,0,0],end:[b,0,0],bulge:0}))
  const graph={schema:'kjdraw.algebraic-network.v1',exponent:0,sources,points,edges,
    walks:[forward.concat(backward(forward))],faces:[{shell:null,holes:[0]}]}
  const expected={routes,vertices:[],edges:[],upper:{mantissa:'0',exponent:0}}
  return control(raw,graph,expected,2*n*n,{closed:true})
}

test('opposite overlapping lines retain all 96,800 steps across a skipped source',()=>{
  const n=220,reject=overlaps(n),j=Math.floor(3*n/4),i=2*j
  reject('transposed opposite routes',c=>swap(c.routes,i))
  reject('missing reverse route',c=>c.routes.splice(i+1,1))
  reject('transposed reverse steps',c=>swap(c.routes[i+1].path,j))
  reject('missing reverse step',c=>c.routes[i+1].path.splice(j,1))
})
