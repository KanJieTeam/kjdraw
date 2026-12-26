import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork} from '../packages/kjdraw-sdk/src/index.js'

const span = (a,b,bulge=0,cuts=[]) => [
  {start:[...a,0],end:[...b,0],bulge}, [a,...cuts,b],
]
const parallel = (n,i) => span([0,i],[n,n+i])
const semicircle = r => span([r,0],[-r,0],1)

// Every vertex in these constructions is integral. A line/arc contact
// can still be returned as (a + b sqrt(r)) * 2^exponent / w.
function pointKey(p,exponent) {
  const r = BigInt(p.r), w = BigInt(p.w)
  const u = BigInt(p.u), v = BigInt(p.v)
  assert.ok(r >= 0n && w > 0n)
  let root = 0n
  if (u || v) {
    root = r
    while (root*root > r) root = (root + r/root) >> 1n
    assert.equal(root*root,r,'non-integral radical')
  }
  function coordinate(a,b) {
    const num = (BigInt(a) + b*root) << BigInt(Math.max(0,exponent))
    const den = w << BigInt(Math.max(0,-exponent))
    assert.equal(num % den,0n,'non-integral vertex')
    return num / den
  }
  return [coordinate(p.x,u),coordinate(p.y,v)].join(',')
}

// A row gives the source and its analytic path in source order. In these
// forests only coincident intervals share both endpoints. Each component
// has one walk on the unbounded face, with both directions of every edge.
async function checkForest(rows,walks) {
  const input = rows.map(([curve]) => curve)
  const g = await computeAlgebraicNetwork(input)
  assert.deepEqual(g.sources,input)
  const expected = new Set(rows.flatMap(([,path]) => path.map(String)))
  const keys = g.points.map(p => pointKey(p,g.exponent))
  assert.equal(keys.length,expected.size)
  assert.deepEqual(new Set(keys),expected)

  const darts = new Map()
  for (const [i,{from,to}] of g.edges.entries()) {
    darts.set(keys[from]+'>'+keys[to],2*i)
    darts.set(keys[to]+'>'+keys[from],2*i+1)
  }
  assert.equal(darts.size,2*g.edges.length,'duplicate geometric edge')
  function dart(a,b) {
    const key = a+'>'+b
    assert.ok(darts.has(key),'missing span '+key)
    return darts.get(key)
  }
  const uses = g.edges.map(() => [])
  for (const [source,[,path,half]] of rows.entries()) {
    for (let i=1; i<path.length; i++) {
      const d = dart(path[i-1],path[i])
      const use = {source,reverse:Boolean(d%2)}
      if (half !== undefined) use.half = half
      uses[d>>1].push(use)
    }
  }
  for (const [i,e] of g.edges.entries()) {
    assert.ok(uses[i].length,'extra edge '+i)
    assert.deepEqual([...e.uses].sort((a,b) => a.source-b.source),uses[i])
  }

  // Match cyclic successors independently of walk numbering and starting dart.
  assert.equal(g.walks.length,walks.length)
  assert.deepEqual(g.faces,[{shell:null,holes:walks.map((_,i) => i)}])
  const next = new Map()
  for (const path of walks) {
    const cycle = path.map((p,i) => dart(p,path[(i+1)%path.length]))
    cycle.forEach((d,i) => next.set(d,cycle[(i+1)%cycle.length]))
  }
  assert.equal(next.size,darts.size)
  for (const walk of g.walks) {
    assert.ok(walk.length >= 2)
    for (const [i,d] of walk.entries()) {
      assert.equal(next.get(d),walk[(i+1)%walk.length],'wrong turn at dart '+d)
      next.delete(d)
    }
  }
  assert.equal(next.size,0)
}

const sizes = process.env.KJDRAW_LARGE_NETWORK === '1' ? [512,8192] : [512]
for (const n of sizes) {
  for (const interior of [false,true]) {
    const kind = interior ? 'interior' : 'start'
    test(n+' lines with a common '+kind+' point except at 16 fixed slots',async () => {
      const origin = [0,0], rows = [], walks = [], right = [], left = []
      // At n=512 the short, mutually disjoint segments occupy exactly
      // 0,32,...,480. The other 496 supports y=i*x meet only at the origin.
      const stride = n/16
      for (let i=0; i<n; i++) {
        if (i%stride === 0) {
          const y = i/stride+1
          const short = span([3,y],[4,y])
          rows.push(short)
          walks.push(short[1])
          continue
        }
        const a = interior ? [-1,-i] : origin, b = [1,i]
        rows.push(span(a,b,0,interior ? [origin] : []))
        right.push(b)
        if (interior) left.push(a)
      }
      // Clockwise around the hub, slopes decrease on each side.
      const tips = right.reverse().concat(left.reverse())
      walks.push(tips.flatMap(tip => [origin,tip]))
      await checkForest(rows,walks)
    })
  }

  test(n+' parallel segments y=x+i have overlapping boxes but no cuts',async () => {
    const rows = Array.from({length:n},(_,i) => parallel(n,i))
    await checkForest(rows,rows.map(([,path]) => path))
  })

  test(n+' concentric bulge semicircles have distinct radii and no cuts',async () => {
    const rows = Array.from({length:n},(_,i) => semicircle(i+1))
    await checkForest(rows,rows.map(([,path]) => path))
  })
}

test('a transversal cuts every diagonal and a reversed partial overlap',async () => {
  const n = 128, x = n/2, bottom = [x,0], top = [x,2*n]
  const rows = [], cuts = [], west = [], east = []
  for (let i=0; i<n; i++) {
    const a = [0,i], b = [n,n+i], p = [x,x+i]
    cuts.push(p)
    if (i === n/2) {
      // The copy ends inside the original. Both sources cross the bar.
      const q = [x/2,x/2+i]
      rows.push(span(a,b,0,[q,p]),span(b,q,0,[p]))
      west.push(p,q,a,q,p)
    } else {
      rows.push(span(a,b,0,[p]))
      west.push(p,a,p)
    }
    east.push(p,b,p)
  }
  rows.unshift(span(bottom,top,0,cuts))
  await checkForest(rows,[[bottom,...west,top,...east.reverse()]])
})

