import assert from 'node:assert/strict'
import test from 'node:test'
import {computeAlgebraicNetwork as ordinary,computeAuditedAlgebraicNetwork as audited}
  from '../packages/kjdraw-sdk/src/index.js'

// Check the homogeneous equation directly. No SDK membership or
// comparison predicate participates in the expected result.
function incident(p,center,radius) {
  const w=BigInt(p.w),r=BigInt(p.r),u=BigInt(p.u),v=BigInt(p.v)
  const x=BigInt(p.x)-center[0]*w,y=BigInt(p.y)-center[1]*w
  assert.equal(x*x+y*y+(u*u+v*v)*r,(radius*w)**2n)
  if(r)assert.equal(x*u+y*v,0n)
}

for(const internal of [false,true])for(const vertical of [false,true]){
  test((internal?'internal':'external')+' tangency with subnormal displacement on '+(vertical?'y':'x'),async()=>{
    for(const power of [-1020,0,25])for(const sign of [-1,0,1]){
      const R=2**power,h=sign*Number.MIN_VALUE,d=internal?R:2*R
      // Binary64 subtraction can hide a nonzero center displacement.
      if(power>=0)assert.equal(d-h,d)
      const point=t=>vertical?[0,t,0]:[t,0,0]
      const a={center:point(h),radius:internal?2*R:R,clockwise:false}
      const b={center:point(d),radius:R,clockwise:true}
      const phase=vertical?Math.PI/2:0
      const raw=[a,b,{start:point(-4*R),end:point(4*R),bulge:0},
        {...a,clockwise:true},
        {...b,clockwise:false,startAngle:phase,endAngle:phase+Math.PI},
        {start:point(d-R),end:point(d+R),bulge:-1}]
      const {network:g}=await audited(raw)
      assert.deepEqual(g,await ordinary(raw))
      const hits=1+(internal?-sign:sign),seams=vertical?4:0
      assert.equal(g.points.length,[6,5,8][hits]+seams)
      assert.equal(g.edges.length,[9,8,13][hits]+seams)
      assert.equal(g.faces.length,hits===2?7:5)
      const labels=g.points.map(()=>new Set())
      for(const edge of g.edges){
        const uses=new Map(edge.uses.map(u=>[u.source,u.reverse]))
        assert.equal(uses.size,edge.uses.length)
        assert.equal(uses.has(0),uses.has(3))
        if(uses.has(0))assert.notEqual(uses.get(0),uses.get(3))
        assert.equal(uses.has(4),uses.has(5))
        if(uses.has(4)){
          assert.ok(uses.has(1))
          assert.notEqual(uses.get(4),uses.get(1))
          assert.equal(uses.get(5),uses.get(1))
        }
        for(const id of [edge.from,edge.to])for(const k of uses.keys())labels[id].add(k)
      }
      const common=labels.flatMap((l,i)=>l.has(0)&&l.has(1)?[i]:[])
      assert.equal(common.length,hits)
      assert.equal(common.filter(i=>labels[i].has(2)).length,Number(hits===1))
      assert.equal(common.filter(i=>labels[i].has(4)).length,Number(hits>0))
      if(sign)assert.equal(g.exponent,-1074)
      const unit=1n<<BigInt(power-g.exponent)
      const center=v=>vertical?[0n,v]:[v,0n]
      for(const i of common){
        incident(g.points[i],center(BigInt(sign)),internal?2n*unit:unit)
        incident(g.points[i],center(internal?unit:2n*unit),unit)
      }
    }
  })
}
