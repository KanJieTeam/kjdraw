// Synthetic angle/random/198. This is a finite existence witness.
// The positions need not approximate the input to drawing tolerance.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {computeAlgebraicNetwork} from '../../../packages/kjdraw-sdk/src/index.js'
import {mixedAngleCases} from './algebraic-arc-cases.mjs'
import {auditNetwork} from './algebraic-network-audit.mjs'
import {baseline} from './algebraic-audit-recovery.mjs'
import {verifyRecoveryBase} from './algebraic-audit-round-proof.mjs'
import {originalLabels} from './algebraic-audit-tangent-labels.mjs'
import {recoveryDrift} from './algebraic-audit-recovery-drift.mjs'
import {replaySweep} from './algebraic-audit-sweep.mjs'
import {bracketHausdorff,replayHausdorff} from './algebraic-audit-sweep-hausdorff.mjs'

const id='angle/random/198'
const {raw:rows}=Array.from(mixedAngleCases(199)).find(c=>c.id===id)
const topology={vertices:40,edges:51,halfEdges:102,walks:13,faces:13,components:1}

// A chord with bulge p/512 rotates the initial tangent by the argument
// of (512+i p)^2. Propagate this rotation twice per arc for the final
// tangent. The first row turns exactly once and closes at the tangency.
const strands=[
  [[9,2,3,4,8,9],[256,256,128,144,64]],
  [[7,6,4,5,9,14,19,18,17,16],[-16,-144,-128,-256,-128,-8,-64,-66,-16]],
  [[1,3,5,8,12,14,23,27,28,30,26,13],[16,64,144,64,16,66,64,59,196,116,96]],
  [[32,33,17,15,12,9,27,29],[-196,-8,-64,-128,-144,-128,-93]],
  [[21,23,25,29,28,24,22,10,11],[16,64,64,64,66,144,64,196]],
  [[0,6,15,18,31],[0,0,0,0]],
  [[34,37,38],[0,0]],
  [[20,26,36],[0,0]],
  [[35,36,37,39],[0,0,0]],
]

// Indexed by exact vertex rank. In the offline construction the central
// eight vertices use a 35-bit grid scaled by 3387. Two integer closure
// systems then attach the left and right chains at 4/12/14 and 9/14.
// The coordinate list lets the replay check all relations without search.
const grid=[
  [-7833976806378,-77694722968511],
  [-103595339192985,-62594272917980],
  [-62443377223500,46832532917625],
  [-103595338606032,-62594273485926],
  [-55845855842400,-89507524520700],
  [-62229821369625,-82973095159500],
  [-7833976806375,-77694722968500],
  [-7833976692318,-77694722838124],
  [-17020122084000,-67016730705750],
  [0,0],
  [1986927005817,10064609135360],
  [1986927008056,10064609134561],
  [8000046311040,-13097298040470],
  [1985385630515,10063179380940],
  [9026320367925,-4814037529560],
  [9791236816200,-13068939685725],
  [9983183271575,-12902222510600],
  [10002450686312,-12870391512216],
  [10832442666885,-9251184899880],
  [10008269086050,-6381543713160],
  [1985385494626,10063179469920],
  [6780322353946,6521216317343],
  [1986926837098,10064609801359],
  [6780322368729,6521216954112],
  [1986927364275,10064610663270],
  [6305243812850,8125062002215],
  [1985385494625,10063179469920],
  [4757169679920,8919693149850],
  [1986928799625,10064610979920],
  [5366876869440,9063428945625],
  [1985314889625,10063579359920],
  [10832442666888,-9251184899869],
  [10003737990936,-12868098460023],
  [10003759150312,-12868190439216],
  [1985385494530,10063179470020],
  [1985385494525,10063179469915],
  [1985385494525,10063179469920],
  [1985385494525,10063179470020],
  [1985385494520,10063179470020],
  [1985385494525,10063179470025],
]

function encode([x,y],local=false) {
  if (local) {
    // The same integer configuration under multiplication by (10-i)
    // and an exact dyadic similarity. Keep the translation local.
    const [u,v]=[x,y].map(BigInt)
    return [10n*u+v+27n*2n**45n,10n*v-u+3n*2n**44n].map(n=>{
      assert.ok(Number.isSafeInteger(Number(n)))
      return Number(n)*2**-48
    })
  }
  // Reserve enough space below 2^27 for all x coordinates, including
  // the two adjacent grid points at 20 and 26. No coordinate may round.
  return [x+(2**53-2**44),y+2**44].map((a,i)=>{
    const n=BigInt(i?y:x)+(i?2n**44n:2n**53n-2n**44n)
    assert.equal(BigInt(a),n)
    assert.ok(Number.isSafeInteger(a))
    return a*2**-26
  })
}

function construct({edges},local) {
  const half=new Map(),bulges=[]
  for (const [j,{from,to}] of edges.entries()) {
    half.set(from+','+to,2*j)
    half.set(to+','+from,2*j+1)
  }
  assert.equal(half.size,topology.halfEdges)
  const paths=strands.map(([vs,p])=>{
    assert.equal(vs.length,p.length+1)
    return p.map((k,i)=>{
      const h=half.get(vs[i]+','+vs[i+1])
      assert.ok(Number.isInteger(h))
      assert.equal(bulges[h>>1],undefined)
      bulges[h>>1]=(h%2?-k:k)/512 || 0
      return h
    })
  })
  assert.equal(Object.keys(bulges).length,topology.edges)
  assert.equal(Math.max(...grid.flat().map(n=>Math.abs(n).toString(2).length)),47)
  const points=grid.map(p=>encode(p,local))
  assert.deepEqual(points[20].map((x,j)=>x-points[26][j]),
    local?[10*2**-48,-(2**-48)]:[2**-26,0])
  return {candidate:{points,bulges},paths,half}
}

