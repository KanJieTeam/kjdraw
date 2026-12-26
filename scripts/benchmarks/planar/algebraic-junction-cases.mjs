// Repeated oblique tangencies and partially coincident circular carriers.
// The expected directed arc counts include every event cut in the graph.
// No clipping algorithm, trigonometry or SDK is used to construct answers.
import assert from 'node:assert/strict'

const reverse=p=>p.map((_,i)=>{
  const j=p.length-1-i
  return [p[j][0],p[j][1],-p[(j+p.length-1)%p.length][2]]
})
const times=(n,count)=>Array(n).fill(count)
const shape=(outer=[],holes=[])=>({outer,holes})
const one=k=>shape([k])
const pockets=(n,k)=>shape([k],times(n-1,k))
const slots=(n,k)=>shape(times(n,k))

// A boundary chain goes left to right. A below-band traverses it backwards.
// The closing baselines and margins keep both operands simple.
function band(chain,y) {
  const l=chain[0][0],r=chain.at(-1)[0]
  const p=[...chain,[r,y,0],[l,y,0]]
  return y>0?p:reverse(p)
}

function* pairs(n) {
  const centers=Array.from({length:n},(_,j)=>48*j)
  const l=-23,r=centers.at(-1)+23
  const base=centers.flatMap(x=>[[x-10,0,-1],[x+10,0,0]])
  const A=band([[l,0,0],...base,[r,0,0]],-16)

  // Radii 10 and 5. Displacements (+/-9,12) and (+/-3,4) have lengths
  // 15 and 5. Tangency lies inside both arcs, away from all endpoints.
  for(const sign of [-1,0,1]){
    const d=sign*2**-20
    const outer=centers.flatMap((c,j)=>{
      const x=c+(j%2?-9:9)
      return [[x-5,12+d,1],[x+5,12+d,0]]
    })
    const B=band([[l+2,12+d,0],...outer,[r-2,12+d,0]],24)
    // Crossing creates n separate lenses. Union leaves one outer
    // plus n-1 holes, each traced from four exposed arc fragments.
    const U=sign<0?pockets(n,4):slots(2,sign===0?2*n:n)
    const I=sign<0?slots(n,2):shape()
    const D=one(n*(sign<0?3:sign===0?2:1))
    yield ['external-'+sign,A,B,[U,I,D,D]]

    const inner=centers.flatMap((c,j)=>{
      const x=c+(j%2?-3:3)
      return [[x-5,-3,0],[x-5,4+d,-1],[x+5,4+d,0],[x+5,-3,0]]
    })
    const C=band([[l+2,-3,0],...inner,[r-2,-3,0]],-8)
    // Each contact splits the frame into another open pocket.
    // An outward shift exposes one additional island in C minus A.
    const keep=one(n*(sign>0?3:sign===0?2:1))
    yield ['internal-'+sign,A,C,[keep,keep,sign<0?shape([n],[n]):slots(n,4),
      sign>0?slots(n,2):shape()]]
  }

  // Endpoints (+/-8,6), bulge -1/2 are a proper subarc of each radius-10
  // semicircle. At the two overlap endpoints support ownership can switch.
  for(const outside of [false,true]){
    const y=outside?14:-3
    const middle=centers.flatMap(x=>[[x-8,y,0],[x-8,6,-.5],[x+8,6,0],[x+8,y,0]])
    const B=band([[l+2,y,0],...middle,[r-2,y,0]],outside?24:-8)
    yield ['partial-'+(outside?'external':'internal'),A,B,outside
      ?[pockets(n,2),shape(),one(3*n),one(n)]
      :[one(3*n),one(n),slots(n,2),shape()]]
  }

  // Two adjacent arcs of bulge -1/4 share the exact center
  // (x,-161/16) and radius 289/16. Only the first arc is repeated.
  const caps=centers.flatMap(x=>[[x-15,0,-.25],[x,8,-.25],[x+15,0,0]])
  const P=band([[l,0,0],...caps,[r,0,0]],-16)
  const over=centers.flatMap(x=>[[x-15,14,0],[x-15,0,-.25],[x,8,0],[x+15,8,0],[x+15,14,0]])
  const Q=band([[l+2,14,0],...over,[r-2,14,0]],24)
  yield ['half-tangent',P,Q,[pockets(n,1),shape(),one(2*n),one(n)]]
  const under=centers.flatMap(x=>[[x-15,-3,0],[x-15,0,-.25],[x,8,0],[x+15,0,0],[x+15,-3,0]])
  const R=band([[l+2,-3,0],...under,[r-2,-3,0]],-8)
  // n caps between the right arc and its chord, plus n straight pockets.
  yield ['half-chord',P,R,[one(2*n),one(n),shape([...times(n,0),...times(n,1)]),shape()]]
  // Reverse the entire contour and subdivide every straight connector.
  const repeated=reverse(P.flatMap(([x,y,k],j)=>{
    const [a,b]=P[(j+1)%P.length]
    return k?[[x,y,k]]:[[x,y,k],[(a+x)/2,(b+y)/2,0]]
  }))
  yield ['repeated',P,repeated,[one(2*n),one(2*n),shape(),shape()]]
}

export function* algebraicJunctionCases(){
  const frames=[[1,0,0,1],[1,0,0,-1],[3,4,99000000,1],[-5,12,-181000000,-1]]
  for(const n of [2,4,7])for(const [name,a,b,answers] of pairs(n)){
    for(const [i,[u,v,o,sign]] of frames.entries()){
      const transform=(p,j)=>{
        const q=p.map(([x,y,k])=>{
          const r=u*x-v*y,s=sign*(v*x+u*y)
          assert.ok(o+r-o===r&&-o+s+o===s)
          return [o+r,-o+s,sign*k]
        })
        const start=(i*3+j*7)%q.length
        const raw=q.slice(start).concat(q.slice(0,start))
        return i&(1<<j)?reverse(raw):raw
      }
      const left=transform(a,0),right=transform(b,1)
      for(const [op,operation] of ['union','intersection','difference'].entries()){
        for(const swapped of [false,true]){
          const pair=[name,n,i,operation].join('/')
          const contours=swapped?[right,left]:[left,right]
          const {outer,holes}=answers[op===2&&swapped?3:op]
          yield {id:pair+'/'+(swapped?'ba':'ab'),pair,swapped,
            kind:'simple',suite:'junctions',expected:[outer.length,holes.length],
            expectedArcs:{outer,holes},request:{operation,contours,tolerance:1e-7}}
        }
      }
    }
  }
}

// Call after checkCells. A split arc must remain attached to its true source.
export function checkJunctionArcs(row,graph) {
  const actual={outer:[],holes:[]}
  graph.loops.forEach((loop,i)=>{
    const count=loop.filter(j=>{
      const {ring,index}=graph.edges[j]
      return row.request.contours[ring][index][2]!==0
    }).length
    actual[graph.holes[i]?'holes':'outer'].push(count)
  })
  for(const list of Object.values(actual)) list.sort((x,y)=>x-y)
  assert.deepEqual(actual,row.expectedArcs,row.id)
  return actual
}
