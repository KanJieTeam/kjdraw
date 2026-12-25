# A world-coordinate obstruction for 22 axis-aligned cases

Run `python -B axis_obstruction.py` beside `offset-grid.py`. Exact rational arithmetic checks the premises and inequalities below for the synthetic `world_frames()` entries 88–109. Float summaries are for display. Each input has an approaching pair of loop indices (0,1) for negative distances or (1,2) for positive distances. The proof uses one pair per input and never reads a kernel result.

Assume convex output loops with world binary64 endpoints, line and circular-arc edges, and per-loop support error at most ε = binary64(1e-7) in every unit direction. Two independently sufficient extra hypotheses follow below. These results do not exclude local representations, a different contract or other curve families. They do not turn refusals into successful operations.

## Common geometry

The original right edges have x coordinates X+5 and X−5 for integer X near 901000000. Their target offsets have magnitude d = 5−δ, with δ = 2⁻⁵⁰. The outer sharp right edge is at X+δ and the inner rounded right edge at X−δ. The latter has a straight portion over [a,b] of length L ≥ 20. Nearby binary64 abscissae have spacing s = 2⁻²³ > ε+δ. Both sets of output vertices therefore have x ≤ X.

Write f(y) for the inner loop's rightmost x. Convex support bounds put the output between the ideal body eroded by ε and the ideal body dilated by ε. This follows by intersecting supporting halfplanes in all directions. Thus f(y) ≥ X−δ−ε > X−s over [a,b]. At a−t and b+t for t = 0.0015, f exists and is strictly below X−s since (d+ε)² − (5−s)² < t² and t < d−ε. The rise needed from X−s to f(a) or f(b) is at least s−δ−ε = 1.92092886626e−8.

## A. Strict enclosure by the outer chord polygon

This is the witness used by `certifyNested`. It forces f < X everywhere. The connected region f > X−s includes [a,b] and cannot contain any vertex. Its endpoints have x = X−s, so it is one circular segment, with no radius assumption. Let A ≥ L/2 be its half chord length and 0 < H < s its sagitta. At distance u ≤ t in y from the first chord endpoint the rise is

    sqrt(D² + 2Au − u²) − D ≤ Au/D
    D = R − H = (A² − H²)/(2H)
    Au/D ≤ 2st / (L/2 − s²/(L/2)) ≤ 3.577e−11.

This is too small at a. Even unlimited radii and a relaxed total-area tolerance cannot satisfy this witness.

## B. Ordinary strict containment with exact radii ≤ 30000000

The radius cap here is an explicit mathematical hypothesis. For context the kernel guard compares a floating-point radius to ε/(16·2⁻⁵²) ≈ 28147498. The script checks the threshold and does not prove the numerical implementation of that guard.

A convex right-hand arc spanning y-length w in an x-strip of thickness h has w² ≤ 8Rh. Indeed its second derivative in y is at most −1/R, so the midpoint exceeds the mean endpoint value by at least w²/(8R). In a strip of thickness ε+δ the span is therefore less than 5.

Write g for the outer right envelope, a concave function. The region g > X is a single interval if present. There are no vertices in it, and a line between vertices x ≤ X cannot enter it. Hence this interval is on one arc in the strip X < g ≤ X+δ+ε, of span less than 5.

The intervals [a−t,a+7] and [b−7,b+t] are separated by at least 6. On at least one of them g ≤ X throughout, so strict nesting implies f < X. Reflect y if needed to take the first interval. Starting at the crossing x = X−s between a−t and a, f stays above X−s through a+7 by concavity. This piece has no internal vertex. A circular arc is impossible since [a,a+7] spans 7 in a strip of thickness ε+δ. A straight line could rise by at most st/7 from the crossing to a, again below s−δ−ε. This proves the second obstruction independently of the chord witness.
