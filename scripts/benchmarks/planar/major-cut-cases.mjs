export function cutCases(){
  const data=[]
  for(let k of [2,3,4,8,16,32,64,128]){
   const x=2*k,r=k*k+1,h=k*k-1,A=[[-x,h,k],[x,h,0]]
   for(let [dx,dy] of [[1,0],[1,1],[2,-1],[r,1],[r-1,-2],[0,-r],[0,r],[2*r-1,0],[2*r-2,1],[2*r-2**-20,0]]){
    for(let [j,B] of [
     [[dx-r,dy,1],[dx+r,dy,1]],
     A.map(([a,b,t])=>[dx+a,dy+b,t]),
     A.map(([a,b,t])=>[dx-b,dy+a,t]),
     A.map(([a,b,t])=>[dx-a,dy-b,t]),
     [[dx-4,dy+3,2],[dx+4,dy+3,0]],
     [[dx-2*r,dy+1,0],[dx+2*r,dy+1,0],[dx+2*r,dy+2,0],[dx-2*r,dy+2,0]]
    ].entries()){
     for(let operation of ['union','intersection','difference'])data.push({id:[k,dx,dy,j,operation].join('/'),operation,contours:[A,B],tolerance:1e-7})
    }
   }
  }
  return data
}
