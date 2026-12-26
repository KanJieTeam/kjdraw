// Distinct binary64 images only. No edge or embedding constraints.
const view=new DataView(new ArrayBuffer(8))

function adjacent(x) {
  if (x===0) return [-Number.MIN_VALUE,Number.MIN_VALUE]
  view.setFloat64(0,x)
  const bits=view.getBigUint64(0),step=x<0?-1n:1n
  view.setBigUint64(0,bits-step)
  const lower=view.getFloat64(0)
  view.setBigUint64(0,bits+step)
  const upper=view.getFloat64(0)
  return [lower,upper].filter(Number.isFinite)
}

export function assignVertices(points) {
  if (!Array.isArray(points)) throw new TypeError('expected an array of points')
  const n=points.length,home=new Array(n),match=new Array(n).fill(null)
  const columns=new Map()

  // Numeric Map keys identify both signs of zero. Each site is one right
  // vertex, shared even across different rounded centers.
  function site(x,y) {
    let column=columns.get(x)
    if (!column) columns.set(x,column=new Map())
    let s=column.get(y)
    if (!s) {
      s={x:x||0,y:y||0,owner:-1,count:0,edges:null}
      column.set(y,s)
    }
    return s
  }

  // Expand only centers reached by the search. Prefer changing one axis.
  function choices(center) {
    if (center.edges) return center.edges
    const {x,y}=center,xs=adjacent(x),ys=adjacent(y),edges=[center]
    for (const u of xs) edges.push(site(u,y))
    for (const v of ys) edges.push(site(x,v))
    for (const u of xs) for (const v of ys) edges.push(site(u,v))
    center.edges=edges
    return edges
  }

  // Reserve one copy of every center before assigning any displaced copy.
  let missing=0
  for (let i=0;i<n;i++) {
    const p=points[i]
    if (!Array.isArray(p) || p.length!==2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      throw new TypeError(`expected a finite coordinate pair at vertex ${i}`)
    }
    const s=home[i]=site(p[0],p[1])
    s.count++
    if (s.count===1) {
      s.owner=i
      match[i]=s
    } else missing++
  }

  // Hopcroft-Karp layers count matched hops from any unmatched vertex.
  // First exhaust all paths that leave original singletons in place.
  const level=new Int32Array(n),queue=new Int32Array(n)
  const stack=new Int32Array(n),cursor=new Uint8Array(n)
  let fixed=true
  function layers() {
    level.fill(-1)
    let tail=0,last=Infinity
    for (let i=0;i<n;i++) if (!match[i]) {
      level[i]=0
      queue[tail++]=i
    }
    for (let head=0;head<tail;head++) {
      const i=queue[head]
      if (level[i]>last) break
      for (const s of choices(home[i])) {
        const j=s.owner
        if (j<0) last=level[i]
        else if (level[j]<0 && (!fixed || home[j].count>1)) {
          level[j]=level[i]+1
          queue[tail++]=j
        }
      }
    }
    return last
  }

  // Iterative DFS. Retire both exhausted vertices and completed paths
  // for this phase, so the shortest augmenting paths are disjoint.
  function augment(root,last) {
    let depth=0
    stack[0]=root
    while (depth>=0) {
      const i=stack[depth],edges=home[i].edges
      if (cursor[i]===edges.length) {
        level[i]=-1
        depth--
        continue
      }
      const s=edges[cursor[i]++]
      if (s.owner<0) {
        let free=s
        while (depth>=0) {
          const u=stack[depth--],old=match[u]
          match[u]=free
          free.owner=u
          free=old
          level[u]=-1
        }
        return true
      }
      if (depth<last && level[s.owner]===depth+1) stack[++depth]=s.owner
    }
    return false
  }

  while (missing) {
    const last=layers()
    if (last===Infinity) {
      if (fixed) {
        fixed=false
        continue
      }
      // No free site is reachable. Every neighbor of this left set is
      // owned within it, and the unmatched roots have no site of their own.
      const vertices=[]
      for (let i=0;i<n;i++) if (level[i]>=0) vertices.push(i)
      return {kind:'crowded',vertices}
    }
    cursor.fill(0)
    for (let i=0;i<n;i++) if (level[i]===0 && augment(i,last)) missing--
  }
  return {kind:'assigned',points:match.map(({x,y})=>[x,y])}
}
