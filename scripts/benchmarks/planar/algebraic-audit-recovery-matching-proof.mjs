import {isProxy} from 'node:util/types'

function check(ok,reason) {
  if (!ok) throw new Error('invalid vertex assignment: '+reason)
}

// Read only own data properties. A hole, inherited value or getter cannot
// supply an entry, even if some other key keeps the property count correct.
function field(object,key) {
  const desc=Object.getOwnPropertyDescriptor(object,key)
  check(desc?.enumerable && Object.hasOwn(desc,'value'),'missing or invalid field '+key)
  return desc.value
}

function checkArray(value,name) {
  check(!isProxy(value) && Array.isArray(value) &&
    Reflect.ownKeys(value).length===value.length+1,name)
}

// Positive binary64 words increase by one between consecutive values.
// Negating the magnitude's word on the negative side makes both zeros
// rank 0, with the two least subnormals at ranks -1 and 1.
const view=new DataView(new ArrayBuffer(8))
function rank(value) {
  check(Number.isFinite(value),'non-finite coordinate')
  view.setFloat64(0,Math.abs(value))
  const magnitude=view.getBigUint64(0)
  return value<0 ? -magnitude : magnitude
}
const last=rank(Number.MAX_VALUE)

function readPoint(points,i) {
  const pair=field(points,i)
  checkArray(pair,'coordinate pair')
  check(pair.length===2,'coordinate count')
  return [rank(field(pair,0)),rank(field(pair,1))]
}

const key=(x,y)=>x+','+y

function checkAssigned(points,images) {
  checkArray(images,'assigned points')
  check(images.length===points.length,'assignment length')
  const occupied=new Set()
  for (let i=0;i<points.length;i++) {
    const [x,y]=readPoint(points,i),[u,v]=readPoint(images,i)
    check(x-1n<=u && u<=x+1n && y-1n<=v && v<=y+1n,'outside neighborhood at '+i)
    const image=key(u,v)
    check(!occupied.has(image),'repeated image at '+i)
    occupied.add(image)
  }
}

function checkCrowded(points,vertices) {
  checkArray(vertices,'Hall witness')
  check(vertices.length>0 && vertices.length<=points.length,'Hall witness size')
  const subset=new Set()
  for (let i=0;i<vertices.length;i++) {
    const vertex=field(vertices,i)
    check(Number.isSafeInteger(vertex) && vertex>=0 && vertex<points.length,'vertex index')
    check(!subset.has(vertex),'repeated vertex index')
    subset.add(vertex)
  }

  const union=new Set()
  for (let i=0;i<points.length;i++) {
    const [x,y]=readPoint(points,i) // Validate even the vertices outside the witness.
    if (!subset.has(i)) continue
    for (let u=x-1n;u<=x+1n;u++) {
      if (u < -last || u>last) continue
      for (let v=y-1n;v<=y+1n;v++) {
        if (v>=-last && v<=last) union.add(key(u,v))
      }
    }
    // The union can only grow. Equality already refutes this witness.
    check(union.size<subset.size,'Hall inequality is not strict')
  }
}

// Certifies only vertex separation on the finite one-step grid.
export function verifyAssignment(points,proof) {
  checkArray(points,'input points')
  check(proof && typeof proof==='object' && !isProxy(proof) && !Array.isArray(proof) &&
    Reflect.ownKeys(proof).length===2,'proof record')
  const proto=Object.getPrototypeOf(proof)
  check(proto===Object.prototype || proto===null,'proof prototype')
  const kind=field(proof,'kind')
  if (kind==='assigned') checkAssigned(points,field(proof,'points'))
  else if (kind==='crowded') checkCrowded(points,field(proof,'vertices'))
  else throw new Error('invalid vertex assignment: proof kind')
  return true
}
