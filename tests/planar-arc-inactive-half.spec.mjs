import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'
import {checkNetwork} from '../scripts/benchmarks/planar/algebraic-network-check.mjs'
import {auditNetwork} from '../scripts/benchmarks/planar/algebraic-network-audit.mjs'

const t = 2**-48, s = BigInt(1/t)
const unit = {center:[0,0,0],radius:1,startAngle:0,endAngle:2*t,clockwise:false}
const lower = {center:[1,t,0],radius:t,startAngle:-Math.PI,endAngle:0,clockwise:false}
const upper = {...lower,startAngle:0,endAngle:Math.PI}
const axis = {start:[0,0,0],end:[2,0,0],bulge:0}
const left = [1-t,t,0], right = [1+t,t,0]

// Subtract the circle equations to obtain x + t*y = 1. Substitution
// gives y*((1+t²)*y - 2t) = 0. On the axis the small circle instead
// gives (x-1)² = 0 at P. Q has y>t and polar angle 2*atan(t) < 2t.
// SDK radians scale 2t by true pi / Math.PI, slightly increasing it.
const vertices = {
  A:[0n,0n], B:[2n,0n], P:[1n,0n],
  L:[s-1n,1n,s], R:[s+1n,1n,s],
  Q:[s*s-1n,2n*s,s*s+1n],
}

// All coordinates here are rational, even if a square root has been
// left in the encoding. Binary64 cannot distinguish the active cut and tip.
function label(p, exponent, cutAtQ, nativeSmallArc) {
  const r = BigInt(p.r)
  assert.ok(r >= 0n && BigInt(p.w) > 0n)
  let root = 1n
  while (root*root < r) root *= 2n
  while (root*root > r) root = (root + r/root)/2n
  assert.equal(root*root,r)
  const scale = 1n << BigInt(Math.max(0,exponent))
  const w = BigInt(p.w) << BigInt(Math.max(0,-exponent))
  const x = (BigInt(p.x) + BigInt(p.u)*root)*scale
  const y = (BigInt(p.y) + BigInt(p.v)*root)*scale
  for (const [name,[a,b,d=1n]] of Object.entries(vertices)) {
    if (name === 'Q' && !cutAtQ) continue
    if (x*d === a*w && y*d === b*w) return name
  }

  // An ARC requires order against Q even when Q contributes no vertex.
  // With only the lower bulge, the unit ARC proxy may coincide with Q.
  // Both verifiers check T's displacement at its own reported precision.
  assert.equal(x*x+y*y,w*w,'unit ARC tip')
  assert.ok(x > 0n && y > 0n)
  if (cutAtQ || nativeSmallArc) {
    assert.ok(s*y > w+x,'tan(angle(T)/2) must exceed tan(angle(Q)/2) = t')
  }
  return 'T'
}

const spans = path => Array.from(path.slice(1),(b,i) => path[i]+b)

