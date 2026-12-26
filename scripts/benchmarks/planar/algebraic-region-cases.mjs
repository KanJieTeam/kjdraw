// Node 22. Pure source fixtures and independent cell counts.
// The two operands are regularized regions. Isolated shared points do
// not connect their open interiors. A seam between filled cells vanishes.
import assert from 'node:assert/strict'

const reverse=p=>p.map((_,i)=>{
  const j=(p.length-i)%p.length
  return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
})
const directed=(ring,s)=>s<0?reverse(ring):ring
const disk=(x,y,r,v=false)=>v?[[x,y-r,1],[x,y+r,1]]:[[x-r,y,1],[x+r,y,1]]
const box=(a,b,c,d)=>[[a,b,0],[c,b,0],[c,d,0],[a,d,0]]
const region=(fillRule,...contours)=>({fillRule,contours})
const eo=(...rings)=>region('evenodd',...rings)
const nz=(...rings)=>region('nonzero',...rings)
const inside=(rule,w)=>rule==='evenodd'?Math.abs(w)%2===1:w!==0
const apply=(op,a,b)=>op==='union'?a||b:op==='intersection'?a&&b:op==='difference'?a&&!b:a!==b
// A five-entry table means union, intersection, A-B, B-A, XOR.
// Each entry is either the number of outer loops or [outer, hole].
const table=(u,i,d,r,x)=>(op,swap)=>{
  const item=op==='union'?u:op==='intersection'?i:op==='xor'?x:swap?r:d
  return Array.isArray(item)?item.slice():[item,0]
}
// Count rising edges along a line, or around a cyclic fan of sectors.
function runs(bits,cyclic=false){
  if(cyclic&&bits.every(Boolean))return 1
  return bits.filter((on,i)=>on&&!(i?bits[i-1]:cyclic&&bits.at(-1))).length
}
function masks(name,A,B,a,b,cyclic=false){
  assert.equal(a.length,b.length)
  return {name,A,B,counts:(op,swap)=>{
    const bits=a.map((w,i)=>{
      const x=inside(A.fillRule,w), y=inside(B.fillRule,b[i])
      return swap?apply(op,y,x):apply(op,x,y)
    })
    return [runs(bits,cyclic),0]
  }}
}
// Each radial boundary changes a signed winding by a known integer.
// Entering a filled layer makes an exterior, leaving it makes a hole.
function layers(name,rules,weights,radii,rect=false){
  const curves=weights.map((row,j)=>region(rules[j],...row.flatMap((w,i)=>
    Array.from({length:Math.abs(w)},(_,k)=>{
      const r=radii[i]
      const p=rect?box(-r,-r,r,r):disk(0,0,r,(j+k)%2!==0)
      return directed(p,w)
    }))))
  return {name,A:curves[0],B:curves[1],counts:(op,swap)=>{
    const winding=[0,0],result=[0,0]
    let last=false
    for(let i=0;i<radii.length;i++){
      const [a,b]=weights.map((w,j)=>inside(rules[j],winding[j]+=w[i]))
      const next=swap?apply(op,b,a):apply(op,a,b)
      if(next!==last)result[next?0:1]++
      last=next
    }
    return result
  }}
}
// Connect separate closed walks by exactly retraced straight bridges.
// Their contributions to winding cancel even where the bridge overlaps a side.
function link(first,second){
  return [...first,[...first[0].slice(0,2),0],...second,[...second[0].slice(0,2),0]]
}
function* fixtures(){
  const square=box(-5,-5,5,5)
  yield {name:'empty',A:eo(),B:nz(),counts:table(0,0,0,0,0)}
  yield {name:'empty-annulus',A:nz(),B:eo(disk(0,0,4),disk(0,0,2)),counts:table([1,1],0,0,[1,1],[1,1])}
  yield {name:'empty-retraced',A:nz(square,reverse(square)),B:eo(),counts:table(0,0,0,0,0)}
  for(const rect of [false,true]){
    const id=rect?'square':'disk'
    yield layers(id+'-repeat',['evenodd','nonzero'],[[2,-1,1,0,-2],[1,-1,2,-1,-1]],[12,10,8,5,2],rect)
    yield layers(id+'-nested',['nonzero','evenodd'],[[1,1,-1,-1,1],[0,-1,2,1,-1]],[11,9,7,3,1],rect)
    yield layers(id+'-narrow',['nonzero','nonzero'],[[1,-1,0,1,-1],[0,1,-1,0,1]],[9,9-2**-24,6,3,3-2**-24],rect)
  }

  // Interval coordinates on the common y-band [-2,2]. The two input
  // walks have partially shared sides, repeated direction and backtracking.
  const P=box(-6,-2,1,2),Q=box(-2,-2,4,2),R=box(0,-2,6,2)
  // Slabs: (-6,-2),(-2,0),(0,1),(1,4),(4,6).
  for(const rule of ['evenodd','nonzero']){
    yield masks('linked-bars-'+rule,region(rule,link(P,Q)),nz(R,reverse(Q)),
      [1,2,2,1,0],[0,-1,0,0,1])
    yield masks('repeated-bars-'+rule,region(rule,P,P,reverse(Q)),eo(link(Q,R)),
      [2,1,1,-1,0],[0,1,2,2,1])
  }

  // Two crossing disks centered at x = +/-3 have their exact common chord at x=0.
  // Three atoms, left-only, lens and right-only, have linear adjacency.
  const L=disk(-3,0,5),D=disk(3,0,5)
  yield masks('cross-disks-link',eo(link(L,D)),nz(D),[1,2,1],[0,1,1])
  yield masks('cross-disks-cancel',nz(L,reverse(D)),eo(L,D,D),[1,0,-1],[1,1,0])
  yield masks('cross-disks-winding',nz(link(L,D),reverse(L)),nz(L,D),[0,1,1],[1,2,1])

  // Two self-crossing bow ties partition a square along both diagonals.
  const bow=[[-4,-4,0],[4,4,0],[-4,4,0],[4,-4,0]]
  yield {name:'opposite-bowties',A:eo(bow),B:nz(bow.map(([x,y,k])=>[-y,x,k])),counts:table(1,0,2,2,1)}
  // A repeated vertex is the only point joining two oppositely wound disks.
  const eight=[[0,0,1],[-4,0,1],[0,0,-1],[4,0,-1]]
  yield {name:'tangent-eight',A:nz(eight),B:eo(disk(-2,0,2,true)),counts:table(2,1,1,0,1)}
  // A spur retraced in reverse has zero winding. It passes through a
  // disjoint disk, or follows part of its circle exactly.
  for(const k of [0,.5,1]){
    const spur=[[0,0,0],[4,0,0],[4,4,k],[8,4,-k],[4,4,0],[0,4,0]]
    const other=k===1?disk(6,4,2,true):disk(6,4-2*k,1)
    yield {name:'spur-'+k,A:nz(spur),B:eo(other),counts:table(2,0,1,1,2)}
  }

  // Eight disjoint angular sectors. Their outer arcs bend away from
  // the hub. A radial side is shared by exactly the adjacent sectors.
  const spoke=[[5,0],[3,4],[0,5],[-3,4],[-5,0],[-3,-4],[0,-5],[3,-4]]
  const sector=i=>[[0,0,0],[...spoke[i],.125],[...spoke[(i+1)%8],0]]
  const fan=(row,rule,single)=>{
    const rings=row.flatMap((w,i)=>Array.from({length:Math.abs(w)},()=>directed(sector(i),w)))
    return single?region(rule,rings.flat()):region(rule,...rings)
  }
  const weights=[
    [[1,0,1,0,1,0,1,0],[0,1,0,1,0,1,0,1]],
    [[2,0,-1,0,1,1,0,-2],[-1,2,-1,0,1,0,1,1]],
    [[1,1,-1,-1,0,0,0,1],[1,0,1,1,-2,1,0,0]]
  ]
  for(const [j,[a,b]] of weights.entries()){
    for(const rule of ['evenodd','nonzero']){
      yield masks('hub-'+j+'-'+rule,fan(a,rule,true),fan(b,'nonzero',false),a,b,true)
    }
  }

  // Exact contact with all four sides, a gap or a positive overrun.
  // The central disk of the annulus survives as a separate island.
  for(const delta of [-(2**-24),0,2**-24]){
    const annulus=eo(disk(0,0,5+delta),disk(0,0,1,true))
    yield {name:'four-side-'+delta,A:nz(square),B:annulus,
      counts:delta<0?table(1,[1,1],[2,1],0,[2,1]):table(1,[1,1],5,delta>0?4:0,delta>0?9:5)}
    // Four disjoint satellites at the cardinal directions.
    const satellites=d=>nz(...[[d,0],[0,d],[-d,0],[0,-d]].map(([x,y],i)=>disk(x,y,2,!!(i%2))))
    const core=nz(disk(0,0,10))
    yield {name:'four-external-'+delta,A:core,B:satellites(12+delta),
      counts:delta<0?table(1,4,1,4,5):table(5,0,1,4,5)}
    yield {name:'four-internal-'+delta,A:core,B:satellites(8+delta),
      counts:delta>0?table(1,4,1,4,5):table(1,4,[1,4],0,[1,4])}
  }
}

