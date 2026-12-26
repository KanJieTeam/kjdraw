import assert from 'node:assert/strict'
import {test} from 'node:test'
import {solveBulge} from './algebraic-audit-repair-bulge.mjs'
import {verifyBulge} from './algebraic-audit-repair-bulge-proof.mjs'

const vector=(x,y)=>({x,y})
const east=vector(1n,0n), max=(1n<<8192n)-1n

function fraction(kind,n,d,value) {
  const proof={kind,numerator:String(n),denominator:String(d)}
  if (kind==='exact') proof.value=value
  return proof
}

function check(chord,target,turn,expected) {
  const actual=solveBulge(chord,target,turn)
  assert.deepEqual(actual,expected)
  verifyBulge(chord,target,turn,JSON.parse(JSON.stringify(actual)))
}

test('parallel and antipodal rays take precedence over both turn signs',()=>{
  const chord=vector(-max,max)
  for (const turn of [1,-1]) {
    check(chord,vector(-1n,1n),turn,{kind:'straight'})
    check(chord,vector(1n,-1n),turn,{kind:'antipodal'})
    assert.throws(()=>verifyBulge(chord,vector(-1n,1n),turn,{kind:'antipodal'}))
    assert.throws(()=>verifyBulge(chord,vector(1n,-1n),turn,{kind:'straight'}))
  }
})

test('reversing the target exchanges the minor and major roots, including their signs',()=>{
  const chord=vector(3n,4n), west=vector(-1n,0n)
  const minor=fraction('exact',1n,2n,0.5), major=fraction('exact',-2n,1n,-2)
  check(chord,east,1,minor)
  check(chord,west,-1,major)
  check(chord,vector(4n,-3n),1,fraction('exact',1n,1n,1))
  check(chord,vector(-4n,3n),-1,fraction('exact',-1n,1n,-1))

  // The other root has the requested sign and zero determinant, but T points away.
  for (const [target,turn,other] of [[east,-1,major],[west,1,minor]]) {
    check(chord,target,turn,{kind:'wrong turn'})
    assert.throws(()=>verifyBulge(chord,target,turn,other))
    assert.throws(()=>verifyBulge(chord,target,-turn,other))
    assert.throws(()=>verifyBulge(chord,target,-turn,{kind:'wrong turn'}))
  }
})

test('a unit determinant keeps almost parallel and almost antipodal rays irrational',()=>{
  for (const m of [2n,max]) {
    const chord=vector(m,m-1n)
    for (const turn of [1,-1]) {
      const s=BigInt(turn), target=vector(s*(m-1n),s*(m-2n))
      // |cross| = 1 and |dot| = 2(m-1)^2, so dot^2+1 lies between consecutive squares.
      check(chord,target,turn,{kind:'irrational'})
      check(chord,target,-turn,{kind:'wrong turn'})
      assert.throws(()=>verifyBulge(chord,target,-turn,{kind:'irrational'}))
      for (const kind of ['straight','antipodal','wrong turn'])
        assert.throws(()=>verifyBulge(chord,target,turn,{kind}))
    }
  }
})

test('one-unit perturbations invalidate a rational proof even below binary64 resolution',()=>{
  const chord=vector(3n,4n), scale=1n<<200n
  const half=fraction('exact',1n,2n,0.5)
  check(chord,vector(scale,0n),1,half)
  for (const y of [-1n,1n]) {
    // |chord| = 5 while the target length lies strictly between scale and scale+1.
    const target=vector(scale,y)
    check(chord,target,1,{kind:'irrational'})
    assert.throws(()=>verifyBulge(chord,target,1,half))
  }
})

test('independent positive rescaling preserves the reduced fraction or irrationality',()=>{
  const large=max/4n, power=1n<<8191n
  for (const [a,b] of [[1n,1n],[large,1n],[1n,max],[large,power]]) {
    const target=vector(b,0n)
    check(vector(3n*a,4n*a),target,1,fraction('exact',1n,2n,0.5))
    check(vector(4n*a,-3n*a),target,-1,fraction('non-dyadic',-1n,3n))
    check(vector(a,a),target,1,{kind:'irrational'})
  }
})

// Reflection gives a known solution without extracting roots. Substituting k=n/d
// in T for chord (d,n) yields (1+k^2)(d,-n), a positive multiple of the target.
function ratio(n,d,kind,value) {
  for (const turn of [1,-1]) {
    const y=BigInt(turn)*n, chord=vector(d,y), target=vector(d,-y)
    const proof=fraction(kind,y,d,value===undefined ? undefined : turn*value)
    check(chord,target,turn,proof)
    check(chord,target,-turn,{kind:'wrong turn'})
    assert.throws(()=>verifyBulge(chord,target,-turn,proof))
  }
}

