import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {certifyPlanarBoolean,computePlanarContours} from '../../../packages/kjdraw-sdk/src/planar-contours.js'
import {majorCases} from './major-arcs.mjs'

const ring=vertices=>({closed:true,vertices:vertices.map(([x,y,bulge])=>({point:[x,y,0],bulge}))})

test('the major-arc corpus fixes every request, including its original tolerance',()=>{
  const fixtures=majorCases()
  const hash=createHash('sha256')
  assert.equal(fixtures.length,88)
  assert.equal(new Set(fixtures.map(f=>f.request.id)).size,88)
  for(const {request} of fixtures) {
    assert.equal(request.tolerance,1e-7)
    hash.update(JSON.stringify(request)+'\n')
  }
  assert.equal(hash.digest('hex'),'549480ab9cd288971610c820cfe63dc0d1f3f4ae832ce03f2819fd0270b159d8')
})

test('all witness regions are exact and a displaced witness is rejected',()=>{
  for(const {request,expected} of majorCases()) {
    const req={operation:request.operation,contours:request.contours.map(ring),tolerance:request.tolerance}
    const contours=expected.map(({vertices,hole})=>({...ring(vertices),hole}))
    const proof=certifyPlanarBoolean(req,contours)
    assert.equal(proof.status,'verified_exact',request.id)
    assert.equal(proof.symmetricDifferenceAreaBound,0)
    const wrong=structuredClone(contours.length?contours:[req.contours[0]])
    for(const r of wrong)for(const v of r.vertices)v.point[1]+=1/64
    assert.equal(certifyPlanarBoolean(req,wrong).status,'unverified',request.id)
  }
})

test('major arcs preserve the same exact set across similarities and both windings',async()=>{
  for(let i=0;i<12;i++){
    const [m,n]=[[1,0],[0,1],[3,4],[-4,3],[5,12],[7,-24]][i%6]
    const o=[0,99_000_000,-99_000_000][i%3], s=i===0?1:2**(i%8-4), sign=i%2?-1:1
    for(const {request:{operation,contours,tolerance,id},expected} of majorCases()){
      const input=contours.map((v,side)=>{
        const q=v.map(([x,y,k])=>[o+s*(m*x-n*y),-o+sign*s*(n*x+m*y),sign*k])
        const j=i%v.length, p=q.slice(j).concat(q.slice(0,j))
        if(Boolean(i&(1<<side))===(sign<0))return ring(p)
        return ring(p.map((_,index)=>{
          const z=p.length-1-index
          return [p[z][0],p[z][1],-p[(z+p.length-1)%p.length][2]]
        }))
      })
      if(operation!=='difference' && i%2)input.reverse()
      const req={operation,contours:input,tolerance}
      const {contours:out}=await computePlanarContours(req)
      assert.equal(out.length,expected.length,id)
      assert.equal(out.filter(r=>r.hole).length,expected.filter(r=>r.hole).length,id)
      assert.equal(certifyPlanarBoolean(req,out).status,'verified_exact',id+' #'+i)
    }
  }
})

test('a complete surviving disk keeps its native seam for either operand order',async()=>{
  for (const k of [1/1024,3/128,1/16,5/32,7/32,3/8,0.5,13/16,15/16,1-2**-10,1]){
    const x=2*k, h=1-k*k, r=1+k*k
    const cap=ring([[-x,h,0],[x,h,k]])
    const disk=ring([[-r,0,1],[r,0,1]])
    for(const contours of [[cap,disk],[disk,cap]]){
      const req={operation:'union',contours,tolerance:1e-7}
      const out=await computePlanarContours(req)
      assert.equal(out.contours.length,1)
      assert.equal(certifyPlanarBoolean(req,out.contours).status,'verified_exact')
    }
  }
})
