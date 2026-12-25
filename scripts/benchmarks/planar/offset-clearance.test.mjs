import assert from 'node:assert/strict'
import {test} from 'node:test'
import {certifyNested} from './offset-clearance.mjs'

const ring=(rows,hole=false,origin=0)=>({closed:true,hole,area:hole?-1:10,
  vertices:rows.map(([x,y,k=0])=>({point:[origin+x,origin+y,0],bulge:k}))})

function caps(origin,gap) {
  return [ring([[-4,-4],[4,-4],[4,1+gap],[-4,1+gap]],false,origin),
    ring([[-1,0,-1],[1,0],[1,-1],[-1,-1]],true,origin)]
}

test('the entire arc must fit even when every vertex remains inside',()=>{
  for(const origin of [0,99_000_000]){
    const gap=origin===0?2**-52:2**-26
    const [p]=certifyNested(caps(origin,gap).reverse())
    assert.deepEqual(p,{outer:1,inner:0,clearancePower:Math.log2(gap)-1})
    assert.throws(()=>certifyNested(caps(origin,0)),/strict containment/)
    assert.throws(()=>certifyNested(caps(origin,-gap)),/strict containment/)
  }
})

test('strictly nested rounded frame, hole and island need two witnesses',()=>{
  const k=Math.SQRT2-1
  const outside=ring([[-2,-3],[2,-3,k],[3,-2],[3,2,k],[2,3],[-2,3,k],[-3,2],[-3,-2,k]])
  const hole=ring([[-2,-2],[-2,2],[2,2],[2,-2]],true)
  const island=ring([[-1,-1],[1,-1],[1,1],[-1,1]])
  island.area=0.5
  assert.equal(certifyNested([hole,outside,island]).length,2)
  outside.vertices[1].bulge=-k
  assert.throws(()=>certifyNested([outside,hole,island]),/inward or major arc/)
})

test('refuse crossing chord polygons, unsupported grids and collapsed wedges',()=>{
  assert.throws(()=>certifyNested([ring([[0,0],[1,1],[0,1],[1,0 ]]),caps(0,1)[1]]),/nonconvex/)
  assert.throws(()=>certifyNested([ring([[0,0],[2**-97,0],[0,1 ]]),caps(0,1)[1]]),/grid/)
  assert.throws(()=>certifyNested([ring([[0,0],[1,0],[2,0],[2,1],[0,1 ]]),caps(0,1)[1]]),/nonconvex/)
})
