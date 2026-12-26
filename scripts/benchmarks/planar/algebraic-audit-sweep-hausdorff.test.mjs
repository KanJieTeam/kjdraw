import assert from 'node:assert/strict'
import {test} from 'node:test'
import {verifySeparation} from './algebraic-audit-sweep-hausdorff.mjs'

const graph={edges:[{from:0,to:1}]}
const edge=(a,b,k=0)=>({points:[a,b],bulges:[k]})
const dot=a=>edge(a,a)
const pick=(numerator=0,denominator=1,side=0)=>({side,edge:0,numerator,denominator})
const r=(n,e=0)=>({mantissa:String(n),exponent:e})

function sharp(a,b,witness,n,e) {
  const next=r(2n*n+1n,e-1)
  for (const swap of [false,true]) {
    const check=radius=>verifySeparation(graph,swap?b:a,swap?a:b,
      {...witness,side:swap?1:0},radius)
    check(r(n,e))
    assert.throws(()=>check(next),/unproved separation/)
  }
}

test('interior minimum, endpoint minimum and collapsed chords',()=>{
  const line=edge([-4,3],[4,3])
  sharp(dot([2,0]),line,pick(),3n,0)
  sharp(dot([8,0]),line,pick(),5n,0)
  sharp(dot([0,0]),edge([3,4],[3,4],-2),pick(),5n,0)
  sharp(dot([0,0]),dot([Number.MIN_VALUE,0]),pick(),1n,-1074)
  sharp(dot([Number.MAX_VALUE,0]),dot([-Number.MAX_VALUE,0]),pick(),2n**53n-1n,972)
})

test('major arc interior, excluded minor arc and rational parameters',()=>{
  const a=[-1,0],b=[1,0]
  for (const direction of [1,-1]) {
    const major=direction===1?edge(a,b,2):edge(b,a,-2)
    sharp(dot([2.25,-0.75]),major,pick(),1n,0)
    sharp(dot([0,0]),major,pick(),1n,0)
    sharp(dot([0,0]),edge(a,b,0.5),pick(),1n,-1)
    // t=1/2 on the forward major arc gives (5/4,-3/4).
    sharp(major,dot([2.25,-0.75]),pick(direction,2),1n,0)
    sharp(major,dot([0,0]),pick(0),1n,1)
  }
})

test('analytical circle radii cover both orientations and all scales of bulge',()=>{
  // Half chord 2k and bulge k give centre (0,1-k^2), radius 1+k^2.
  for (let power=-24;power<=24;power++) for (const s of [1,-1]) {
    const k=2**power,arc=edge([-2*k,0],[2*k,0],s*k)
    const center=dot([0,s*(1-k*k)])
    const n=power?1n+(1n<<BigInt(2*Math.abs(power))):1n
    const e=power?Math.min(0,2*power):1
    sharp(center,arc,pick(),n,e)
    sharp(arc,center,pick(-11,19),n,e)
  }
})

test('all opposite atoms count, including contacts inside a later arc',()=>{
  const two={edges:[...graph.edges,{from:2,to:3}]}
  const src={points:[[0,-2],[0,-2],[9,0],[8,0]],bulges:[0,0]}
  const other={points:[[6,0],[6,1],[-1,0],[1,0]],bulges:[0,2]}
  assert.throws(()=>verifySeparation(two,src,other,pick(),r(1n,-1074)),/unproved separation/)
  const open=structuredClone(other)
  open.bulges[1]=-2
  verifySeparation(two,src,open,pick(),r(1n))
  for (const bad of [pick(1,0),pick(2,1),pick(0,1,2),{...pick(),edge:2}])
    assert.throws(()=>verifySeparation(two,src,open,bad,r(1n)),/invalid separation/)
  for (const bad of [r(0n),r(-1n),r(1n,1.5),r(1n,8193),r(2n,-1)])
    assert.throws(()=>verifySeparation(two,src,open,pick(),bad))
  assert.throws(()=>verifySeparation({edges:[]},src,open,pick(),r(1n)),/empty trace/)
})
