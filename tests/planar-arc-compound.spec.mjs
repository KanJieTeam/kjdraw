import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

const pi = Math.PI
const arc = (x,radius,startAngle,endAngle,clockwise=false) =>
  ({center:[x,0,0],radius,startAngle,endAngle,clockwise})
const line = (x,y,u,v) => ({start:[x,y,0],end:[u,v,0],bulge:0})

// Expected vertices are rational triples [x,y,denominator]. Compare directly
// with (a + b sqrt(r)) * 2^exponent / w, including unsimplified square roots.
function vertexNames(graph, vertices) {
  const scale = 1n << BigInt(-graph.exponent)
  const labels = graph.points.map(p => {
    const r = BigInt(p.r), w = BigInt(p.w) * scale
    assert.ok(r >= 0n && w > 0n)
    const matches = Object.keys(vertices).filter(name => {
      const [x,y,d=1] = vertices[name]
      function equal(a,b,n) {
        const diff = BigInt(n)*w - BigInt(a)*BigInt(d)
        const coef = BigInt(b)*BigInt(d)
        return diff*coef >= 0n && diff*diff === coef*coef*r
      }
      return equal(p.x,p.u,x) && equal(p.y,p.v,y)
    })
    assert.equal(matches.length,1,'unexpected vertex ' + JSON.stringify(p))
    return matches[0]
  })
  assert.deepEqual([...labels].sort(),Object.keys(vertices).sort())
  return labels
}

// Each row specifies the source, its vertices in traversal order and (for
// ARCs) the source half of each interval. A~B and A-B can bound a digon.
async function check(rows, vertices, faces) {
  const input = rows.map(([curve]) => curve)
  const g = await computeAlgebraicNetwork(input)
  assert.deepEqual(g.sources,input)
  const names = vertexNames(g,vertices)
  const darts = new Map()
  for (const [i,{from,to,uses}] of g.edges.entries()) {
    const a = names[from], b = names[to]
    const kind = 'startAngle' in input[uses[0].source] ? '~' : '-'
    darts.set(a+kind+b,2*i)
    darts.set(b+kind+a,2*i+1)
  }
  assert.equal(darts.size,2*g.edges.length,'duplicate geometric edge')
  function dart(key) {
    assert.ok(darts.has(key),'missing directed edge ' + key)
    return darts.get(key)
  }

  const uses = g.edges.map(() => [])
  const tips = []
  for (const [source,[,path,halves]] of rows.entries()) {
    if (halves) tips.push([source,path[0],path.at(-1),true,true])
    for (let i=0; i<path.length-1; i++) {
      const d = dart(path[i] + (halves ? '~' : '-') + path[i+1])
      const use = {source,reverse:Boolean(d%2)}
      if (halves) use.half = halves[i]
      uses[Math.floor(d/2)].push(use)
    }
  }
  assert.deepEqual(g.angleBounds.map(({source,start,end,startExact,endExact}) =>
    [source,names[start],names[end],startExact,endExact]),tips)
  for (const [i,e] of g.edges.entries()) {
    assert.ok(uses[i].length,'extra edge ' + i)
    assert.deepEqual([...e.uses].sort((a,b) => a.source-b.source),uses[i])
  }

  // Compare cyclic walks with the face on the left. Only their starting
  // positions, walk numbers and bounded face numbers are arbitrary.
  function walk(path) {
    const want = []
    for (let i=0; i<path.length-1; i+=2) want.push(dart(path.slice(i,i+3)))
    const id = g.walks.findIndex(w => w.includes(want[0]))
    assert.ok(id >= 0,path)
    const actual = g.walks[id], start = actual.indexOf(want[0])
    assert.deepEqual(actual.slice(start).concat(actual.slice(0,start)),want,path)
    return id
  }
  const numeric = (a,b) => a-b
  const expected = faces.map(([shell,...holes]) => ({
    shell:shell === null ? null : walk(shell), holes:holes.map(walk).sort(numeric),
  }))
  assert.deepEqual(g.faces[0],expected[0])
  const byShell = (a,b) => a.shell-b.shell
  assert.deepEqual(g.faces.slice(1).sort(byShell),expected.slice(1).sort(byShell))
  assert.deepEqual(g.walks.flat().sort(numeric),Array.from({length:darts.size},(_,i) => i))
}

