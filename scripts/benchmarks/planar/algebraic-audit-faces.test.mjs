import test from 'node:test'
import assert from 'node:assert/strict'
import {point,chord,circle} from './algebraic-audit-geometry.mjs'
import {auditFaces} from './algebraic-audit-faces.mjs'

// Independent fixture with a purely vertical component and two nested
// disks. All degrees, walks and Euler counts survive a wrong owner.
function nested(scale) {
  const points=[],refs=[],edges=[]
  const walks=[[0,2],[1,3],[4,6],[5,7],[8,9]]
  const faces=[{shell:null,holes:[1]},{shell:0,holes:[3]},{shell:2,holes:[4]}]
  function add(s,from,to) {
    refs.push({s,lo:points[from],hi:points[to],dir:1})
    edges.push({from,to})
  }
  for (const r of [5n,3n]) {
    const i=points.length,s=circle(0n,0n,scale,r*r)
    points.push(point(r,0n,scale),point(-r,0n,scale))
    add(s,i,i+1)
    add(s,i+1,i)
  }
  points.push(point(0n,-1n,scale),point(0n,1n,scale))
  add(chord(point(0n,-1n),point(0n,1n),0),4,5)
  const g={points,edges,walks,faces}
  const audit=()=>auditFaces(g,points,refs,[...new Set(refs.map(ref=>ref.s))])
  return {g,audit}
}

test('sections certify exterior walks even when coordinates need thousands of bits',()=>{
  for (const scale of [1n,1n<<2200n]) {
    const {g,audit}=nested(scale)
    const ev=audit()
    assert.deepEqual(ev.exterior,[1,3,4])
    assert.deepEqual(ev.witnesses.map(w=>w.axis),['x','y'])
    assert.equal(ev.witnesses[1].before.length,5)
    assert.deepEqual(JSON.parse(JSON.stringify(ev)),ev)
    g.faces[1].holes.push(g.faces[2].holes.pop())
    assert.throws(audit,/ownership/)
  }
})

test('shell and hole swaps preserve incidence and counts but fail transverse ownership',()=>{
  const {g,audit}=nested(1n)
  g.faces[1].holes=[2]
  g.faces[2].shell=3
  assert.throws(audit,/ownership|exterior/)
})