// Each row lists a source, its cuts in traversal order and its native
// half index, if any. Match by geometry independently of vertex/edge IDs.
function checkGeometry(g, rows, outside, ...shells) {
  const expected = new Set(rows.map(([,path]) => path).join(''))
  const nativeSmallArc = rows.some(([curve]) => curve.radius === t)
  const names = g.points.map(p => label(p,g.exponent,expected.has('Q'),nativeSmallArc))
  assert.deepEqual([...names].sort(),[...expected].sort())

  const darts = [], intervals = rows.map(() => [])
  for (const {from,to,uses} of g.edges) {
    const a = names[from], b = names[to]
    darts.push(a+b,b+a)
    assert.ok(uses.length)
    for (const {source,reverse,half} of uses) {
      assert.equal(typeof reverse,'boolean')
      intervals[source].push([reverse ? b+a : a+b,half])
    }
  }
  const bounds = []
  for (const [source,[curve,path,half]] of rows.entries()) {
    assert.deepEqual(intervals[source].sort(),spans(path).map(pair => [pair,half]).sort())
    if ('startAngle' in curve) {
      const a = path[0], b = path.at(-1)
      bounds.push([source,a,b,a !== 'T',b !== 'T'])
    }
  }
  assert.deepEqual((g.angleBounds ?? []).map(({source,start,end,startExact,endExact}) =>
    [source,names[start],names[end],startExact,endExact]),bounds)
  if (nativeSmallArc && expected.has('T')) {
    const bound = g.angleBounds.find(b => rows[b.source][1].includes('T'))
    const tip = names[bound.start] === 'T' ? 'start' : 'end'
    assert.equal(bound[tip+'Bits'] ?? bound.bits,192,'refine the unit ARC tip past Q')
  }

  // At P the line is tangent to both branches of the lower half. Check
  // the cyclic order there, including both sides of every dangling edge.
  const numeric = (a,b) => a-b
  assert.deepEqual(g.walks.flat().sort(numeric),[...darts.keys()])
  assert.equal(g.walks.length,1+shells.length)
  const walks = g.walks.map(w => w.map(d => darts[d]))
  function walk(path) {
    const want = spans(path)
    const id = walks.findIndex(w => w.includes(want[0]))
    assert.ok(id >= 0,path)
    const w = walks[id], i = w.indexOf(want[0])
    assert.deepEqual(w.slice(i).concat(w.slice(0,i)),want,path)
    return id
  }
  assert.deepEqual(g.faces[0],{shell:null,holes:[walk(outside)]})
  const byShell = (a,b) => a.shell-b.shell
  assert.deepEqual(g.faces.slice(1).sort(byShell),
    shells.map(path => ({shell:walk(path),holes:[]})).sort(byShell))
}

function reverse([curve,path,half]) {
  const back = [...path].reverse().join('')
  if ('startAngle' in curve) {
    const {startAngle,endAngle,clockwise} = curve
    return [{...curve,startAngle:endAngle,endAngle:startAngle,clockwise:!clockwise},back,1-half]
  }
  return [{start:curve.end,end:curve.start,bulge:-curve.bulge || 0},back]
}

const uncut = [unit,'PT',1], cut = [unit,'PQT',1], line = [axis,'APB']
const bottom = [lower,'LPR',0], top = [upper,'RQL',1]
const bottomBulge = [{start:left,end:right,bulge:1},'LPR']
const topBulge = [{start:right,end:left,bulge:1},'RQL']

// Count contacts per pair of supports. The three pairs sharing P give
// one vertex, with five incident edges when the lower half is present.
for (const [name,rows,contacts,tangencies,...faces] of [
  ['inactive upper half',[uncut,bottom,line],3,1,'PTPRPBPAPLP'],
  ['equivalent lower bulge',[uncut,bottomBulge,line],3,1,'PTPRPBPAPLP'],
  ['opposite coincident bulge',[uncut,bottom,reverse(bottomBulge),line],3,1,'PTPRPBPAPLP'],
  ['active upper half',[cut,top,line],2,0,'PQLQTQRQPBPAP'],
  ['equivalent upper bulge',[cut,topBulge,line],2,0,'PQLQTQRQPBPAP'],
  ['both halves',[cut,bottom,top,line],4,1,'QTQRPBPAPLQ','PQLP','QPRQ'],
  ['isolated tangency',[bottom,line],1,1,'LPRPBPAPL'],
  ['isolated bulge tangency',[bottomBulge,line],1,1,'LPRPBPAPL'],
]) {
  for (const [direction,variant] of [
    ['forward',rows], ['reversed',rows.map(reverse)], ['reordered',rows.toReversed()],
  ]) {
    test(`ARC support order and cuts: ${name}, ${direction}`,async () => {
      const input = variant.map(([curve]) => curve)
      const raw = input.map(c => 'startAngle' in c ? c :
        [c.start[0],c.start[1],c.bulge,c.end[0],c.end[1]])
      const g = JSON.parse(JSON.stringify(await computeAlgebraicNetwork(input)))
      assert.deepEqual(g.sources,input)
      const audit = auditNetwork(raw,g)
      assert.deepEqual([audit.contacts,audit.tangencies],[contacts,tangencies])
      checkNetwork(raw,g)
      checkGeometry(g,variant,...faces)
    })
  }
}
