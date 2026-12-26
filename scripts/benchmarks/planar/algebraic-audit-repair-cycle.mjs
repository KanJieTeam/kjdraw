function gcd(a,b) {
  while (b) [a,b]=[b,a%b]
  return a<0n?-a:a
}

// Multiply a primitive ray by p/q up to positive scale,
// conjugating the multiplier on the inverse sheet.
function advance(ray,p,q,inverse) {
  const a=p.x*q.x+p.y*q.y,b=p.y*q.x-p.x*q.y
  if (!b) return a>0n?ray:{x:-ray.x,y:-ray.y}
  const c=inverse?-b:b
  const x=a*ray.x-c*ray.y,y=c*ray.x+a*ray.y
  // Multiplying back by the conjugate shows gcd(x,y) divides a²+b².
  // Start there to avoid Euclid on two potentially long path products.
  const g=gcd(x,gcd(y,a*a+b*b))
  return {x:x/g,y:y/g}
}

// Remove the common tree prefix. The cycle is simple in the lifted
// graph, which has only two copies of each link.
function witness(from,to,step) {
  const left=[],right=[]
  while (from!==to) {
    if (from.depth>=to.depth) {
      left.push(from.step)
      from=from.parent
    } else {
      right.push(-to.step)
      to=to.parent
    }
  }
  return {kind:'cycle rotation',steps:left.reverse().concat(step,right)}
}

// State h represents R_(h>>1) raised to the outgoing exponent s_h.
// A link h -> j multiplies this state by z_h/z_j, and h^1 -> j^1
// uses its conjugate. Thus closed walks here have exponent +1, even
// when they combine two exponent -1 walks in the original component.
export function cycleObstruction(directions,links) {
  const adjacent=new Map()
  function add(h,step) {
    const e=h>>1
    if (!adjacent.has(e)) adjacent.set(e,[])
    adjacent.get(e).push(step)
  }
  for (const [i,[h,j]] of links.entries()) {
    add(h,i+1)
    add(j,-i-1)
  }
  if (!links.length || links.length<adjacent.size) return null

  // For a connected component the other sheet is either reachable
  // or an identical conjugated copy. One breadth-first search suffices.
  const tree=new Map([[links[0][0],{depth:0,ray:{x:1n,y:0n}}]])
  for (const [state,from] of tree) {
    for (const step of adjacent.get(state>>1)) {
      const [a,b]=links[Math.abs(step)-1]
      const h=step>0?a:b,j=step>0?b:a
      const inverse=state!==h,next=inverse?j^1:j
      const to=tree.get(next)
      if (to && !to.ray) continue
      const ray=advance(from.ray,directions[h],directions[j],inverse)
      if (!to) tree.set(next,{depth:from.depth+1,parent:from,step,ray})
      else if (ray.x!==to.ray.x || ray.y!==to.ray.y) return witness(from,to,step)
    }
    // Only the frontier needs the exact products. Keep parent links for replay.
    from.ray=null
  }
  return null
}
