import test from 'node:test'
import assert from 'node:assert/strict'
import { piece } from '../packages/kjdraw-sdk/src/geometry/arc-certificate.js'
import { binaryFraction, checkSourceBinding } from '../packages/kjdraw-sdk/src/geometry/network-source.js'

function refused(f) {
  assert.throws(f,e=>e.details?.status==='refused' && e.details?.code==='validation_failed')
}

test('source lift is exact at both ends of the binary64 range',()=>{
  for (const [x,m,e] of [[-0,0n,0],[Number.MIN_VALUE,1n,-1074],
    [-3*Number.MIN_VALUE,-3n,-1074],[2**-1022,1n,-1022],
    [Number.MAX_VALUE,(1n<<53n)-1n,971],[-0.375,-3n,-3]]) {
    assert.deepEqual(binaryFraction(x),[m,e])
  }
  for (const x of [NaN,Infinity,-Infinity]) refused(()=>binaryFraction(x))
})

const a={x:-5n,y:0n},b={x:5n,y:0n}
test('a carrier through both endpoints must have the correct signed offset',()=>{
  const curves=[{start:[-5,0],end:[5,0],bulge:-.5}]
  const row={...piece(a,b,0,-1n,2n),index:0,raw:[-5,0,-.5,5,0]}
  const check=x=>checkSourceBinding(curves,0,[x])
  check(row)
  refused(()=>check({...row,circle:piece(a,b,0,1n,2n).circle}))
  refused(()=>check({...row,circle:{...row.circle,rr:row.circle.rr+1n}}))
  refused(()=>check({...row,raw:undefined}))
  refused(()=>check({...row,raw:[-5,0,-1,5,0]}))
  refused(()=>check({...row,m:-2n,n:4n}))
})

test('source binding enforces the common coordinate grid and ordered diameter visits',()=>{
  const curves=[{center:[0,0],radius:2.5,clockwise:true}]
  const rows=[0,1].map(index=>({
    ...piece(index?b:a,index?a:b,0,-1n,1n),index,disk:true,raw:[0,0,2.5,-1,index]
  }))
  checkSourceBinding(curves,-1,rows)
  refused(()=>checkSourceBinding(curves,0,rows))
  refused(()=>checkSourceBinding(curves,-1,rows.slice(1)))
  refused(()=>checkSourceBinding(curves,-1,rows.toReversed()))
  refused(()=>checkSourceBinding(curves,-1,rows.concat(rows)))
  refused(()=>checkSourceBinding([{...curves[0],clockwise:false}],-1,rows))
  refused(()=>checkSourceBinding([{...curves[0],radius:5}],-2,rows))
})
