// Compare tangent lines at each vertex of a verified network and projection.
import {binary,ensure,sign,surd} from './algebraic-audit-geometry.mjs'
import {rotationRays} from './algebraic-audit-rotation-rays.mjs'

const integerRay=(x,y)=>({x,y,u:0n,v:0n,r:0n})

function roundedRays(edges,{points,bulges}) {
  const nodes=points.map(([x,y])=>[binary(x),binary(y)])
  const rays=[]
  for (const [i,{from,to}] of edges.entries()) {
    // Align the four coordinates before subtracting, on a grid local to D.
    const [ax,ay]=nodes[from],[bx,by]=nodes[to]
    const base=Math.min(ax[1],ay[1],bx[1],by[1])
    const lift=([n,e])=>n<<BigInt(e-base)
    const dx=lift(bx)-lift(ax),dy=lift(by)-lift(ay)
    ensure(dx || dy,'zero rounded tangent chord')

    // For bulge p/q, rotate D by -2 atan(p/q) and clear q²+p².
    // Reversal negates both D and p, so the -m J D term stays fixed.
    const [n,e]=binary(bulges[i])
    const p=n<<BigInt(Math.max(0,e)),q=1n<<BigInt(Math.max(0,-e))
    const z=q*q-p*p,m=2n*p*q
    const x=z*dx,y=z*dy,u=m*dy,v=-m*dx
    rays.push(integerRay(x+u,y+v),integerRay(-x+u,-y+v))
  }
  return rays
}

function determinant(a,b) {
  // Rays at a common vertex use the same radical, including square r.
  const d=a.x*b.y-a.y*b.x,r=a.r
  if (!r) return sign(d)
  return surd(d+r*(a.u*b.v-a.v*b.u),
    a.x*b.v+a.u*b.y-a.y*b.u-a.v*b.x,r)
}

function labels(fans,rays) {
  // Fold opposite rays into [0, pi). Within that interval the determinant
  // orders tangent lines. Break ties by half-edge id to put the minimum first.
  const side=rays.map(({x,y,u,v,r})=>surd(y,v,r)||surd(x,u,r))
  const compare=(a,b)=>-side[a]*side[b]*determinant(rays[a],rays[b]) || a-b
  const result=new Array(rays.length)
  for (const fan of fans) {
    fan.sort(compare)
    let first
    for (const h of fan) {
      if (first===undefined || determinant(rays[first],rays[h])) first=h
      result[h]=side[first]*side[h]*(first+1)
    }
  }
  return result
}

function fansOf(graph) {
  const fans=graph.points.map(()=>[])
  for (const [i,{from,to}] of graph.edges.entries()) {
    fans[from].push(2*i)
    fans[to].push(2*i+1)
  }
  return fans
}

export function projectedLabels(graph,projection) {
  return labels(fansOf(graph),roundedRays(graph.edges,projection))
}

export function originalLabels(raw,graph,network) {
  return labels(fansOf(graph),rotationRays(raw,graph,network.gridExponent))
}

export function tangentData(raw,graph,network,projection) {
  const fans=fansOf(graph)
  const original=rotationRays(raw,graph,network.gridExponent)
  const projected=roundedRays(graph.edges,projection)
  return {original,projected,labels:{before:labels(fans,original),after:labels(fans,projected)}}
}

export function tangentLabels(raw,graph,network,projection) {
  return tangentData(raw,graph,network,projection).labels
}