export function* algebraicRegionCases(){
  const frames=[[1,0,0,1],[0,1,0,-1],[3,4,99000000,1]]
  for(const {name,A,B,counts} of fixtures())for(const [i,[u,v,o,sign]] of frames.entries()){
    const transform=({fillRule,contours},side)=>{
      const parts=contours.map((p,j)=>{
        const q=p.map(([x,y,k])=>{
          const a=u*x-v*y,b=sign*(v*x+u*y)
          assert.ok(o+a-o===a && -o+b+o===b)
          return [o+a,-o+b,sign*k]
        })
        const shift=(i*3+j*7+side)%q.length
        const r=q.slice(shift).concat(q.slice(0,shift))
        assert.ok(r.every(([x,y],j)=>x!==r[(j+1)%r.length][0]||y!==r[(j+1)%r.length][1]))
        return i===side+1?reverse(r):r
      })
      if(i)parts.reverse()
      return {fillRule,contours:parts}
    }
    const a=transform(A,0),b=transform(B,1)
    for(const operation of ['union','intersection','difference','xor'])for(const swap of [false,true]){
      const id=[name,i,swap?'ba':'ab',operation].join('/')
      yield {id,request:{operation,operands:swap?[b,a]:[a,b]},expected:counts(operation,swap)}
    }
  }
}

// Fixed-seed walks with unconstrained winding. The same nodes may be
// revisited in one walk, or shared by unrelated arcs and long chords.
export function* crossingWalks() {
  let seed=0x4f5e8627
  const draw=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0; return (seed>>>8)%n}
  const bulges=[-4,-1.5,-1,-.5,-.125,0,0,0,.125,.5,1,1.5,4]
  const operations=['union','intersection','difference','xor']
  for(let i=0;i<192;i++){
    const origin=i%3===0 ? 99_000_000 : 0
    const walk=()=>{
      const vertices=[], n=2+draw(5)
      while(vertices.length<n) {
        const x=origin+draw(5), y=draw(5)-origin
        if([vertices[0],vertices.at(-1)].some(p=>p && p[0]===x && p[1]===y))continue
        vertices.push([x,y,bulges[draw(bulges.length)]])
      }
      return vertices
    }
    const operands=Array.from({length:2},()=>({
      fillRule:draw(2)?'nonzero':'evenodd',contours:[walk()],
    }))
    if(i%4===0) operands[0].contours.push(walk())
    if(i%7===0) operands[1].contours.push(operands[0].contours[0])
    yield {id:'walk/'+i,request:{operation:operations[i%4],operands}}
  }
}
