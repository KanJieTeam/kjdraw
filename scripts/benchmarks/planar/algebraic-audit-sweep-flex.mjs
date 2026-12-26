// Keep the seven CCW chord directions fixed. Their positive multipliers
// in order from B are 26s, m, 494n, p, q, r, 936s. Splitting AC and DE
// at (247+96i)/494 gives integral X,Y with BX = 25s (3592-4569i).
// For bulges -1/8, -1/2 the next chord XY must point along
// BX (8-i)^2 (2-i)^2, i.e. (-2836,-5073). The determinant reduces to
//   253374609 s = 425939 m + 264624375 n.
// The two solutions below form a basis since their (s,n) determinant
// is 425939. With weights a,b the XY multiplier is 72670a + 9802b.
export function* flexRings() {
  // Sample both sides of the first solution, keeping |coordinates| < 2^32.
  for (const [a,b] of [[1,0],[3,1],[4,-1],[4,1],[5,-1]]) {
    const s=1798*a+897*b,m=289863*a-2568*b,n=1255*a+863*b
    const B=[0,0,16/128]
    const C=[-3416*26*s,-2937*26*s,24/128]
    const D=[C[0]-264*m,C[1]-1073*m,32/128]
    const E=[D[0]+400*494*n,D[1]-561*494*n,36/128]
    const A=[264*936*s,-23*936*s,36/128]

    // Close EA with p(264,23) + q(8,15) + r(-7424,15543).
    // The first two columns have determinant 3776. Integral p,q fix
    // r modulo 3776/gcd(3776,235704) = 472. Particular lifts for the
    // basis above are 23164 and 11562. Vary r near those lifts.
    for (const t of [0,-a,a]) {
      const r=23164*a+11562*b+472*t
      const G=[A[0]+7424*r,A[1]-15543*r,32/128]
      const x=G[0]-E[0],y=G[1]-E[1]
      const p=(15*x-8*y)/3776,q=(264*y-23*x)/3776
      if (![p,q].every(z=>Number.isSafeInteger(z) && z>0)) throw Error('invalid ring closure')
      const F=[E[0]+264*p,E[1]+23*p,29/128]
      yield [B,C,D,E,F,G,A].map(row=>row.slice())
    }
  }
}
