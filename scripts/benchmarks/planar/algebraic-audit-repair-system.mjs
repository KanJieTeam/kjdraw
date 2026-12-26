// The original signed tangent labels impose directed equality of the
// projected rays, after multiplying each by its label sign. One unknown
// is the stored bulge of each atom, shared by its two outgoing ends.
// Original lines remain straight. Positions, line/arc types and bulge
// signs stay fixed. First certify the nearest-even projection separately.
import {binary,ensure} from './algebraic-audit-geometry.mjs'
import {solveBulge} from './algebraic-audit-repair-bulge.mjs'
import {pairObstruction} from './algebraic-audit-repair-pair.mjs'
import {cycleObstruction} from './algebraic-audit-repair-cycle.mjs'
import {gridOptions,semicircleGap} from './algebraic-audit-repair-grid.mjs'

function primitive(x,y) {
  let a=x,b=y
  while (b) [a,b]=[b,a%b]
  const g=a<0n?-a:a
  ensure(g,'zero repair chord')
  return {x:x/g,y:y/g}
}

function chord(a,b) {
  const X=[...a,...b].map(binary)
  const base=Math.min(...X.map(x=>x[1]))
  const [p,q,r,s]=X.map(([n,e])=>n<<BigInt(e-base))
  return primitive(r-p,s-q)
}

// Join each signed tangent class by a star. Connectivity propagates
// through both ends of an edge, including through undamaged classes.
export function repairSystem(graph,{points,bulges},{before,after}) {
  const adjacent=graph.edges.map(()=>[]),directions=[],damaged=new Set()
  for (const [edge,{from,to}] of graph.edges.entries()) {
    const d=chord(points[from],points[to])
    for (const h of [2*edge,2*edge+1]) {
      const sense=h&1?-1:1,align=BigInt(sense*Math.sign(before[h]))
      directions.push({x:align*d.x,y:align*d.y,turn:sense*Math.sign(bulges[edge])})
      const first=Math.abs(before[h])-1
      if (first===h) continue
      adjacent[first>>1].push([first,h])
      adjacent[edge].push([h,first])
      if (after[h]!==Math.sign(before[h])*after[first]) damaged.add(edge)
    }
  }
  const visited=new Set(),components=[]
  // A line is fixed. In free components prefer retaining an exact
  // semicircle, then break ties by edge index. Any seed suffices for
  // the exhaustive test over immediate binary64 neighbors.
  const priority=e=>!bulges[e]?0:Math.abs(bulges[e])===1?1:2
  for (const edge of damaged) {
    if (visited.has(edge)) continue
    const members=[edge]
    visited.add(edge)
    let seed=edge
    for (const e of members) {
      const order=priority(e)-priority(seed)
      if (order<0 || !order && e<seed) seed=e
      for (const [,h] of adjacent[e]) if (!visited.has(h>>1)) {
        visited.add(h>>1)
        members.push(h>>1)
      }
    }
    const order=new Set([seed]),processed=new Set(),links=[]
    for (const e of order) {
      // Each star spoke is emitted once, from the earlier edge. Include
      // back edges too so an inconsistent cycle cannot pass as a tree.
      for (const link of adjacent[e]) {
        const next=link[1]>>1
        if (!processed.has(next)) links.push(link)
        order.add(next)
      }
      processed.add(e)
    }
    ensure(order.size===members.length,'disconnected repair component')
    components.push({seed,links})
  }
  return {directions,bulges,components}
}

function tangent({x,y},value) {
  const [n,e]=binary(value)
  const p=n<<BigInt(Math.max(e,0)),q=1n<<BigInt(Math.max(-e,0))
  const z=q*q-p*p,w=2n*p*q
  return primitive(z*x+w*y,z*y-w*x)
}

function attempt({directions},{seed,links},value) {
  const assigned=new Map([[seed,value]])
  const finish=(step,why)=>({values:Array.from(assigned.values()),step,why})
  for (const [step,[h,j]] of links.entries()) {
    const target=tangent(directions[h],h&1?-assigned.get(h>>1):assigned.get(h>>1))
    const other=directions[j],edge=j>>1
    if (assigned.has(edge) || !other.turn) {
      const k=assigned.get(edge)??0
      const actual=tangent(other,j&1?-k:k)
      if (actual.x!==target.x || actual.y!==target.y)
        return finish(step,{kind:other.turn?'cycle conflict':'fixed line'})
      assigned.set(edge,k)
    } else {
      const result=solveBulge(other,target,other.turn)
      if (result.kind!=='exact') return finish(step,result)
      assigned.set(edge,j&1?-result.value:result.value)
    }
  }
  return finish(links.length,null)
}

function seeds(k) {
  if (!k) return [0]
  const view=new DataView(new ArrayBuffer(8))
  view.setFloat64(0,k)
  const word=view.getBigUint64(0)
  const values=[k]
  for (const index of [word-1n,word+1n]) {
    view.setBigUint64(0,index)
    const next=view.getFloat64(0)
    if (next && Number.isFinite(next)) values.push(next)
  }
  return values
}

export function solveSystem(system) {
  const {directions,bulges}=system
  return system.components.map(component=>{
    const {seed,links}=component
    if (bulges[seed]) {
      for (const [step,[h,j]] of links.entries()) {
        const proof=pairObstruction(directions[h],directions[j])
        if (proof) return {seed,step,proof}
      }
      const cycle=cycleObstruction(directions,links)
      if (cycle) return {seed,cycle}
    }
    const trials=seeds(bulges[seed]).map(k=>attempt(system,component,k))
    if (bulges[seed] && trials.every(t=>t.why)) {
      // The first link starts on the seed. Some pairs force a short
      // complete domain, often disjoint from the nearest three values.
      const [h,j]=links[0],grid=gridOptions(directions[h],directions[j])
      if (grid) return {seed,grid,trials:grid.values.map(k=>
        attempt(system,component,Math.sign(bulges[seed])*k))}
      const gap=semicircleGap(directions[h],directions[j])
      if (gap) return {seed,gap,trials}
    }
    return {seed,trials}
  })
}
