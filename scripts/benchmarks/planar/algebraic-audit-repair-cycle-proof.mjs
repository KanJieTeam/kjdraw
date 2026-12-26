import {ensure} from './algebraic-audit-geometry.mjs'

function field(object,key) {
  const desc=Object.getOwnPropertyDescriptor(object,key)
  ensure(desc?.enumerable && Object.hasOwn(desc,'value'),'invalid cycle proof field')
  return desc.value
}

// Express the outgoing tangent in the source chord frame, then read
// its coordinates in the destination frame by dot and cross products.
// Odd ends use the inverse rotation. Omitting the two chord lengths
// multiplies both transported basis vectors by the same positive scale.
function transport([c,s],a,b,h,j) {
  const t=h&1?-s:s
  const x=a.x*c-a.y*t,y=a.y*c+a.x*t
  const dot=b.x*x+b.y*y,cross=b.x*y-b.y*x
  return [dot,j&1?-cross:cross]
}

export function verifyCycleObstruction(directions,links,proof) {
  ensure(proof && typeof proof==='object' && !Array.isArray(proof) &&
    Reflect.ownKeys(proof).length===2 && field(proof,'kind')==='cycle rotation',
    'invalid cycle proof')
  const steps=field(proof,'steps')
  ensure(Array.isArray(steps) && steps.length>0 && steps.length<=2*links.length &&
    Reflect.ownKeys(steps).length===steps.length+1,'invalid cycle steps')

  let first,current,u=[1n,0n],v=[0n,1n]
  for (let i=0;i<steps.length;i++) {
    const step=field(steps,i)
    ensure(Number.isSafeInteger(step) && step!==0 && Math.abs(step)<=links.length,
      'invalid cycle link')
    const [a,b]=links[Math.abs(step)-1]
    const h=step>0?a:b,j=step>0?b:a
    // Either end of the same arc shares the stored rotation.
    const edge=Math.floor(h/2)
    if (!i) first=edge
    else ensure(current===edge,'disconnected cycle walk')
    current=Math.floor(j/2)
    u=transport(u,directions[h],directions[j],h,j)
    v=transport(v,directions[h],directions[j],h,j)
  }
  ensure(current===first,'open cycle walk')

  // A reflection has a fixed axis. A direct similarity preserves a
  // directed ray only if its first column points along positive x.
  ensure(v[0]===-u[1] && v[1]===u[0],'cycle is a reflection')
  ensure(u[1]!==0n || u[0]<0n,'identity cycle rotation')
  return true
}
