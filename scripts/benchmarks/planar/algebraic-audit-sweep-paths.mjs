// Enumerate smooth turns by following the unique CCW orientation of
// each circular atom. A signed class can supply several continuations.
// Only positive certificates are drawn from this bounded search.
export function sweepPaths(graph,turns,labels) {
  const starts=new Map(),at=h=>graph.edges[h>>1][h%2?'to':'from']
  for (const [i,k] of turns.entries()) if (k) {
    const h=2*i+Number(k<0),l=labels[h]
    if (!starts.has(l)) starts.set(l,[])
    starts.get(l).push(h)
  }
  const seen=new Set(),path=[],cycles=[]
  let work=0
  // Explicit frames let a single long circle close without either a
  // 64-edge cutoff or dependence on the runtime's call stack size.
  // The work/count budgets still apply to branching networks.
  for (const list of starts.values()) for (const first of list) {
    const stack=[]
    function enter(h) {
      work++
      seen.add(at(h))
      path.push(h)
      const end=at(h^1),need=-labels[h^1]
      if (end===at(first) && path.length>=3 && need===labels[first]) cycles.push(path.slice())
      stack.push({end,choices:seen.has(end)?[]:starts.get(need)??[],index:0})
    }
    enter(first)
    while (stack.length) {
      if (work>=200000 || cycles.length>=256) return cycles
      const frame=stack.at(-1)
      if (frame.index===frame.choices.length) {
        stack.pop()
        seen.delete(at(path.pop()))
      } else {
        const j=frame.choices[frame.index++]
        if (j>first && at(j)===frame.end) enter(j)
      }
    }
  }
  return cycles
}

// A family of three-arc circles with a common tangent at one pole.
// A CCW circuit leaves the pole along one arm and encloses the disk
// on its left. Within an arm, a smaller radius turns further CCW.
// Read the order from the walks. For an outgoing ray h, the successor
// of its twin in the left-face walk is the clockwise neighbor of h.
// Assign integer radii in that order, up to a common factor 25/8.
export function triangleFan(graph,turns,labels,paths) {
  const {points,edges,walks}=graph
  const count=paths.length
  if (count<3 || points.length!==2*count+1 || edges.length!==3*count ||
    paths.some(p=>p.length!==3)) return null
  const at=h=>edges[h>>1][h%2?'to':'from']
  const degree=points.map(()=>0)
  for (const {from,to} of edges) {
    degree[from]++
    degree[to]++
  }
  const pole=degree.indexOf(2*count)
  if (pole<0 || degree.some((d,i)=>i!==pole && d!==2)) return null
  const loops=new Map()
  for (const path of paths) {
    const start=path.findIndex(h=>at(h)===pole)
    if (start<0) return null
    const ring=path.slice(start).concat(path.slice(0,start))
    loops.set(ring[0],ring)
  }
  if (new Set(paths.flat().map(h=>h>>1)).size!==edges.length) return null
  const next=new Map()
  for (const walk of walks) for (const [i,h] of walk.entries()) {
    if (at(h^1)===pole) next.set(h^1,walk[(i+1)%walk.length])
  }
  const start=new Set(loops.keys())
  for (const h of loops.keys()) start.delete(next.get(h))
  const image=points.map(()=>[0,0]),bulges=turns.map(k=>Math.sign(k)/2)
  for (const first of start) {
    let rank=0
    for (let h=first;loops.has(h);h=next.get(h)) {
      const [,mid,last]=loops.get(h)
      loops.delete(h)
      const scale=Math.sign(labels[h])*(++rank)
      image[at(mid)]=[3*scale,4*scale]
      image[at(last)]=[-3*scale,4*scale]
      bulges[mid>>1]*=1.5
    }
  }
  if (loops.size || new Set(image.map(p=>p.join())).size!==image.length) return null
  return {points:image,bulges}
}

// Realize two tangent circles, or one circle touching an open cap.
// In local coordinates two tips (±3,4) and the origin trace three
// arcs with magnitudes 1/2,3/4,1/2 on a circle of radius 25/8.
// The tangent at the origin is horizontal. Signs locate the arms
// on its two sides. Try both nesting orders and four rotations.
// Only an independently checked embedding can be accepted.
export function* trianglePairs(graph,base,turns,labels) {
  const {edges,points}=graph
  if (points.length!==5 || ![5,6].includes(edges.length) || turns.includes(0)) return
  const center=points.findIndex((_,v)=>edges.filter(e=>e.from===v || e.to===v).length===4)
  if (center<0) return
  const arms=[],links=[]
  const bulges=edges.map(({from,to},i)=>{
    const sign=Math.sign(turns[i])
    if (from===center || to===center) {
      const end=Number(to===center),h=2*i+end
      const x=Math.sign(labels[h])
      arms.push({id:end?from:to,x:3*x,y:4*sign*x*(end?-1:1)})
      return sign/2
    }
    links.push([from,to])
    return sign*0.75
  })
  if (new Set(arms.map(a=>a.id)).size!==4 || links.length<1) return
  const pivot=base.points[center],bits=new DataView(new ArrayBuffer(8))
  bits.setFloat64(0,Math.max(...pivot.map(Math.abs)))
  const step=2**Math.max(-1074,(bits.getUint16(0)>>4)-1073)
  const gap=Math.max(...base.points.flatMap(p=>p.map((x,d)=>Math.abs(x-pivot[d]))))
  const scale=Math.min(2**970,Math.max(step,2**(Math.floor(Math.log2(gap))-3)))
  const centerGrid=pivot.map(t=>Math.round(t/scale))
  const first=new Set(links[0])
  for (const sizes of [[1,1],[2,1],[1,2]]) for (let j=0;j<4;j++) {
    const image=points.map(()=>centerGrid.slice())
    for (const {id,x,y} of arms) {
      const u=[x,-y,-x,y][j],v=[y,x,-y,-x][j]
      const k=sizes[Number(!first.has(id))]
      image[id][0]+=u*k
      image[id][1]+=v*k
    }
    const positions=image.map(p=>p.map(t=>t*scale || 0))
    if (new Set(positions.map(p=>p.join())).size!==5 ||
      positions.some(p=>!p.every(Number.isFinite))) continue
    yield {points:positions,bulges}
  }
}