function flip(a) {
  if (Array.isArray(a)) return [a[3],a[4],-a[2]||0,a[0],a[1]]
  const b={...a,clockwise:!a.clockwise}
  return 'startAngle' in a?{...b,startAngle:a.endAngle,endAngle:a.startAngle}:b
}

function shift(a,dx) {
  if (Array.isArray(a)) return [a[0]+dx,a[1],a[2],a[3]+dx,a[4]]
  const [x,y,z]=a.center
  return {...a,center:[x+dx,y,z]}
}

for (const local of [false,true]) for (const reverse of [false,true]) {
  const frame=local?'translated':'original'
  test(`${id} five-arc tangency, ${frame} input, reversed ${reverse}`,async()=>{
    const input=local?rows.map(a=>shift(a,-(2**27))):rows
    if (local) assert.deepEqual(input.map(a=>shift(a,2**27)),rows)
    const raw=reverse?input.toReversed().map(flip):input
    const graph=await computeAlgebraicNetwork(raw.map(a=>Array.isArray(a)?
      {start:[a[0],a[1],0],bulge:a[2],end:[a[3],a[4],0]}:structuredClone(a)))
    const network=auditNetwork(raw,graph),base=baseline(raw,graph,network)
    const labels=originalLabels(raw,graph,network)
    assert.equal(new Set(labels.map(Math.abs)).size,58)
    const {upper}=verifyRecoveryBase(raw,graph,network,base)
    const {candidate,paths,half}=construct(graph,local)
    const ray=b=>labels[half.get('9,'+b)]
    assert.equal(ray(2),ray(27))
    assert.equal(ray(8),ray(12))
    assert.equal(ray(2),-ray(8))
    assert.notEqual(Math.abs(ray(5)),Math.abs(ray(2)))
    const drift=recoveryDrift(graph,base,candidate,upper)
    const result={status:'constructed',size:5,topology,drift}
    const proof={base,labels,path:paths[0],bound:null,candidate,result}
    const replay=p=>replaySweep(raw,graph,JSON.parse(JSON.stringify(p)))
    assert.deepEqual(replay(proof),proof)
    const {mantissa,exponent}=drift.upper
    assert.ok(BigInt(mantissa)<((local?9n:2_900_000n)<<BigInt(-exponent)))

    // The world-coordinate realization is far from the input. Its
    // separating point lies inside an arc. In the translated frame
    // the reverse direction gives a stronger witness at an endpoint.
    const interval=bracketHausdorff(raw,graph,proof)
    const verify=b=>replayHausdorff(raw,graph,proof,JSON.parse(JSON.stringify(b)))
    assert.deepEqual(verify(interval),interval)
    const {lower,upper:hi,separation:{witness}}=interval
    assert.equal(witness.side,local?0:1)
    assert.equal(Math.abs(witness.numerator)===witness.denominator,local)
    const [loLimit,hiLimit,unit]=local?[6861n,6975n,1000n]:[1_980_637n,1_980_641n,1n]
    assert.ok(unit*BigInt(lower.mantissa)>(loLimit<<BigInt(-lower.exponent)))
    assert.ok(unit*BigInt(hi.mantissa)<(hiLimit<<BigInt(-hi.exponent)))
    const wrong=structuredClone(interval)
    wrong.separation.witness.numerator=local?0:witness.denominator
    assert.throws(()=>verify(wrong),/unproved separation/)
    assert.throws(()=>verify({...interval,lower:hi}),{code:'ERR_ASSERTION'})
    assert.throws(()=>verify({...interval,upper:lower}),{code:'ERR_ASSERTION'})

    // A one-ULP perturbation of the second strand through the tangency.
    const bent=structuredClone(proof)
    const j=half.get('9,27')>>1
    const word=Float64Array.of(candidate.bulges[j])
    new BigUint64Array(word.buffer)[0]++
    bent.candidate.bulges[j]=word[0]
    assert.throws(()=>replay(bent),/tangent label mismatch after/)

    // These alternate primitive chords preserve the signed tangent
    // classes at 17 and 33 but introduce a crossing away from 17.
    const crossed=structuredClone(proof)
    const [x,y]=grid[17]
    crossed.candidate.points[33]=encode([x+496,y+897],local)
    crossed.candidate.points[32]=encode([x+496+639344,y+897+1600017],local)
    for (const h of paths[3].slice(0,2)) crossed.candidate.bulges[h>>1]=(h%2?1:-1)/32
    assert.throws(()=>replay(crossed),e=>{
      assert.equal(e.message,'rounded non-vertex contact')
      assert.deepEqual(new Set(e.witness.edges),new Set([half.get('17,18')>>1,half.get('32,33')>>1]))
      return true
    })

    const understated=structuredClone(proof)
    understated.result.drift.upper={mantissa:'1',exponent:0}
    assert.throws(()=>replay(understated),/sweep evidence mismatch/)
  })
}
