// Independent finite check on a certified projection and its original
// signed labels. New parallels and the embedding are outside this check.
const view=new DataView(new ArrayBuffer(8))
const unit=1n<<52n
function magnitude(x) {
  view.setFloat64(0,Math.abs(x))
  return view.getBigUint64(0)
}

// Signed integer times a power of two, including subnormals.
function dyadic(word,negative) {
  if (!word) return [0n,0]
  const field=Number(word>>52n)
  const n=(word&(unit-1n))+(field?unit:0n)
  return [negative?-n:n,(field||1)-1075]
}

function chord(a,b) {
  const parts=[...a,...b].map(x=>dyadic(magnitude(x),x<0))
  const grid=Math.min(...parts.map(([,e])=>e))
  const [x,y,u,v]=parts.map(([n,e])=>n<<BigInt(e-grid))
  return [u-x,v-y]
}

// The same index at either end denotes the same stored bulge. Reversing
// an edge negates its outgoing bulge but leaves the magnitude order alone.
function candidates(x,y,k) {
  if (!k) return [[x,y]]
  const center=magnitude(k),rays=[]
  for (const word of [center,center-1n,center+1n]) {
    if (!word || word>=2047n*unit) continue
    const [n,e]=dyadic(word,k<0)
    const p=n<<BigInt(Math.max(e,0)),q=1n<<BigInt(Math.max(-e,0))
    // Apply the half-angle factor q - i p twice, up to positive scale.
    const u=q*x+p*y,v=q*y-p*x
    rays.push([q*u+p*v,q*v-p*u])
  }
  return rays
}

const agrees=([x,y],[u,v])=>x*v===y*u && x*u+y*v>0n

export function adjacentPossible({edges},{points,bulges},before) {
  const groups=new Map(),cache=new Array(before.length),done=new Uint8Array(edges.length)
  for (const [h,label] of before.entries()) {
    const id=Math.abs(label)
    if (!groups.has(id)) groups.set(id,[])
    groups.get(id).push(h)
  }

  function rays(h) {
    if (cache[h]) return cache[h]
    const e=h>>1,{from,to}=edges[e]
    const [x,y]=chord(points[from],points[to])
    const sense=(h&1?-1n:1n)*(before[h]<0?-1n:1n)
    return cache[h]=candidates(sense*x,sense*y,h&1?-bulges[e]:bulges[e])
  }

  // A finite bulge turns the chord by -2 atan(k), injective on directed
  // rays. One choice therefore forces at most one match on every other
  // member of its class. Scan each class once per trial, including any
  // members already reached through the other ends of their edges.
  function propagate(seed,index) {
    const chosen=new Map([[seed,index]]),seen=new Set()
    for (const [e,i] of chosen) {
      for (const h of [2*e,2*e+1]) {
        const group=groups.get(Math.abs(before[h]))
        if (group.length===1 || seen.has(group)) continue
        seen.add(group)
        const target=rays(h)[i]
        for (const j of group) {
          if (j===h) continue
          const f=j>>1,k=rays(j).findIndex(ray=>agrees(target,ray))
          if (k<0 || chosen.has(f) && chosen.get(f)!==k) return false
          chosen.set(f,k)
        }
      }
    }
    for (const e of chosen.keys()) done[e]=1
    return true
  }

  // Disjoint components choose their seeds independently. At most three
  // traversals per component, with no pairwise expansion of a large fan.
  for (const group of groups.values()) {
    const h=group[0],seed=h>>1
    if (group.length>1 && !done[seed] && !rays(h).some((_,i)=>propagate(seed,i))) return false
  }
  return true
}
