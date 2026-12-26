// Independently enumerated bounded cells, selected cells and simple cycles.
// ARC partition locations do not change the region of a complete disk.
import assert from 'node:assert/strict'
import {checkNetworkRegion} from './algebraic-network-region-check.mjs'

const arc=(x,r,startAngle,endAngle,clockwise=false)=>({center:[x,0,0],radius:r,startAngle,endAngle,clockwise})
const ring=(x,r)=>[arc(x,r,.7,4),arc(x,r,4,.7)]
const line=(x,y,u,v,bulge=0)=>({start:[x,y,0],end:[u,v,0],bulge})
const reverse=c=>'center' in c ? {...c,startAngle:c.endAngle,endAngle:c.startAngle,clockwise:!c.clockwise} :
  {...c,start:c.end,end:c.start,bulge:-c.bulge}
const operations=['union','intersection','difference','xor']
export function* closedNetworkCases(){
  const disk=ring(0,2), upper=[arc(0,2,0,Math.PI),line(-2,0,2,0)]
  const lower=[line(-2,0,2,0,1),line(2,0,-2,0)]
  const strip=[line(-1,-3,1,-3),line(1,-3,1,3),line(1,3,-1,3),line(-1,3,-1,-3)]
  const both=[1,1,1,1,0,0,0,0],onlyA=[1,1,0,0,1,1,1,1],apart=[2,2,0,0,1,1,2,2]
  for(const [id,a,b,cells,expect] of [
    ['cross',disk,ring(2,2),3,[3,1,1,1,1,1,2,2]],
    ['external-touch',disk,ring(4,2),2,apart],
    ['inner-touch',disk,ring(1,1),2,[2,1,1,1,1,2,1,2]],
    ['nested',disk,ring(0,1),2,[2,1,1,1,1,2,1,2]],
    ['strip',disk,strip,5,[5,1,1,1,2,2,4,4]],
    ['diameter',upper,lower,2,[2,1,0,0,1,1,2,1]],
    ['partial',upper,disk,2,[2,1,1,1,0,0,1,1]],
    ['same',disk,[...upper,...lower],2,[2,1,2,1,0,0,0,0]],
    ['tiny-cut',[arc(0,2,0,Number.MIN_VALUE),arc(0,2,Number.MIN_VALUE,0)],[],1,onlyA],
    ['bridge',[...disk,line(0,0,3,0),line(3,0,0,0)],[],1,onlyA],
    ['cancel',[...disk,...disk.map(reverse)],disk,1,[1,1,0,0,0,0,1,1]],
    ['duplicate',[...disk,...disk],[],1,onlyA],
    ['empty',[],[],0,[0,0,0,0,0,0,0,0]],
    ['short-overlap',disk,ring(4-2**-51,2),3,[3,1,1,1,1,1,2,2]],
    ['short-gap',disk,ring(4+2**-50,2),2,apart],
    ['same-reversed',disk,disk.map(reverse),1,both],
  ]) for(const flip of [false,true]) for(const fillRule of ['evenodd','nonzero']){
    const operands=[a,b].map((curves,i)=>({fillRule,curves:flip!==!!i ? curves.map(reverse).reverse() : curves}))
    for (const [i,operation] of operations.entries()){
      const [filled,loops]=id==='duplicate' && fillRule==='evenodd' ? [0,0] : expect.slice(i*2,i*2+2)
      yield {id:[id,flip,fillRule,operation].join('/'),request:{operation,operands},cells,filled,loops}
    }
  }
}

export function checkClosedNetwork(row,g) {
  const {faces,filled,loops}=checkNetworkRegion(row.request,g)
  assert.deepEqual([faces-1,filled,loops],[row.cells,row.filled,row.loops],row.id)
}
