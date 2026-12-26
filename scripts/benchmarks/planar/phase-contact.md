# Exact contacts of angle-defined ARC endpoints

## Claim

An endpoint given in SDK radians can lie on a **different supporting line or circle** only at an exact multiple of one eighth of a turn. For original DXF degrees, multiples of one twelfth of a turn are also possible. These are necessary conditions. The algorithm still has to test the other support and both trimmed domains.

The claim concerns the mathematical endpoint defined by the SDK phase, before construction of a rational proxy. It applies to contacts at endpoints and in interiors, including tangencies and intersections of several supports.

## Input assumptions

- Every input scalar is a finite binary64 value interpreted as its exact dyadic rational. All coordinates are in one Euclidean plane. A center-based circle or ARC has rational center and positive rational radius.
- A segment or bulge arc has distinct rational endpoints and a finite signed rational bulge. Zero bulge means a line. The sign and the choice of minor or major arc affect membership on the support.
- For an angle $a$ in SDK radians, the phase is $f=(a/T)\bmod 1$, using exact rational reduction with $T$ equal to the binary64 value of `2*Math.PI`. The geometric unit vector is $(\cos(2\pi f),\sin(2\pi f))$ with mathematical $\pi$. Clockwise traversal and reversing a curve leave its endpoint set unchanged.

- For an original DXF angle $a$ in binary64 degrees the denominator is 360 instead. Each endpoint uses its own unit. Both conventions give rational phases.

## 1. Decode the radian turn

The binary64 bits of $T$ are `0x401921fb54442d18`. The unbiased exponent is $2$. Restoring the leading significand bit gives

$$
T = 7074237752028440 \cdot 2^{-50}
  = 884279719003555 \cdot 2^{-47}.
$$

Write $M=884279719003555$. Then $M\bmod 3=1$ and $M\bmod 5=0$. For $a=m2^e$ the unreduced ratio is $m2^{e+47}/M$. Thus every odd prime divisor of the reduced denominator $n$ of $f$ divides $M$. In particular $3\nmid n$. Fifths and tenths really can occur, since $T/5=176855943800711\cdot 2^{-47}$ and $T/10=176855943800711\cdot 2^{-48}$ are both exactly representable.

## 2. A shared contact has two coordinates in one real quadratic field

Lines through rational points have rational coefficients. For endpoints $A,B$ and any nonzero signed bulge $b$, let $J(x,y)=(-y,x)$. The supporting circle has center and squared radius

$$
C=\frac{A+B}{2}+\frac{1-b^2}{4b}J(B-A),\qquad
R^2=\frac{(1+b^2)^2}{16b^2}\lVert B-A\rVert^2.
$$

Both $C$ and $R^2$ are rational, even when $R$ is irrational. These formulas include negative bulges, semicircles and $|b|>1$. The equation of the support has rational coefficients after normalizing the quadratic term to $x^2+y^2$.

Subtracting two different circle equations gives their rational radical axis when the centers differ. Distinct concentric circles cannot meet. Parameterizing the axis or any input line by a rational point and a rational direction reduces contact with the ARC circle to one quadratic equation over $\mathbb Q$. At a real contact its two coordinates belong to **the same** real field $K$ of degree at most two over $\mathbb Q$. This includes the tangent case with zero discriminant.

Subtracting the ARC center and dividing by its positive rational radius keeps both coordinates in $K$. Thus for $\theta=2\pi f$,

$$
\cos\theta,\sin\theta\in K,\qquad
z=\cos\theta+i\sin\theta\in K(i),\qquad [K(i):\mathbb Q]\le4.
$$

The radius in this normalization belongs to the angle-defined ARC. No rational-radius assumption on the other bulge support is needed.

## 3. Restrict the order of the root of unity

The order of $z$ is $n$. If an odd prime $p$ divides $n$, then $z^{n/p}$ is a primitive $p$th root of unity in $K(i)$. Its polynomial $1+X+\cdots+X^{p-1}$ is irreducible over $\mathbb Q$. Indeed, shifting $X$ to $X+1$ gives $((X+1)^p-1)/X$, monic with all lower coefficients divisible by $p$ and constant term $p$. Eisenstein's criterion applies. Hence $p-1\le4$, leaving only $3$ and $5$. Section 1 excludes $3$ for radian input.

If $5\mid n$, put $\alpha=2\pi f(n/5)$. Both coordinates of $z^{n/5}$ still belong to $K$ by ordinary complex multiplication. For a primitive fifth root $w=z^{n/5}$, dividing $1+w+w^2+w^3+w^4=0$ by $w^2$ gives $u^2+u-1=0$ for $u=w+w^{-1}$. Therefore

