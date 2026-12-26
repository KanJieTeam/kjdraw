import test from 'node:test'
import assert from 'node:assert/strict'
import {axis,chord,circle,covers,intersections,lex,onCircle,point} from './algebraic-audit-geometry.mjs'

test('radical axis keeps its fractional offset, including unequal rational radii',()=>{
  // Centers (0,0),(2,0), radii 2 and 1. x=7/4, y=+/-sqrt(15)/4.
  const s=circle(0n,0n,1n,4n),t=circle(2n,0n,1n,1n)
  for (const roots of [intersections(s,t),intersections(t,s)]) {
    assert.equal(roots.length,2)
    roots.sort(lex)
    for (const [i,p] of roots.entries()) {
      assert.ok(onCircle(s,p) && onCircle(t,p))
      assert.ok(!lex(p,point(7n,0n,4n,0n,i?1n:-1n,15n)))
    }
  }
})

test('dependent radicals, cancellation and distinct values below one ULP',()=>{
  const a=point(2n,0n,3n,2n,0n,8n)
  const b=point(4n,0n,6n,8n,0n,2n)
  assert.ok(!axis(a,b))
  const d=1n<<2200n
  assert.equal(axis(a,point(4n*d+1n,0n,6n*d,8n*d,0n,2n)),-1)
  assert.ok(!axis(point(-6n,0n,1n,2n,0n,9n),point(0n,0n)))
})

test('major bulge and reversed copy normalize to one support and exclude minor cap',()=>{
  const a=point(-4n,0n),b=point(4n,0n)
  const s=chord(a,b,2)
  assert.deepEqual(s,chord(b,a,-2))
  assert.deepEqual(s,circle(0n,-3n,1n,25n))
  const span={lo:a,hi:b}
  for (const p of [a,b,point(0n,-8n),point(5n,-3n),point(-5n,-3n)])
    assert.ok(covers(s,span,p))
  assert.ok(!covers(s,span,point(0n,2n)))
})

test('exact discriminant distinguishes a tangent from both near misses',()=>{
  const r=1n<<1074n,s=circle(0n,0n,1n,r*r)
  for (const dy of [-1n,0n,1n]) {
    const y=r+dy
    const roots=intersections(s,chord(point(1n,y),point(-1n,y),0))
    assert.equal(roots.length,1-Number(dy))
    for (const p of roots) assert.ok(onCircle(s,p))
  }
})
