import {algebraicNetworkCases} from './algebraic-network-cases.mjs'
import {regionCases} from './algebraic-audit-region-cases.mjs'
import {circleNetworkCases} from './algebraic-circle-cases.mjs'
import {angleNetworkCases,mixedAngleCases} from './algebraic-arc-cases.mjs'
import {orthogonalNetworkCases} from './orthogonal-network.mjs'
import {gridNetworkInput,checkGridNetwork} from './algebraic-grid-network.mjs'
import {sectionNetworkInput,checkSectionNetwork} from './algebraic-section-network.mjs'
import {tipsNetworkInput,checkTipsNetwork} from './algebraic-tips-network.mjs'
import {pencilNetworkInput,checkPencilNetwork} from './algebraic-pencil-network.mjs'
import {concurrentNetworkInput,checkConcurrentNetwork} from './algebraic-concurrent-network.mjs'
import {irrationalCircles,checkCoaxialNetwork} from './algebraic-coaxial-network.mjs'
import assert from 'node:assert/strict'

// A separate seeded set of line and bulge arrangements. Expected order
// and counts are not taken from SDK metadata.
function* mixtures() {
  let state=0x7511beef
  function pick(n) {
    state^=state<<13
    state^=state>>>17
    state^=state<<5
    return (state>>>0)%n
  }
  const bulges=[-2,-1,-.5,-.25,0,0,0,.125,.5,1,2]
  for (let i=0;i<320;i++) {
    const d=i%2?2**28:0,raw=[],n=2+pick(12)
    while (raw.length<n) {
      const x=d+pick(8),y=pick(8)-d,u=d+pick(8),v=pick(8)-d
      if (x!==u || y!==v) raw.push([x,y,bulges[pick(bulges.length)],u,v])
    }
    if (i%3===0) {
      const [x,y,k,u,v]=raw[0]
      raw.push([u,v,-k,x,y])
    }
    yield {id:'combination/'+i,raw}
  }
}

// Largest grid has 16,380 edges. The rational fan fills the expanded
// 512-span budget. Each specialized oracle checks its own geometry.
function* pressure() {
  for (const [id,input,check,n,options] of [
    ['grid',gridNetworkInput,checkGridNetwork,90,{}],
    ['rotated',gridNetworkInput,checkGridNetwork,89,{rows:90,holes:true,rotate:true}],
    ['pockets',sectionNetworkInput,checkSectionNetwork,72,{mode:'pockets',groups:8,
      twist:true,rotate:true,far:true}],
    ['fan',concurrentNetworkInput,checkConcurrentNetwork,511,{rational:true,cross:true,
      rotate:true,alternate:true}],
    ['major',pencilNetworkInput,checkPencilNetwork,128,{major:true,both:true,
      alternate:true,rotate:true}],
    ['micro',tipsNetworkInput,checkTipsNetwork,48,{mode:'micro',far:true}],
    ['ulp',tipsNetworkInput,checkTipsNetwork,128,{mode:'ulp',duplicate:true,far:true}],
  ]) {
    const raw=input(n,options).map(a=>'bulge' in a?
      [a.start[0],a.start[1],a.bulge,a.end[0],a.end[1]]:a)
    yield {id,raw,analytic:g=>check(n,g,options)}
  }
  const raw=irrationalCircles(128)
  yield {id:'coaxial',raw,analytic:g=>checkCoaxialNetwork(raw,g,true)}
}

// At each non-axial twelfth of a turn, a radius-2 circle has a
// coordinate equal to +/-1. The other coordinate is +/-sqrt(3).
// A short half-line ending at +/-3 can meet only that one root.
function* degrees() {
  const rad=d=>d*Math.PI/180
  const arc=(s,t,clockwise=false)=>({center:[0,0,0],radius:2,clockwise,
    startAngle:rad(s),endAngle:rad(t),startAngleDegrees:s,endAngleDegrees:t})
  for (const [d,x,y] of [[30,0,1],[60,1,0],[120,-1,0],[150,0,1],
    [210,0,-1],[240,-1,0],[300,1,0],[330,0,-1]]) {
    const cut=x?[x,0,0,x,d<180?3:-3]:[0,y,0,d<90||d>270?3:-3,y]
    for (const offset of [-360,0,720]) {
      const a=d+offset,b=a+9
      for (const clockwise of [false,true]) {
        const pair=clockwise?[arc(b,a,true),cut]:[cut,arc(a,b)]
        yield {id:'degree/'+[d,offset,clockwise].join('/'),raw:pair,expected:[4,3,0]}
      }
    }
  }
  // Distinct inputs can encode one phase or one radian value. Equality
  // follows the exact turn fraction, including when only one tip has degrees.
  for (const d of [30,45,60,69,72]) {
    const a=arc(d,90),b=arc(d,90)
    delete a.startAngleDegrees
    delete b.endAngleDegrees
    const same=d===45 || d===72
    yield {id:'mixed-units/'+d,raw:[a,b],expected:same?[2,1,0]:[3,2,0]}
  }
  for (const [a,b] of [[68.99999999999999,69],[69,69.00000000000001],
    [30,30.000000000000004],[59.99999999999999,60],[75,75.00000000000001]]) {
    yield {id:'adjacent/'+a,raw:[arc(a,b),arc(b,90),arc(90,a,true)],expected:[3,2,0]}
  }
  for (const d of [Number.MIN_VALUE,-Number.MIN_VALUE]) {
    yield {id:'underflow/'+d,raw:[arc(0,d,d<0)],expected:[2,1,0]}
  }
}

