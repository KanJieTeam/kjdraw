import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'

// Tap the solver in an isolated copy. The indexed route returns pair counts,
// which do not include the supplementary angular-tip traversal.
const url = new URL('../packages/kjdraw-sdk/src/geometry/algebraic-boundary.js',import.meta.url)
const raw = readFileSync(url,'utf8')
assert.equal(raw.split('fixed.add(key);').length,2)
assert.equal(raw.split('tipTests++;').length,2)
url.searchParams.set('fixed-span-test','1')
const hook = registerHooks({load(id,ctx,next) {
  if (id !== url.href) return next(id,ctx)
  return {format:'module',shortCircuit:true,
    source:raw.replace('function motionCap(', 'function normalCap(').replace('fixed.add(key);','fixed.add(key); retained.push(s.ring);').replace('tipTests++;','tipTests++; visited.push(other.ring);')+
      '\nfunction motionCap(...args){return testCapOverride.cap??normalCap(...args)} export const testCapOverride={},visited=[],retained=[]; export {checkSweepTips,angularFamily,sources}\n'}
}})
const {testCapOverride,visited,retained,checkSweepTips,angularFamily,sources} = await import(url.href).finally(()=>hook.deregister())

const arc = {center:[0,0,0],radius:1,startAngle:0.2,endAngle:1.3,clockwise:false}
const chord = (a,b,k) => ({vertices:[{point:[...a,0],bulge:k},{point:[...b,0]}]})
function check(spans,expected) {
  const input = [arc,...spans]
  const {inputs} = sources(input,false,true)
  const rows = inputs.slice()
  angularFamily([0],input,inputs,rows,Object.assign(new Map(),{limit:96,compact:true}))
  visited.length = retained.length = 0
  const count = checkSweepTips(rows.flat())
  assert.deepEqual(retained,expected)
  assert.equal(count,visited.length)
  return visited.slice().sort((x,y)=>x-y)
}

test('moving tips check each fixed line segment once, including vertical chords', () => {
  const a=[-4,-2],b=[4,6],c=[6,8]
  assert.deepEqual(check([chord(a,b,0),chord(b,a,0),chord(c,a,0),chord(a,c,0)],[1,3]),[])
  // A vertical copy is retained once, then pruned by the tip box.
  const v=[0,-2],w=[0,2]
  assert.deepEqual(check([chord(v,w,0),chord(w,v,0)],[1]),[])
})

test('reversed convex and concave copies share a visit only with opposite bulge', () => {
  const a=[-4,-2],b=[4,6]
  const ks = [0,2**-26,-(2**-26),2**-25,Number.MIN_VALUE,-Number.MIN_VALUE]
  const rows = ks.flatMap(k=>[chord(a,b,k),chord(b,a,-k),chord(a,b,k)])
  // The diameter filter can discard a retained circle. Compare visited
  // bulges by value, independent of representative direction or order.
  const ids=check(rows,[1,4,7,10,13,16])
  const values=ids.map(i=>ks[(i-1)/3])
  const reversed=check(rows.reverse(),[1,4,7,10,13,16])
  assert.deepEqual(values,reversed.map(i=>ks.at(-1-(i-1)/3)).reverse())
})

test('a moving arc and an untrimmed circle sharing its diameter stay distinct', () => {
  const a=[-1,0],b=[1,0]
  const disk={center:[0,0,0],radius:1,clockwise:false}
  // Both fixed semicircles remain in the tree. Only the upper one
  // meets the moving tip cap. Reversal changes which copy represents it.
  assert.deepEqual(check([disk,{...disk,clockwise:true},chord(a,b,1),chord(b,a,1)],[1,1]),[1])
  assert.deepEqual(check([chord(a,b,1),chord(b,a,1),disk],[1,2]),[2])
  assert.deepEqual(check([chord(b,a,-1),chord(a,b,-1),disk],[1,2]),[2])
  try {
    const unit=1n<<192n
    testCapOverride.cap={left:0n,right:unit,low:0n,high:0n}
    assert.deepEqual(check([chord(a,b,1),chord(b,a,1),disk],[1,2]),[1,2])
  } finally {
    delete testCapOverride.cap
  }
})

test('closed line bands keep a tangent cap and prune only strictly separated caps', () => {
  // Query only the projection predicate by substituting an outward box.
  // Both diagonal supports cross the broad phase boxes of the moving arc.
  const unit = 1n<<192n
  const spans = [chord([-4,-2],[4,6],0),chord([4,7],[-4,-1],0)]
  const box=(lo,hi)=>({left:0n,right:unit,low:lo,high:hi})
  try {
    testCapOverride.cap=box(unit,2n*unit-1n)
    assert.deepEqual(check(spans,[1,2]),[])
    testCapOverride.cap=box(unit,2n*unit)
    assert.deepEqual(check(spans,[1,2]),[1])
    testCapOverride.cap=box(3n*unit,3n*unit)
    assert.deepEqual(check(spans,[1,2]),[1,2])
    testCapOverride.cap=box(4n*unit,5n*unit)
    assert.deepEqual(check(spans,[1,2]),[2])
    testCapOverride.cap=box(4n*unit+1n,5n*unit)
    assert.deepEqual(check(spans,[1,2]),[])
    // A different direction prevents the ancestor from using either
    // child's normal. The second line crosses (0,1).
    testCapOverride.cap=box(unit,unit)
    assert.deepEqual(check([spans[0],chord([-4,5],[4,-3],0)],[1,2]),[2])
  } finally {
    delete testCapOverride.cap
  }
})
