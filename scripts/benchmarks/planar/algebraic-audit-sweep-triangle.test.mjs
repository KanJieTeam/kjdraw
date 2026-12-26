import assert from 'node:assert/strict'
import {test} from 'node:test'
import {triangleImage} from './algebraic-audit-sweep-triangle.mjs'

const quarter=0.41421356237309503

// Exact multiples of 2^-1074. Convert before subtracting, even for
// opposite ends of the binary64 range or a one-tick perturbation.
function ticks(x) {
  assert.ok(Number.isFinite(x))
  let shift=1074n
  while (!Number.isInteger(x)) {
    x*=2
    shift--
  }
  return BigInt(x)<<shift
}

// Inspect each directed chord independently. For bulge k and chord D,
// the center offset from the midpoint is (1-k²)/(4k) times left(D).
// The radius is |D|(1+k²)/(4|k|). Both factors are integral in 48ths
// for these two magnitudes. Compute tangents separately from the chord.
function inspect(graph,path,image) {
  const points=image.points.map(p=>p.map(ticks))
  const arcs=path.map(h=>{
    const i=h>>1,{from,to}=graph.edges[i]
    const [a,b]=h%2?[to,from]:[from,to]
    const [x,y]=points[a],[u,v]=points[b],dx=u-x,dy=v-y
    assert.ok(dx || dy,'collapsed chord')
    const k=h%2?-image.bulges[i]:image.bulges[i]
    assert.ok(Math.abs(k)===3/4 || Math.abs(k)===1/2)
    const [offset,radius]=Math.abs(k)===3/4?[7n,25n]:[18n,30n]
    const d=k<0?-offset:offset
    const cx=24n*(x+u)-d*dy,cy=24n*(y+v)+d*dx
    const rr=radius**2n*(dx*dx+dy*dy)
    for (const [s,t] of [points[a],points[b]])
      assert.equal((48n*s-cx)**2n+(48n*t-cy)**2n,rr)

    // Rotate D by -/+ 2 atan(k) for the start and end tangents.
    const p=BigInt(4*k),c=16n-p*p,s=8n*p
    return {cx,cy,rr,start:[c*dx+s*dy,c*dy-s*dx],end:[c*dx-s*dy,c*dy+s*dx]}
  })
  const {cx,cy,rr}=arcs[0]
  return {
    sameCenter:arcs.every(a=>a.cx===cx && a.cy===cy),
    sameRadius:arcs.every(a=>a.rr===rr),
    smooth:arcs.every(({end:[x,y]},i)=>{
      const [u,v]=arcs[(i+1)%3].start
      return x*v===y*u && x*u+y*v>0n
    })
  }
}

// Edge ids deliberately differ from the initial vertex ids.
function ring(mask) {
  const edges=[[1,2],[2,0],[0,1]].map(([from,to],i)=>
    mask&(1<<i)?{from:to,to:from}:{from,to})
  const path=[2,0,1].map(i=>2*i+((mask>>i)&1))
  return {graph:{points:[0,1,2],edges},path}
}

function check(graph,base,path,expected) {
  const image=triangleImage(graph,base,path)
  assert.ok(image,'missing three-arc construction')
  assert.deepEqual(image.bulges,expected)
  assert.equal(image.points.length,3)
  assert.deepEqual(inspect(graph,path,image),{sameCenter:true,sameRadius:true,smooth:true})
  return image
}

test('all storage directions, long edges and cyclic starts preserve both senses',()=>{
  for (let mask=0;mask<8;mask++) for (const sense of [1,-1]) {
    const {graph,path}=ring(mask)
    for (const long of [0,1,2]) {
      // A semicircle and two quarters about (2,1). Keeping the diameter
      // as the long chord moves the tip from (-4,4) to (-6,5).
      const vertices=tip=>graph.points.map(i=>{
        const [x,y]=[[-1,-5],[5,7],tip][(i+2-long)%3]
        return [x,sense*y]
      })
      const signed=(large,small)=>graph.edges.map((_,i)=>
        sense*(mask&(1<<i)?-1:1)*(i===long?large:small))
      const base={points:vertices([-4,4]),bulges:signed(1,quarter)}
      const expected=signed(3/4,1/2)
      for (const walk of [path,path.toReversed().map(h=>h^1)]) for (let j=0;j<3;j++) {
        const rotated=walk.slice(j).concat(walk.slice(0,j))
        assert.deepEqual(check(graph,base,rotated,expected).points,vertices([-6,5]))
      }
    }
  }
})