// In every record one segment crosses the supporting circle on the
// same open half as the moving tip, strictly beyond its trimmed span.
function* isolation() {
  for (const sign of [-1,1]) {
    const arc={center:[0,0,0],radius:1,clockwise:sign<0,startAngle:0}
    for (const k of [80,130,470,1000,1074]) {
      const t=sign*2**-k
      // |sin(t)| < |t|. In x the gap is of order t², requiring a
      // finer order disk with the current endpoint precision schedule.
      const raw=[{...arc,endAngle:t},[0,2*t,0,2,2*t]]
      yield {id:'small/'+sign+'/'+k,raw,expected:[4,2,0]}
    }
    // cos(j*pi/5) = ((-1)^(j+1) +/- sqrt(5))/4. Round it down on
    // a fixed dyadic lattice. The integer bounds are checked by squaring.
    const m=2517588727560787n
    assert.ok(m*m<(5n<<100n) && (m+1n)**2n>(5n<<100n))
    for (let j=1;j<=4;j++) {
      const d=sign*36*j
      const x=Number((j%2?1n:-1n)*(1n<<50n)+(j<=2?m:-m-1n))*2**-52
      const raw=[{...arc,endAngle:d*Math.PI/180,endAngleDegrees:d},[x,0,0,x,2*sign]]
      yield {id:'fifth/'+d,raw,expected:[4,2,0]}
    }
  }
}

// Radius three fixes the horizontal and vertical cuts at 3/2.
// The two 69-degree phases lie on opposite sides of X. The hand-built
// rational charts in algebraic-audit-degree-contacts.test.mjs verify
// that gap with the full endpoint error budget on either side.
function* degreeCuts() {
  const X=2420918646050615*2**-51
  for (const clockwise of [false,true]) {
    for (const mode of ['tips','repeated','degrees','radians']) {
      const tips=mode==='tips' || mode==='repeated',b=tips?60:69
      const [start,end]=clockwise?[b,30]:[30,b]
      const arc={center:[0,0,0],radius:3,clockwise,
        startAngle:start*Math.PI/180,endAngle:end*Math.PI/180,
        startAngleDegrees:start,endAngleDegrees:end}
      if (mode==='radians') delete arc[clockwise?'startAngleDegrees':'endAngleDegrees']
      const x=tips?1.5:X
      const raw=[arc,[2,1.5,0,3,1.5],[x,2,0,x,3]]
      if (mode==='repeated') raw.push([3,1.5,0,2,1.5],[x,3,0,x,2])
      if (clockwise) raw.reverse()
      const expected=tips?[6,5,0]:mode==='degrees'?[7,6,0]:[6,4,0]
      yield {id:mode+'/'+clockwise,raw,expected}
    }
  }
}

export function compareAnalytic(fixture,graph,evidence) {
  if (!fixture.analytic) return
  const counts=fixture.analytic(graph)
  for (const field of ['vertices','edges','faces','walks','components'])
    assert.equal(evidence.topology[field],counts[field],field)
  if ('uses' in counts) assert.equal(evidence.uses,counts.uses)
  if ('pairwiseCrossings' in counts) assert.equal(evidence.contacts,counts.pairwiseCrossings)
}

export const suites={
  analytic:[algebraicNetworkCases,222],
  circles:[circleNetworkCases,70],
  angles:[angleNetworkCases,284],
  mixedAngles:[mixedAngleCases,512],
  grid:[orthogonalNetworkCases,512],
  mixtures:[mixtures,320],
  pressure:[pressure,8],
  degrees:[degrees,60],
  isolation:[isolation,18],
  degreeCuts:[degreeCuts,8],
  regions:[regionCases,96],
}
