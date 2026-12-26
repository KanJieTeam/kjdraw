// A-B-C-D-E is the CCW rim. Trace both strands clockwise, from C
// through X,E,Y to T and from U through B,X,D,Y to W. The three arcs
// B-U, Y-T and Y-W lie outside the peeled core.
// The chord bearings B->C, E->X, X->D are (8,15), (-1,-4), (3,1).
// Fixing the turns fixes all other bearings. These grid points solve
// the resulting linear closure and crossing constraints in 2^-44 units.
const grid={
  A:[-93894048273100,-54507179337407],
  B:[-23444972850000,-79143696182582],
  C:[0,-35184372088832],
  D:[-30168883209600,14206698860218],
  E:[-42755584413600,17093002700968],
  S:[-11390588470460,-37010655637552],
  R:[-37059005614835,-20204973570052],
  X:[-44687003752350,9367325345968],
  Q:[-9495778513610,39225285878288],
  P:[23735626176480,25457847982408],
  Y:[34411349249730,2743768963408],
  T:[33463267042276,-328711097464],
  U:[24577897019118,-84999825877356],
  V:[-57102280660275,-12808526612007],
  W:[50516541887283,-18159917220613]
}

export function* auxiliaryImages(graph,data) {
  const {at,sign,core,fans,labels,path}=data
  if (path.length!==5) return
  const start=path.findIndex(h=>core[at(h)].length===2)
  if (start<0) return
  const rim=path.slice(start).concat(path.slice(0,start))
  const degrees=[2,3,3,4,4]
  if (rim.some((h,i)=>sign(h)!==1 || core[at(h)].length!==degrees[i] || !core[at(h)].includes(h) ||
      at(h)!==at(rim.at(i-1)^1) || labels[h]!==-labels[rim.at(i-1)^1])) return

  const circle=new Set(rim.map(h=>h>>1))
  // Recover a peeled continuation from the full fan at B or Y.
  function tail(h) {
    const v=at(h)
    const next=fans[v].filter(j=>!core[v].includes(j) &&
      sign(j)===-sign(h) && labels[j]===-labels[h])
    if (next.length===1 && !core[at(next[0]^1)].length) return next[0]
  }
  // At B and C the sole non-rim core edge starts a clockwise run.
  // At a crossing only the opposite signed ray continues that run.
  function trace(v,n) {
    const run=[]
    for (let i=0;i<n;i++) {
      const next=core[v].filter(h=>!circle.has(h>>1) && sign(h)===-1 &&
        (!i || labels[h]===-labels[run.at(-1)^1]))
      if (next.length!==1) return null
      run.push(next[0])
      v=at(next[0]^1)
    }
    const end=tail(run.at(-1)^1)
    return end===undefined?null:[...run,end]
  }
  const [,b,c]=rim.map(at)
  const first=trace(c,7),second=trace(b,4)
  if (!first || !second) return
  const back=tail(second[0])
  if (back===undefined) return
  second.unshift(back^1)

  // Each repeated letter is one transverse crossing or junction.
  // Require the same vertex and two distinct tangent lines there.
  const points=new Array(graph.points.length),bulges=new Array(graph.edges.length)
  const placed=new Map()
  function place(names,walk,turns) {
    for (const [i,name] of [...names].entries()) {
      const h=walk[i]??(walk.at(-1)^1),v=at(h),line=Math.abs(labels[h])
      if (!line) return false
      const match=placed.get(name)
      if (match) {
        if (match.v!==v || match.line===line) return false
      } else {
        if (points[v]) return false
        placed.set(name,{v,line})
        points[v]=grid[name].map(x=>x*2**-44)
      }
      if (i<walk.length) {
        if (bulges[h>>1]!==undefined) return false
        bulges[h>>1]=(h%2?-1:1)*turns[i]/32
      }
    }
    return true
  }
  // Directed bulge numerators over 32 in traversal order.
  if (!place('ABCDE',rim,[16,8,9,4,16]) ||
      !place('CSRXEQPYT',first,[-4,-8,-4,-4,-8,-8,-4,-8]) ||
      !place('UBVXDYW',second,[-8,-8,-8,-4,-4,-8])) return
  // Leave unrelated components and other branches to populate().
  for (const {v} of placed.values()) if (core[v].some(h=>bulges[h>>1]===undefined)) return
  yield {points,bulges}
}