test('the subnormal grid includes its endpoints and both neighbors of the smallest normal',()=>{
  const grid=1n<<1074n, normal=2**-1022, min=Number.MIN_VALUE
  ratio(1n,grid,'exact',min)
  ratio((1n<<52n)-1n,grid,'exact',normal-min)
  ratio(1n,1n<<1022n,'exact',normal)
  ratio((1n<<52n)+1n,grid,'exact',normal+min)
  ratio(1n,2n*grid,'below grid')
  ratio((1n<<53n)-1n,2n*grid,'below grid')
  ratio(1n,1n<<8191n,'below grid')
})

test('53 significant bits survive near one and after removing long runs of trailing zeros',()=>{
  const unit=1n<<53n
  ratio(unit-1n,unit,'exact',1-2**-53)
  ratio(unit+1n,unit,'significand')
  ratio((unit>>1n)+1n,unit>>1n,'exact',1+2**-52)
  ratio(unit,1n,'exact',2**53)
  ratio(unit+1n,1n,'significand')
  ratio(1n<<1023n,1n,'exact',2**1023)
  ratio((unit-1n)<<971n,1n,'exact',Number.MAX_VALUE)
  ratio((unit+1n)<<970n,1n,'significand')
  ratio((1n<<1024n)-1n,1n,'significand')
  ratio(1n<<1024n,1n,'overflow')
})

// wide is odd and 2 modulo 3. Each fraction is already reduced.
const wide=(1n<<2100n)+1n, fine=1n<<1075n
const failures=[
  [wide,3n*fine,'non-dyadic'],
  [wide,fine,'below grid'],
  [wide,fine>>1n,'overflow'],
  [(1n<<2097n)+1n,fine>>1n,'significand'],
]

test('overlapping failures follow denominator, low bit, high bit and width in that order',()=>{
  for (const row of failures) ratio(...row)
  ratio(max,1n,'overflow')
  ratio(max-1n,max,'non-dyadic')
})

test('proofs bind each rational refusal to the exact fraction and first failing condition',()=>{
  for (const [n,d,kind] of [
    [1n,3n,'non-dyadic'],[1n,1n<<1075n,'below grid'],
    [1n<<1024n,1n,'overflow'],[(1n<<53n)+1n,1n<<53n,'significand'],
    ...failures,
  ]) {
    const verify=proof=>verifyBulge(vector(d,n),vector(d,-n),1,proof)
    verify(fraction(kind,n,d))
    for (const other of ['non-dyadic','below grid','overflow','significand']) {
      if (other!==kind) assert.throws(()=>verify(fraction(other,n,d)))
    }
    assert.throws(()=>verify({kind}))
    assert.throws(()=>verify({kind:'irrational'}))
    assert.throws(()=>verify(fraction(kind,n+2n,d)))
    assert.throws(()=>verify(fraction(kind,2n*n,2n*d)))
    assert.throws(()=>verify(fraction('exact',1n,1n,1)))
    assert.throws(()=>verify(fraction('exact',n,d,Number(n)/Number(d))))
  }
})

test('an exact proof requires canonical signed decimals and the exact binary64 value',()=>{
  const verify=proof=>verifyBulge(vector(3n,-4n),east,-1,proof)
  const valid=fraction('exact',-1n,2n,-0.5)
  verify(valid)
  for (const bad of [
    null,[],{},{...valid,extra:0},{kind:'exact',numerator:'-1',denominator:'2'},
    fraction('exact',-2n,4n,-0.5),fraction('exact',1n,-2n,-0.5),
    fraction('exact',1n,2n,0.5),fraction('exact',-1n,4n,-0.25),
    fraction('significand',-1n,2n),{kind:'irrational'},
  ]) assert.throws(()=>verify(bad))
  for (const numerator of [-1,-1n,'-01',' -1','-1.0','-1e0','-0'])
    assert.throws(()=>verify({...valid,numerator}))
  for (const denominator of [2,2n,'02','+2','2 ','0','0x2'])
    assert.throws(()=>verify({...valid,denominator}))
  for (const value of [-0.5-2**-53,-0.5+2**-54,0.5,0,NaN,Infinity,'-0.5'])
    assert.throws(()=>verify({...valid,value}))
})

test('both entry points reject zero vectors, invalid component types, the size limit and bad turns',()=>{
  function reject(chord,target,turn) {
    assert.throws(()=>solveBulge(chord,target,turn))
    assert.throws(()=>verifyBulge(chord,target,turn,{kind:'straight'}))
  }
  const limit=max+1n
  for (const bad of [vector(0n,0n),vector(1,0n),vector(1n,'0'),vector(limit,0n),vector(0n,-limit)]) {
    reject(bad,east,1)
    reject(east,bad,-1)
  }
  for (const turn of [0,2,-2,1n,'-1',true,NaN,undefined]) reject(east,east,turn)
})
