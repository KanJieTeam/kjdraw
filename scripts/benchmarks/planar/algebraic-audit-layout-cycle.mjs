// Collapse each signed tangent class to a node. Along an atom a ray
// rotates through 4 atan(k). The outgoing ray at the far end points
// back, so the class representatives acquire one more sign reversal.
// Every directed circuit has to return a ray to its initial direction,
// independently of all coordinates or lengths.
import {binary} from './algebraic-audit-geometry.mjs'
import {choices} from './algebraic-audit-recovery-contact.mjs'

function* circuits(labels) {
  const graph=new Map()
  const node=h=>Math.abs(labels[h])
  for (let h=0;h<labels.length;h++) {
    const v=node(h)
    if (!graph.has(v)) graph.set(v,[])
    graph.get(v).push(h)
  }
  // One shortest return path per edge suffices to find a witness.
  // Failing to find one is not a feasibility claim.
  const seen=new Set()
  for (let h=0;h<labels.length;h+=2) {
    const end=node(h),paths=new Map([[node(h^1),[h]]])
    for (const [v,path] of paths) {
      if (v===end) {
        const id=path.map(j=>j>>1).sort((a,b)=>a-b).join('/')
        if (!seen.has(id)) yield path
        seen.add(id)
        break
      }
      if (path.length===8) continue
      for (const j of graph.get(v)) {
        const next=node(j^1)
        if ((j>>1)!==(h>>1) && !paths.has(next)) paths.set(next,[...path,j])
      }
    }
  }
}

function directions(k,s) {
  const [n,e]=binary(k)
  const p=n<<BigInt(Math.max(e,0)),q=1n<<BigInt(Math.max(-e,0))
  const u=q*q-p*p,v=2n*p*q
  return [s*(u*u-v*v),s*2n*u*v]
}

function key(x,y) {
  let a=x,b=y
  while (b) [a,b]=[b,a%b]
  const d=a<0n?-a:a
  return x/d+'/'+y/d
}

function products(rows,inverse) {
  const out=new Set()
  function visit(i,x,y) {
    if (i===rows.length) out.add(key(x,inverse?-y:y))
    else for (const [u,v] of rows[i]) visit(i+1,x*u-y*v,x*v+y*u)
  }
  visit(0,1n,0n)
  return out
}

export function blockedCircuit(base,initial,labels) {
  for (const path of circuits(labels)) {
    const rows=path.map(h=>{
      const i=h>>1,sign=BigInt(-Math.sign(labels[h])*Math.sign(labels[h^1]))
      const ks=base.bulges[i]?choices(base.bulges[i]):[initial[i]]
      return ks.map(k=>directions(h%2?-k:k,sign))
    })
    const mid=rows.length>>1
    const left=products(rows.slice(0,mid),false)
    const right=products(rows.slice(mid),true)
    if (![...left].some(k=>right.has(k))) return path
  }
  return null
}