// In units of 2^-52 the radius is S+1. At height S-1 the squared
// half-chord is (S+1)^2 - (S-1)^2 = 4S, so the cuts are at +/- 2^27.
const S = 2**52, R = S+1, X = 2**27
for (const [mode,h] of [['gap',S+2],['tangent',R],['secant',S-1]]) {
  test('overlapping ARC and line intervals at the crown: ' + mode,async () => {
    const cut = h < R, r = R/S, y = h/S
    const vertices = {
      A:[-R,0,S], B:[R,0,S], T:[0,R,S], L:[-2*S,h,S], C:[-S,h,S],
      D:[S,h,S], E:[2*S,h,S], J:[0,1,4], K:[0,1,2],
    }
    if (cut) Object.assign(vertices,{P:[-X,h,S],Q:[X,h,S]})
    const rows = [
      [arc(0,r,0,pi),cut ? 'BQTPA' : 'BTA',cut ? [1,1,1,1] : [1,1]],
      [arc(0,r,pi/2,0,true),cut ? 'TQB' : 'TB',cut ? [0,0] : [0]],
      [line(-r,0,r,0),'AB'],
      [line(-2,y,2,y),cut ? 'LCPQDE' : h === R ? 'LCTDE' : 'LCDE'],
      [line(1,y,-1,y),cut ? 'DQPC' : h === R ? 'DTC' : 'DC'],
      [line(0,1/4,0,1/2),'JK'],
    ]
    // The detached wire stays in the large face even when the cap opens.
    const outside = {
      gap:[null,'A~T~B-A','L-C-D-E-D-C-L'],
      tangent:[null,'A~T-C-L-C-T-D-E-D-T~B-A'],
      secant:[null,'A~P-C-L-C-P~T~Q-D-E-D-Q~B-A'],
    }
    const faces = [outside[mode],[cut ? 'A-B~Q-P~A' : 'A-B~T~A','J-K-J']]
    if (cut) faces.push(['P-Q~T~P'])
    await check(rows,vertices,faces)
    await check(rows.reverse(),vertices,faces)
  })
}

// Two unit semicircles touch at O on their horizontal seams. The common
// tangent x=0 and the line y=n*x meet there too. Substitution in
// x^2+y^2 = +/- 2x gives the other two roots +/- (2,2n)/(1+n^2).
for (const bits of [2,54,540,1074]) {
  test('oppositely traced quarters and two micro faces at slope 2^' + bits,async () => {
    const n = 1n << BigInt(bits), d = n*n+1n, t = 2**-bits
    const vertices = {
      A:[-1,-1], B:[-1,1], C:[1,1], D:[1,-1], O:[0,0], U:[0,1], L:[0,-1],
      F:[-1n,-n,n], G:[1n,n,n], N:[-2n,-2n*n,d], P:[2n,2n*n,d],
    }
    const rows = [
      [arc(-1,1,-pi/2,pi/2),'ANOB',[0,0,1]],
      [arc(1,1,pi/2,-pi/2),'CPOD',[1,1,0]],
      [arc(-1,1,0,-pi/2,true),'ONA',[1,1]],
      [arc(1,1,pi,pi/2,true),'OPC',[0,0]],
      [line(-1,1,-1,-1),'BA'], [line(1,-1,1,1),'DC'],
      [line(0,-1,0,1),'LOU'], [line(t,1,-t,-1),'GPONF'],
    ]
    // Even when x(P) underflows, each chord and arc enclose a separate face.
    const faces = [
      [null,'A-B~O-U-O~P-G-P~C-D~O-L-O~N-F-N~A'],
      ['A~N-O~B-A'], ['C~P-O~D-C'], ['N~O-N'], ['P~O-P'],
    ]
    await check(rows,vertices,faces)
    await check(rows.reverse(),vertices,faces)
  })
}