$$
\sin^2\alpha=1-u^2/4=(5\pm\sqrt5)/8.
$$

This forces $K=\mathbb Q(\sqrt5)$. But the norm of either displayed value is $(25-5)/64=5/16$, which is not a rational square. The norm of the square of an element of $K$ must be the square of its rational norm, by multiplication with the conjugate. This contradiction excludes every multiple of $5$, including $n=5$ and $n=10$.

For radian inputs only powers of two remain. If $16\mid n$, then $z^{n/16}$ is a primitive sixteenth root satisfying $X^8+1=0$. The shifted polynomial $(X+1)^8+1$ is Eisenstein at $2$, giving degree eight. This exceeds four. Consequently $n\in\{1,2,4,8\}$, as claimed.

## 4. Endpoints specified in degrees

For either convention, the primitive root of unity $z$ has degree
$\varphi(n)\le 4$ by the cyclotomic degree theorem. For degree inputs
the denominator divides a power of two times 45. The argument above
still rules out a factor of five. If a factor of three remains, write
$n=2^j3^k$ with $k\ge 1$. Then $\varphi(n)=2\cdot3^{k-1}
\varphi(2^j)$ forces $k=1$ and $j\le 2$. These additional orders
are 3, 6 and 12. After quadrant rotation, their non-cardinal
coordinates are $1/2$ and $\sqrt{3}/2$ in either order. The endpoint
and the intersection must use the same vertex when those values
agree exactly.

## Consequences and limits

- At these phases both Cartesian coordinates follow from $0,\pm1,\pm1/2,\pm\sqrt2/2,\pm\sqrt3/2$. All other exact phase endpoints are strictly distinct from every isolated intersection of their circle with another allowed support. Any finite set of such comparisons therefore admits positive separation for a fixed input. A comparison of just one coordinate also requires a monotone branch, such as one horizontal semicircle.
- Coincident supporting circles have no isolated support intersection. Compare phases on the same circle and split overlapping intervals separately. An explicit rational endpoint on that circle is also subject to the field argument in Section 2.
- The proof gives no numerical lower bound on separation and no guarantee that a particular precision budget will suffice. Two rational proxies can coincide even though the exact endpoints differ. Use enclosing intervals to certify order, refine ambiguous comparisons, and report unresolved cases explicitly.
- This argument does not establish correctness of curve splitting, face traversal, rounded coordinates, JSON decimal conversions or DXF export. It assumes the exact turn convention above. Inputs expressed as unrestricted symbolic angles, irrational centers, affine ellipses or general algebraic constructions require separate analysis.

## Separation of tips on the same support

Write τ for the exact binary64 turn. All binary64 angles and τ/8 are
integer multiples of 2⁻¹⁰⁷⁴. Reducing modulo τ or subtracting a
quadrant boundary preserves that grid. Within one quadrant the local
stereographic parameter for angular remainder r is tan(πr/τ).
Its derivative is at least π/τ > 1/2. Two distinct remainders thus
have parameter separation greater than 2⁻¹⁰⁷⁵. This includes comparing
a remainder to a quadrant boundary or the exact octant midpoint.

At 1,536 bits the two interval widths sum to at most 8 × 2⁻¹⁵³⁶.
Consequently the parameter intervals are strictly disjoint. The
rational parametrization is strictly monotone in x on a quadrant,
including its endpoints. Intervals in adjacent quadrants of the
same semicircle are separated by their common quadrant boundary
unless the phases coincide. These comparisons use exact fractions
after the parameter enclosure. No derivative bound for x at the
horizontal diameter is needed.

For mixed units the turn fractions of all finite binary64 inputs
share the denominator $D=2^{1074}\cdot 360\cdot M$ before reduction.
Indeed $D$ is divisible by the integers representing both turn
lengths on the binary64 grid. Distinct fractions differ by at least
$1/D > 2^{-1133}$. The derivative of the stereographic parameter
with respect to a turn fraction is at least $\pi$. This lower bound
also separates a rational proxy from a true twelfth-turn tip at
1,536 bits. The interval comparison uses a common monotone quadrant.

This argument covers tips on the same circle under both conventions. An isolated contact with a different supporting line or
circle need not lie on the phase grid. The runtime retains its 6,144
bit limit for angular isolation and can explicitly refuse unresolved
comparisons.
