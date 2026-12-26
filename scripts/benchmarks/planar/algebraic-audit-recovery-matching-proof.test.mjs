import {test} from 'node:test'
import assert from 'node:assert/strict'
import {verifyAssignment} from './algebraic-audit-recovery-matching-proof.mjs'

const assigned=points=>({kind:'assigned',points})
const crowded=vertices=>({kind:'crowded',vertices})
const indices=n=>Array.from({length:n},(_,i)=>i)
const accept=(points,proof)=>assert.equal(verifyAssignment(points,proof),true)
const reject=(points,proof)=>assert.throws(()=>verifyAssignment(points,proof),/invalid vertex assignment/)
const tiny=Number.MIN_VALUE,max=Number.MAX_VALUE

test('both signs of zero share nine images and a strict ten-vertex obstruction',()=>{
  accept([],assigned([]))
  const points=indices(10).map(i=>i%2 ? [-0,0] : [0,-0])
  const axis=[-tiny,0,tiny]
  accept(points.slice(1),assigned(axis.flatMap(x=>axis.map(y=>[x,y]))))
  reject(points.slice(0,2),assigned([[-0,0],[0,-0]]))
  accept([[tiny,-tiny]],assigned([[-0,0]]))
  reject([[tiny,0]],assigned([[-tiny,0]]))
  reject(points,crowded(indices(9)))
  accept(points,crowded(indices(10)))
})

test('each exact component may move one step across unequal spacings',()=>{
  const e=Number.EPSILON,lo=1-e/2,hi=1+e
  const center=Object.freeze([1,-1])
  const points=Object.freeze([center,center])
  accept(points,assigned([[lo,-hi],[hi,-lo]]))
  reject([[lo,-hi],[hi,-lo]],assigned([[1,-1],[1,-1]]))
  for (const p of [[1-e,-1],[1+2*e,-1],[1,-1+e],[1,-1-2*e]])
    reject([center],assigned([p]))
  reject([[1,2],[2,1]],assigned([[2,1],[1,2]]))
  const normal=2**-1022
  accept([[normal,-normal]],assigned([[normal-tiny,-normal+tiny]]))
  reject([[normal,0]],assigned([[normal-2*tiny,0]]))
})

test('finite endpoints leave only four corner images and six side images',()=>{
  const prev=max-2**971
  accept([[max,-max]],assigned([[prev,-prev]]))
  reject([[max,-max]],assigned([[Infinity,-max]]))
  reject([[max,-max]],assigned([[max,-Infinity]]))
  for (const [center,size] of [[[max,-max],4],[[-max,1],6],[[0,max],6]]) {
    const points=Array(size+1).fill(center)
    reject(points,crowded(indices(size)))
    accept(points,crowded(indices(size+1)))
  }
})

test('Hall counts the union for precisely the supplied subset',()=>{
  // Two adjacent centers cover four columns and three rows together.
  const points=[[7,7],...indices(13).map(i=>[i%2 ? tiny : 0,0])]
  const subset=indices(14).slice(1).reverse()
  accept(points,crowded(subset))
  reject(points,crowded(subset.slice(1)))
  reject(points,crowded(indices(14)))
  reject([...points,[NaN,0]],crowded(subset))
})

test('Hall indices must be distinct integers in range',()=>{
  const points=Array(11).fill([0,0])
  // Dropping an invalid entry would still leave a genuine obstruction.
  accept(points,crowded(indices(10)))
  for (const bad of [-1,11,0.5,NaN,Infinity,2**32,'10',10n,null,true,0,-0])
    reject(points,crowded([...indices(10),bad]))
  for (const bad of [null,{},[],new Array(10),new Uint8Array(10),indices(12)])
    reject(points,crowded(bad))
})

test('coordinates and proof records must have the declared shape',()=>{
  const points=[[0,0]],proof=assigned(points)
  for (const bad of [null,{},new Array(1),[null],[[0]],[[0,0,0]],[[,0]],
    [new Float64Array(2)],...['0',0n,false,NaN,Infinity,-Infinity,null].map(x=>[[0,x]])]) {
    reject(bad,proof)
    reject(points,assigned(bad))
  }
  for (const bad of [null,[],{},assigned([]),assigned([...points,[1,1]]),
    {kind:'assigned',vertices:[0]},{kind:'crowded',points},{kind:'other',points},
    {...proof,vertices:[]},{...proof,[Symbol()]:1},Object.create(proof)])
    reject(points,bad)
})

test('holes, extra keys and executable properties cannot supply data',()=>{
  const points=[[0,0]],proof=assigned(points)
  const trap=()=>assert.fail('unexpected property access')
  const hole=Object.assign(new Array(1),{extra:[0,0]})
  Object.setPrototypeOf(hole,points)
  reject(hole,proof)
  reject(points,assigned([Object.assign([0,0],{extra:true})]))
  reject(points,Object.defineProperty({...proof},'kind',{get:trap}))
  reject([Object.defineProperty([0,0],1,{get:trap})],proof)
  reject(points,assigned(new Proxy(points,{ownKeys:trap})))
  reject(points,new Proxy(proof,{getOwnPropertyDescriptor:trap}))
  reject(Array(10).fill([0,0]),crowded(Object.defineProperty(indices(10),3,{get:trap})))
})