test('a vertical line cuts every bulge crown and a coincident clockwise ARC',async () => {
  const n = 128, bottom = [0,0], top = [0,n+1]
  const rows = [], cuts = [], west = [], east = []
  for (let r=1; r<=n; r++) {
    // x=0 on x²+y²=r² has just the positive root on the upper semicircle.
    const a = [r,0], b = [-r,0], p = [0,r]
    rows.push(span(a,b,1,[p]))
    cuts.push(p)
    west.push(p,b,p)
    east.push(p,a,p)
    if (r === n/2) {
      const arc = {center:[0,0,0],radius:r,startAngle:Math.PI,endAngle:0,clockwise:true}
      rows.push([arc,[b,p,a],0])
    }
  }
  rows.push(span(bottom,top,0,cuts))
  await checkForest(rows,[[bottom,...west,top,...east.reverse()]])
})

// Local line y=3t/4 passes through the circle center (8,6). Its two
// roots are (8,6) +/- (4,3), and only (12,9) lies on the upper ARC.
function upperArcCut(x) {
  const arc = {center:[x+8,6,0],radius:5,startAngle:0,endAngle:Math.PI,clockwise:false}
  const left = [x+3,6], right = [x+13,6], p = [x+12,9]
  // Arriving from the low end of the line, turn clockwise at each
  // return to p, visiting the left ARC tip, line tip and right ARC tip.
  return {p,row:[arc,[right,p,left],1],excursion:b => [p,left,p,b,p,right,p]}
}

for (const n of [64,128]) {
  test('two interleaved groups of '+n+' parallel lines with opposite slopes and one ARC',async () => {
    const rows = [], walks = [], cut = upperArcCut(0)
    const w = 16*n, h = 12*n
    for (let i=0; i<n; i++) {
      // The x slabs [-w,w] and [3w,5w] are disjoint. Within each
      // slab all boxes overlap. The rising lines are 32/5 units apart.
      const a = [-w,8*i-h], b = [w,8*i+h]
      const rising = span(a,b,0,i === 0 ? [cut.p] : [])
      const falling = span([3*w,8*i+h],[5*w,8*i-h])
      rows.push(rising,falling)
      walks.push(i === 0 ? [a,...cut.excursion(b)] : rising[1],falling[1])
    }
    rows.splice(n,0,cut.row)
    await checkForest(rows,walks)
  })
}

// Eight bridges are economical for 64 lines, nine fall back to the
// full tree, and a larger bundle can still separate with 16 bridges.
for (const count of [2,8,9,16]) {
  const n = count===16 ? (process.env.KJDRAW_LARGE_NETWORK === '1' ? 4096 : 128) : 64
  test(count+' bridges between two groups of '+n+' diagonals retain both crossings',async () => {
    const rows = [], bridges = [], walks = [], cut = upperArcCut(0)
    const w = 16*n, h = 12*n
    for (let i=0; i<n; i++) {
      const a = [-w,8*i-h], b = [w,8*i+h], c = [3*w,8*i+h], d = [5*w,8*i-h]
      if (!i || i>count) {
        rows.push(span(a,b,0,i ? [] : [cut.p]),span(c,d))
        walks.push(i ? [a,b] : [a,...cut.excursion(b)],[c,d])
        continue
      }
      // Slopes +/-3/4 give a crossing four units inside either slab.
      // All bridges have the same x extent. Adjacent lines miss by
      // more than the one-unit overhang at each end.
      const y = 8*i+h-3, p = [w-4,y], q = [3*w+4,y]
      const s = [w-5,y], t = [3*w+5,y]
      rows.push(span(a,b,0,[p]),span(c,d,0,[q]))
      bridges.push(span(s,t,0,[p,q]))
      walks.push([a,p,s,p,b,p,q,c,q,t,q,d,q,p])
    }
    // Exercise both source orderings for pairs with a bridge.
    await checkForest([...bridges.slice(0,1),cut.row,...rows,...bridges.slice(1)],walks)
  })
}

for (const n of [32,128]) {
  test('four interleaved interior junctions of '+n+' lines with one ARC',async () => {
    const walks = [], cut = upperArcCut(0)
    const groups = [0,64,128,192].map(x => {
      const hub = [x,0], lines = [], right = [], left = []
      for (let i=0; i<n; i++) {
        // y=(3/4+4i)t, t in [-16,16]. For i>=1 and t>=3 the line
        // is above the ARC's maximum y=11. Only the first spoke is cut.
        const h = 12+64*i, a = [x-16,-h], b = [x+16,h]
        const hit = x === 0 && i === 0
        lines.push(span(a,b,0,hit ? [hub,cut.p] : [hub]))
        right.push(hit ? [hub,...cut.excursion(b)] : [hub,b])
        left.push([hub,a])
      }
      // At each hub the clockwise walk visits decreasing slopes twice.
      walks.push(right.reverse().concat(left.reverse()).flat())
      return lines
    })
    // Keep consecutive pairs in different slabs. With rotating order
    // the first line of every eighth round comes from a different hub.
    for (const rotate of [false,true]) {
      const rows = []
      for (let i=0; i<n; i++) {
        const offset = rotate ? Math.floor(i/8) : 0
        for (let j=0; j<4; j++) rows.push(groups[(j+offset)%4][i])
      }
      rows.unshift(cut.row)
      await checkForest(rows,walks)
    }
  })
}