test('mixed directed turns fail even when the stored signs agree',()=>{
  for (let mask=0;mask<8;mask++) {
    const {graph,path}=ring(mask)
    const points=[[-3,0],[3,0],[0,4]]
    for (let signs=0;signs<8;signs++) {
      if (signs===mask || signs===(mask^7)) continue
      const bulges=graph.edges.map((_,i)=>signs&(1<<i)?-1/2:1/2)
      assert.equal(triangleImage(graph,{points,bulges},path),null)
    }
  }
})

test('rounded zeros require consistent source turns and ties favor the first edge',()=>{
  const {graph,path}=ring(5)
  const base={points:[[0,4],[-3,0],[3,0]],bulges:[0,-0,0]}
  assert.equal(triangleImage(graph,base,path),null)
  graph.sources=[{clockwise:false},{bulge:-Number.MIN_VALUE},{clockwise:true}]
  graph.edges.forEach((e,i)=>e.uses=[{source:(i+1)%3,reverse:i!==0}])
  const image=check(graph,base,path,[-3/4,1/2,-1/2])
  assert.deepEqual(image.points,base.points)
  graph.sources[1].bulge=0
  assert.equal(triangleImage(graph,base,path),null)
  graph.sources[1].bulge=Number.MIN_VALUE
  assert.equal(triangleImage(graph,base,path),null)
})

test('subnormal, coincident and near-overflow ends still give one exact smooth circle',()=>{
  const {graph,path}=ring(2)
  const lo=Number.MIN_VALUE,hi=Number.MAX_VALUE
  // At these scales the squared distances would underflow or overflow.
  for (const u of [2*lo,2**-1022,2**1020]) {
    const base={points:[[-3*u,0],[3*u,0],[0,3*u]],bulges:[quarter,-quarter,1]}
    const image=check(graph,base,path,[1/2,-1/2,3/4])
    assert.deepEqual(image.points,[[-3*u,0],[3*u,0],[0,4*u]])
  }
  for (const [a,b] of [
    [[0,0],[0,0]], [[-lo,lo],[lo,-lo]], [[-36*lo,6*lo],[24*lo,18*lo]],
    [[hi,hi],[hi,hi]], [[-hi,hi],[hi,hi]], [[hi,-hi],[-hi,hi]],
    [[hi,lo],[hi-2**971,-lo]], [[2**-1022,-lo],[lo,2**1022]]
  ]) {
    const base={points:[a,b,[0,0]],bulges:[1/4,-1/4,1]}
    check(graph,base,path,[1/2,-1/2,3/4])
  }
})

test('the exact checks distinguish a reversed bulge from a one-tick tip error',()=>{
  const {graph,path}=ring(0)
  const bulges=[1/2,1/2,3/4],points=[[-3,0],[3,0],[0,4]]
  const image=check(graph,{points,bulges},path,bulges)
  const flipped={...image,bulges:bulges.with(0,-1/2)}
  assert.deepEqual(inspect(graph,path,flipped),{sameCenter:false,sameRadius:true,smooth:false})
  image.points[2][0]=Number.MIN_VALUE
  assert.deepEqual(inspect(graph,path,image),{sameCenter:false,sameRadius:false,smooth:false})
})

test('broken circuits and nonfinite inputs give no candidate',()=>{
  const {graph,path}=ring(0)
  const base={points:[[-3,0],[3,0],[0,4]],bulges:[1/2,1/2,3/4]}
  for (const walk of [[4,0],[4,2,0],[4,0,4],[4,0,6],[4,0,2.5]])
    assert.equal(triangleImage(graph,base,walk),null)
  for (const bad of [NaN,Infinity,-Infinity]) {
    assert.equal(triangleImage(graph,{...base,bulges:[bad,1/2,3/4]},path),null)
    assert.equal(triangleImage(graph,{...base,points:base.points.with(2,[bad,4])},path),null)
  }
})
