import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditTopology} from './algebraic-audit-topology.mjs'
import {checkNetwork} from './algebraic-network-check.mjs'

const point = (x, y, u=0n, v=0n, r=0n, w=1n) => ({x,y,u,v,r,w})
const edge = (from, to) => ({from,to})
const face = (shell, ...holes) => ({shell,holes})

test('Euler counts include empty space and disconnected trees', () => {
  const g = {edges:[],walks:[],faces:[face(null)]}
  assert.deepEqual(auditTopology(g,[],[]),
    {vertices:0, edges:0, halfEdges:0, walks:0, faces:1, components:0})
  const points = [0n,1n,3n,4n].map(x => point(x,0n))
  const curves = [{dx:1n,dy:0n},{dx:-1n,dy:0n}]
  g.edges = [edge(0,1),edge(3,2)]
  g.walks = [[1,0],[2,3]]
  g.faces = [face(null,1,0)]
  const audit = () => auditTopology(g,points,curves)
  assert.equal(audit().components,2)
  assert.throws(() => auditTopology(g,[...points,point(5n,0n)],curves),/isolated/)
  g.faces.push(face(1))
  assert.throws(audit,/Euler/)
  g.faces.pop()
  g.walks.pop()
  assert.throws(audit,/walk count/)
})

test('a tangent line, full circle, reversed bulge and clockwise quarter share a fan', () => {
  const full = {center:[0,0,0],radius:2,clockwise:false}
  const arc = {center:[3,0,0],radius:1,clockwise:true,startAngle:Math.PI,endAngle:Math.PI/2}
  const raw = [full,[2,0,1,0,0],[0,0,1,2,0],[2,-2,0,2,2],arc]
  const points = [point(2n,0n),point(-2n,0n),point(0n,0n),point(2n,-2n),
    point(2n,2n),point(3n,1n)]
  const outer = {cx:0n,cy:0n,d:1n,turn:1}
  const inner = {cx:7n,cy:0n,d:7n,turn:1}
  const line = {dx:0n,dy:1n}
  const curves = [outer,outer,{...inner,turn:-1},inner,line,line,{cx:3n,cy:0n,d:1n,turn:-1}]
  const span = (from,to,source,reverse=false,half) =>
    ({from,to,uses:[half === undefined ? {source,reverse} : {source,reverse,half}]})
  // At (2,0) the two vertical directions have signed curvatures
  // [-1,0,1/2,1] upward and [-1,-1/2,0] downward.
  const g = {
    schema:'kjdraw.algebraic-network.v1',exponent:0,
    sources:raw.map(s => Array.isArray(s)
      ? {start:[s[0],s[1],0],end:[s[3],s[4],0],bulge:s[2]} : s),
    points:JSON.parse(JSON.stringify(points,(_,v) => typeof v === 'bigint' ? String(v) : v)),
    angleBounds:[{source:4,start:0,end:5,startExact:true,endExact:true,bits:96}],
    edges:[span(0,1,0,false,1),span(1,0,0,false,0),span(2,0,1,true),span(2,0,2),
      span(3,0,3),span(0,4,3),span(0,5,4,false,0)],
    walks:[[5,6],[0,2,7,4],[1,10,11,12,13,9,8,3]],
    faces:[face(null,2),face(1),face(0)],
  }
  const audit = () => auditTopology(g,points,curves)
  const summary = audit()
  assert.deepEqual(JSON.parse(JSON.stringify(summary)),summary)
  assert.equal(summary.components,checkNetwork(raw,g).components)
  g.walks[2] = [1,12,13,10,11,9,8,3]
  assert.throws(audit,/left turn/)
  assert.throws(() => checkNetwork(raw,g),/left turn/)
})

test('a determinant below binary64 resolution changes sign at successive Pell fractions', () => {
  // At (sqrt(2),0), the CCW tangent vectors are (-1,sqrt(2)) and
  // (-2,sqrt(2)+p/q). Their determinant has sign opposite to p^2-2q^2.
  let p = 1n, q = 0n
  for (let i=1;i<=81;i++) {
    ;[p,q] = [p+2n*q,p+q]
    if (i<80) continue
    const k = 16n*q*q
    // Short circular branches with tan(sweep/2) = 1/k.
    const tip = (cx,h) => point(2n*cx-2n*k*h*q,-2n*h*q-2n*k*cx,
      (k*k-1n)*q,2n*k*q,2n,(k*k+1n)*q)
    const points = [point(0n,0n,1n,0n,2n),tip(0n,1n),tip(-p,2n),point(2n,0n)]
    const curves = [{cx:0n,cy:-1n,d:1n,turn:1},{cx:-p,cy:-2n*q,d:q,turn:1},{dx:1n,dy:0n}]
    const orders = [[4,5,2,3,0,1],[4,5,0,1,2,3]]
    if (p*p > 2n*q*q) orders.reverse()
    const g = {edges:[edge(0,1),edge(0,2),edge(0,3)],walks:[orders[0]],faces:[face(null,0)]}
    auditTopology(g,points,curves)
    g.walks[0] = orders[1]
    assert.throws(() => auditTopology(g,points,curves),/left turn/)
  }
})

test('a cyclic walk covers each directed edge once and uses every local adjacency', () => {
  const points = [point(0n,0n),point(1n,0n),point(0n,1n),point(-1n,0n)]
  const curves = [{dx:1n,dy:0n},{dx:0n,dy:1n},{dx:-1n,dy:0n}]
  const g = {edges:[edge(0,1),edge(0,2),edge(0,3)],walks:[[1,4,5,2,3,0]],faces:[face(null,0)]}
  const audit = () => auditTopology(g,points,curves)
  audit()
  for (const [walk,why] of [
    [[0,1,2,3,4,5],/left turn/], [[0,1,4,5],/unwalked/],
    [[0,1,4,5,4,5],/reused/], [[0,4,1,5,2,3],/disconnected/],
    [[0,1,4,5,2,'3'],/invalid half-edge/], [[0,1,4,5,2,6],/invalid half-edge/],
    [[],/invalid walk/],
  ]) assert.throws(() => auditTopology({...g,walks:[walk]},points,curves),why)
  curves[1] = {dx:9n,dy:0n}
  assert.throws(audit,/indistinguishable/)
  curves[1] = {dx:0n,dy:0n}
  assert.throws(audit,/zero tangent/)
})

test('walks have unique face owners and each component has one exterior walk', () => {
  const points = [point(-1n,0n),point(1n,0n),point(3n,0n),point(4n,0n)]
  const circle = {cx:0n,cy:0n,d:1n,turn:1}
  const curves = [circle,circle,{dx:1n,dy:0n}]
  const g = {edges:[edge(0,1),edge(1,0),edge(2,3)],walks:[[0,2],[3,1],[4,5]],
    faces:[face(null,1,2),face(0)]}
  auditTopology(g,points,curves)
  for (const [faces,why] of [
    [[face(null,1,2),face(1)],/assigned twice/],
    [[face(null,1,1),face(0)],/assigned twice/],
    [[face(null,1),face(0)],/unassigned/],
    [[face(null,1,0),face(2)],/multiple exterior/],
    [[face(0,1,2),face(0)],/unbounded/],
    [[face(null,1,2),face(null)],/invalid face walk/],
    [[face(null,1,3),face(0)],/invalid face walk/],
  ]) assert.throws(() => auditTopology({...g,faces},points,curves),why)
})
