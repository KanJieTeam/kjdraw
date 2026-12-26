import assert from 'node:assert/strict'
import {test} from 'node:test'
import {positiveAxis} from './algebraic-audit-sweep-sign.mjs'

const copies=(factor,m)=>Array(m).fill(factor)
function product(...factors) {
  return factors.reduce((p,f)=>{
    const next=Array(p.length+f.length-1).fill(0n)
    for (const [i,a] of p.entries()) for (const [j,b] of f.entries()) next[i+j]+=a*b
    return next
  },[1n])
}

// All factors have positive leading coefficient. From +infinity to 0+
// only positive roots can change the sign. Count each from its known
// multiplicity, independently of the expanded coefficients.
const scales=[1n,-1n,3n<<1074n,-((1n<<2048n)+1n)]
function check(p,positive,otherMax=0) {
  const total=positive.reduce((sum,m)=>sum+m,0)
  const odd=positive.filter(m=>m%2).length
  const counts=[]
  for (const m of positive) for (let k=0;k<m;k++) counts[k]=(counts[k]??0)+1
  // A finite zero, negative or complex root surviving all positive
  // roots gives one final empty layer. Padding at infinity never does.
  if (otherMax>counts.length) counts.push(0)
  for (const [i,scale] of scales.entries()) {
    const leading=scale>0n?1:-1
    const expected={initial:total%2?-leading:leading,odd,nonnegative:leading>0 && odd===0,counts}
    const coefficients=p.map(x=>x*scale)
    const label=`P=[${p}], scale #${i}`
    assert.deepEqual(positiveAxis(coefficients),expected,label)
    if (p.length<9) {
      const padded=coefficients.concat(Array(9-p.length).fill(0n))
      assert.deepEqual(positiveAxis(padded),expected,`${label}, padded at infinity`)
    }
  }
}

test('the zero polynomial has no initial sign or root-count layers',()=>{
  for (const p of [[0n],Array(9).fill(0n)])
    assert.deepEqual(positiveAxis(p),{initial:0,odd:0,nonnegative:true,counts:[]})
})

function* partitions(n,limit=n) {
  if (!n) yield []
  for (let m=Math.min(n,limit);m>0;m--)
    for (const tail of partitions(n-m,m)) yield [m,...tail]
}

// Allocate degree to x, x+2, (x-2)^2+1 and every multiplicity partition
// of the remaining degree at distinct positive roots (2i+1)/3.
for (let degree=0;degree<=8;degree++) {
  test(`degree ${degree} checks positive root multiplicities with finite and infinite endpoints`,()=>{
    for (let q=0;2*q<=degree;q++) for (let z=0;z+2*q<=degree;z++) {
      for (let neg=0;neg+z+2*q<=degree;neg++) {
        const other=product(...copies([0n,1n],z),...copies([2n,1n],neg),...copies([5n,-4n,1n],q))
        for (const positive of partitions(degree-z-neg-2*q)) {
          const roots=positive.flatMap((m,i)=>copies([-BigInt(2*i+1),3n],m))
          check(product(other,...roots),positive,Math.max(z,neg,q))
        }
      }
    }
  })
}

test('sparse powers keep their positive root counts across missing coefficients',()=>{
  // x^d is strictly increasing on the positive axis. All complex roots
  // of x^d ± 2 are simple since the derivative vanishes only at zero.
  for (let d=2;d<=8;d++) {
    const gap=Array(d-1).fill(0n)
    for (let m=1;m*d<=8;m++) {
      check(product(...copies([-2n,...gap,1n],m)),[m],m)
      check(product(...copies([2n,...gap,1n],m)),[],m)
    }
  }
})

test('one integer tick separates a split pair, a double root and a positive minimum',()=>{
  for (const bits of [4n,54n,256n,1075n]) {
    const s=1n<<bits,a=s*s
    // s²(x-1)²+d has two positive roots 1 ± sqrt(-d)/s for d=-1,-2.
    const bend=d=>[a+d,-2n*a,a]
    check(bend(-1n),[1,1])
    check(bend(0n),[2])
    check(bend(1n),[],1)
    check(product(bend(-2n),bend(-2n),bend(-1n),bend(1n)),[2,2,1,1],1)
  }
})

test('positive roots near both endpoints remain distinct from the endpoints',()=>{
  for (const s of [3n,1n<<54n,1n<<1075n]) {
    // x (sx-1)^3 (x-s)^2 (x+1) has a simple zero at each homogeneous end.
    const small=[-1n,s],large=[-s,1n]
    check(product([0n,1n],small,small,small,large,large,[1n,1n]),[3,2],1)
  }
})
