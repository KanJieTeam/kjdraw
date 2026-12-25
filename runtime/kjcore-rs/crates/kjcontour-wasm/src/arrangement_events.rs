//! Intersections of closed line and minor-arc segments, with no proximity
//! tolerance. Use exact binary rationals for the supports and the signs
//! of quadratic surds. Round just the final coordinates, never the roots
//! used for incidence, tangency or trimming.
use super::PlineVertex;
use std::cmp::Ordering;
use std::ops::{Add, Mul, Sub};

type XY = [f64; 2];
type Pair = [D; 2];
const UNCERTAIN: &str = "Arrangement cannot preserve distinct intersection coordinates";

// A signed integer times 2^exp. Products used in the final squared
// comparisons can have nonzero terms far below 2^-1074. Little-endian
// limbs avoid both underflow and a dependency in the WASM module.
#[derive(Clone, Default)]
struct D {
    sign: i8,
    exp: i32,
    words: Vec<u64>,
}

fn d(x: f64) -> D {
    if x == 0. {
        return D::default();
    }
    let bits = x.abs().to_bits();
    let biased = (bits >> 52) as i32;
    let mant = (bits & ((1_u64 << 52) - 1)) | if biased == 0 { 0 } else { 1_u64 << 52 };
    let shift = mant.trailing_zeros();
    D {
        sign: if x < 0. { -1 } else { 1 },
        exp: biased.max(1) - 1075 + shift as i32,
        words: vec![mant >> shift],
    }
}

impl D {
    fn pack(mut words: Vec<u64>, sign: i8, exp: i32) -> Self {
        while words.last() == Some(&0) {
            words.pop();
        }
        if words.is_empty() {
            return Self::default();
        }
        Self { sign, exp, words }
    }
    fn neg(mut self) -> Self {
        self.sign = -self.sign;
        self
    }
    fn sq(&self) -> Self {
        self * self
    }
    fn shifted(&self, exp: i32) -> Vec<u64> {
        let n = (self.exp - exp) as usize;
        let mut result = vec![0; n / 64];
        let mut carry = 0;
        for &x in &self.words {
            let w = ((x as u128) << (n % 64)) | carry;
            result.push(w as u64);
            carry = w >> 64;
        }
        if carry != 0 {
            result.push(carry as u64);
        }
        result
    }
    fn combine(&self, b: &Self, op: i8) -> Self {
        if b.sign == 0 {
            return self.clone();
        }
        if self.sign == 0 {
            return if op < 0 { b.clone().neg() } else { b.clone() };
        }
        let exp = self.exp.min(b.exp);
        let (mut x, mut y) = (self.shifted(exp), b.shifted(exp));
        let mut sign = self.sign;
        if sign == b.sign * op {
            x.resize(x.len().max(y.len()), 0);
            let mut carry = 0_u128;
            for (i, w) in x.iter_mut().enumerate() {
                carry += *w as u128 + y.get(i).copied().unwrap_or(0) as u128;
                *w = carry as u64;
                carry >>= 64;
            }
            if carry != 0 {
                x.push(carry as u64);
            }
        } else {
            let cmp = x
                .len()
                .cmp(&y.len())
                .then_with(|| x.iter().rev().cmp(y.iter().rev()));
            match cmp {
                Ordering::Equal => return Self::default(),
                Ordering::Less => {
                    std::mem::swap(&mut x, &mut y);
                    sign = -sign;
                }
                Ordering::Greater => {}
            }
            let mut borrow = 0_i128;
            for (i, w) in x.iter_mut().enumerate() {
                let v = *w as i128 - y.get(i).copied().unwrap_or(0) as i128 + borrow;
                *w = v as u64;
                borrow = v >> 64;
            }
            debug_assert_eq!(borrow, 0);
        }
        Self::pack(x, sign, exp)
    }
    // A leading approximation scaled near one. Used only to seed the
    // correctly rounded search below. No decision relies on its accuracy.
    fn leading(&self) -> (f64, i32) {
        let Some(&hi) = self.words.last() else {
            return (0., 0);
        };
        let n = self.words.len();
        let shift = 63 - hi.leading_zeros() as i32;
        let lo = if n > 1 {
            self.words[n - 2] as f64 * 2_f64.powi(-64)
        } else {
            0.
        };
        (
            (hi as f64 + lo) * (self.sign as f64) * 2_f64.powi(-shift),
            self.exp + 64 * (n as i32 - 1) + shift,
        )
    }
}
impl Add for &D {
    type Output = D;
    fn add(self, b: Self) -> D {
        self.combine(b, 1)
    }
}
impl Sub for &D {
    type Output = D;
    fn sub(self, b: Self) -> D {
        self.combine(b, -1)
    }
}
impl Mul for &D {
    type Output = D;
    fn mul(self, b: Self) -> D {
        if self.sign == 0 || b.sign == 0 {
            return D::default();
        }
        let mut out = vec![0; self.words.len() + b.words.len()];
        for (i, &x) in self.words.iter().enumerate() {
            let mut carry = 0_u128;
            for (j, &y) in b.words.iter().enumerate() {
                let v = x as u128 * y as u128 + out[i + j] as u128 + carry;
                out[i + j] = v as u64;
                carry = v >> 64;
            }
            out[i + b.words.len()] = carry as u64;
        }
        D::pack(out, self.sign * b.sign, self.exp + b.exp)
    }
}

fn dot(a: &Pair, b: &Pair) -> D {
    &(&a[0] * &b[0]) + &(&a[1] * &b[1])
}
fn cross(a: &Pair, b: &Pair) -> D {
    &(&a[0] * &b[1]) - &(&a[1] * &b[0])
}
fn minus(a: &Pair, b: &Pair) -> Pair {
    [&a[0] - &b[0], &a[1] - &b[1]]
}
fn perp(a: &Pair) -> Pair {
    [a[1].clone().neg(), a[0].clone()]
}
fn scale(a: &Pair, n: &D) -> Pair {
    [&a[0] * n, &a[1] * n]
}
fn xy(a: PlineVertex) -> XY {
    [a.x, a.y]
}

// Sign of a+b sqrt(delta), where delta >= 0.
fn sign(a: &D, b: &D, delta: &D) -> i8 {
    if b.sign == 0 || delta.sign == 0 {
        return a.sign;
    }
    if a.sign == 0 || a.sign == b.sign {
        return b.sign;
    }
    a.sign * (&a.sq() - &(&b.sq() * delta)).sign
}

// Exact comparison with both binary64 rounding boundaries validates every
// candidate. Rationalize opposite signs to avoid cancellation in the seed.
fn rounded(a: &D, b: &D, delta: &D, w: &D) -> Result<f64, String> {
    let (mut m, mut e) = a.leading();
    let (v, j) = w.leading();
    let mut divisor = v;
    let mut divisor_exp = j;
    if b.sign != 0 && delta.sign != 0 {
        let (y, i) = b.leading();
        let (z, h) = delta.leading();
        let y = y * (if h & 1 == 0 { z } else { 2. * z }).sqrt();
        let i = i + (h >> 1);
        let height = if a.sign == 0 { i } else { e.max(i) };
        let x = if a.sign == 0 {
            0.
        } else {
            m * 2_f64.powi((e - height).max(-100))
        };
        let y = y * 2_f64.powi((i - height).max(-100));
        if a.sign == -b.sign {
            let conjugate = &a.sq() - &(&b.sq() * delta);
            (m, e) = conjugate.leading();
            divisor *= x - y;
            divisor_exp += height;
        } else {
            m = x + y;
            e = height;
        }
    }
    if m == 0. {
        return Ok(0.);
    }
    let exponent = e - divisor_exp;
    if !(-1018..=64).contains(&exponent) {
        return Err(UNCERTAIN.into());
    }
    let mut value = (m / divisor) * 2_f64.powi(exponent);
    let compare = |x, y| {
        let twice = &d(x) + &d(y);
        sign(&(a - &(&(&twice * &d(0.5)) * w)), b, delta)
    };
    for _ in 0..16 {
        let odd = value.to_bits() & 1 == 1;
        let lo = compare(value.next_down(), value);
        if lo < 0 || (lo == 0 && odd) {
            value = value.next_down();
            continue;
        }
        let hi = compare(value, value.next_up());
        if hi > 0 || (hi == 0 && odd) {
            value = value.next_up();
            continue;
        }
        return Ok(value);
    }
    Err(UNCERTAIN.into())
}

// Support equation k |X|² + l·X + m = 0. A line has k = 0.
// For an arc multiply by sign(bulge) so the quadratic coefficient
// is positive and no division by a small bulge is necessary.
struct Edge {
    start: Pair,
    dir: Pair,
    k: D,
    l: Pair,
    m: D,
    turn: i8,
}

impl Edge {
    fn new(a: PlineVertex, b: PlineVertex) -> Result<Self, String> {
        if ![a.x, a.y, b.x, b.y, a.bulge].iter().all(|x| x.is_finite())
            || xy(a) == xy(b)
            || a.bulge.abs() > 1.
        {
            return Err("Invalid arrangement edge".into());
        }
        let start = xy(a).map(d);
        let end = xy(b).map(d);
        let dir = minus(&end, &start);
        let t = d(a.bulge);
        let turn = t.sign;
        let k = d(2. * a.bulge.abs());
        let l = if turn == 0 {
            perp(&dir)
        } else {
            let sum = [&start[0] + &end[0], &start[1] + &end[1]];
            let h = &(&d(1.) - &t.sq()) * &d(turn as f64);
            minus(&scale(&sum, &k.clone().neg()), &scale(&perp(&dir), &h))
        };
        let m = (&(&k * &dot(&start, &start)) + &dot(&l, &start)).neg();
        Ok(Self {
            start,
            dir,
            k,
            l,
            m,
            turn,
        })
    }

    // Solve on the infinite support first. For minor arcs the signed
    // chord half-plane selects precisely the closed circular segment.
    fn accepts(&self, r: &Root) -> bool {
        let rel = minus(&r.p, &scale(&self.start, &r.w));
        if self.turn != 0 {
            return self.turn * sign(&cross(&self.dir, &rel), &cross(&self.dir, &r.q), &r.delta)
                <= 0;
        }
        let along = dot(&self.dir, &rel);
        let slope = dot(&self.dir, &r.q);
        let end = &dot(&self.dir, &self.dir) * &r.w;
        sign(&along, &slope, &r.delta) >= 0 && sign(&(&along - &end), &slope, &r.delta) <= 0
    }

    fn axis(&self, other: &Self) -> (Pair, D) {
        if other.turn == 0 {
            return (other.l.clone(), other.m.clone());
        }
        (
            minus(&scale(&other.l, &self.k), &scale(&self.l, &other.k)),
            &(&other.m * &self.k) - &(&self.m * &other.k),
        )
    }
    fn same(&self, other: &Self) -> bool {
        if self.turn == 0 || other.turn == 0 {
            return self.turn == other.turn
                && cross(&self.dir, &other.dir).sign == 0
                && cross(&self.dir, &minus(&other.start, &self.start)).sign == 0;
        }
        let (h, m) = self.axis(other);
        h[0].sign == 0 && h[1].sign == 0 && m.sign == 0
    }
}

struct Root {
    p: Pair,
    q: Pair,
    delta: D,
    w: D,
}

impl Root {
    fn rational(p: Pair, w: D) -> Self {
        Self {
            p,
            q: [d(0.), d(0.)],
            delta: d(0.),
            w,
        }
    }
    fn write(&self, endpoints: &[XY; 4]) -> Result<XY, String> {
        let matches = |vertex: &XY| {
            vertex.iter().enumerate().all(|(i, &coordinate)| {
                let offset = &self.p[i] - &(&self.w * &d(coordinate));
                sign(&offset, &self.q[i], &self.delta) == 0
            })
        };
        let [x, y] = [0, 1].map(|i| rounded(&self.p[i], &self.q[i], &self.delta, &self.w));
        let (Ok(x), Ok(y)) = (x, y) else {
            // A known endpoint needs no construction even if one of its
            // coordinates is outside the normal rounding seed range.
            return endpoints
                .iter()
                .find(|v| matches(v))
                .copied()
                .ok_or_else(|| UNCERTAIN.into());
        };
        let out = [x, y];
        if let Some(vertex) = endpoints.iter().find(|v| **v == out) {
            return if matches(vertex) {
                Ok(*vertex)
            } else {
                Err(UNCERTAIN.into())
            };
        }
        Ok(out)
    }
}

pub(super) fn same_support(
    a: PlineVertex,
    b: PlineVertex,
    c: PlineVertex,
    end: PlineVertex,
) -> Result<bool, String> {
    Ok(Edge::new(a, b)?.same(&Edge::new(c, end)?))
}

pub(super) fn events(
    a: PlineVertex,
    b: PlineVertex,
    c: PlineVertex,
    end: PlineVertex,
) -> Result<Vec<XY>, String> {
    let mut left = Edge::new(a, b)?;
    let mut right = Edge::new(c, end)?;
    if left.turn == 0 && right.turn != 0 {
        std::mem::swap(&mut left, &mut right);
    }
    let endpoints = [xy(a), xy(b), xy(c), xy(end)];
    let mut out = Vec::new();
    if left.same(&right) {
        // Coincidence and collinearity: only endpoints lying on both
        // closed pieces are split events, including a one-point contact.
        for v in endpoints {
            let root = Root::rational(v.map(d), d(1.));
            if left.accepts(&root) && right.accepts(&root) && !out.contains(&v) {
                out.push(v);
            }
        }
    } else {
        let mut emit = |r: Root| -> Result<(), String> {
            if left.accepts(&r) && right.accepts(&r) {
                let v = r.write(&endpoints)?;
                if out.contains(&v) {
                    return Err(UNCERTAIN.into());
                }
                out.push(v);
            }
            Ok(())
        };
        if left.turn == 0 {
            let mut den = cross(&left.l, &right.l);
            if den.sign != 0 {
                let mut p = perp(&minus(&scale(&right.l, &left.m), &scale(&left.l, &right.m)));
                if den.sign < 0 {
                    p = p.map(D::neg);
                    den = den.neg();
                }
                emit(Root::rational(p, den))?;
            }
        } else {
            // Intersect the radical axis h·X+m=0 with the left circle.
            // In coordinates Z=2kX+l, |Z|²=R and h·Z=V. Both candidates
            // have denominator 2k|h|², including an exact tangent (one root).
            let (h, m) = left.axis(&right);
            let h2 = dot(&h, &h);
            if h2.sign != 0 {
                let twice = &d(2.) * &left.k;
                let radius = &dot(&left.l, &left.l) - &(&(&twice * &d(2.)) * &left.m);
                let v = &dot(&h, &left.l) - &(&twice * &m);
                let delta = &(&radius * &h2) - &v.sq();
                if delta.sign >= 0 {
                    let p = minus(&scale(&h, &v), &scale(&left.l, &h2));
                    let q = perp(&h);
                    let w = &twice * &h2;
                    if delta.sign > 0 {
                        emit(Root {
                            p: p.clone(),
                            q: q.clone().map(D::neg),
                            w: w.clone(),
                            delta: delta.clone(),
                        })?;
                    }
                    emit(Root { p, q, w, delta })?;
                }
            }
        }
    }
    out.sort_by(|a, b| a[0].total_cmp(&b[0]).then_with(|| a[1].total_cmp(&b[1])));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn v(x: f64, y: f64, k: f64) -> PlineVertex {
        PlineVertex::new(x, y, k)
    }
    fn line(x: f64, y: f64) -> PlineVertex {
        v(x, y, 0.)
    }
    fn check(a: PlineVertex, b: PlineVertex, c: PlineVertex, e: PlineVertex, want: &[XY]) {
        let rev = |x: PlineVertex, y: PlineVertex| (v(y.x, y.y, -x.bulge), x);
        for (a, b) in [(a, b), rev(a, b)] {
            for (c, e) in [(c, e), rev(c, e)] {
                assert_eq!(events(a, b, c, e).unwrap(), want);
                assert_eq!(events(c, e, a, b).unwrap(), want);
            }
        }
    }
    #[test]
    fn coincident_circles_do_not_require_matching_chords() {
        let (a, b) = (v(25., 0., 0.5), line(-7., 24.));
        let (c, e) = (v(0., 25., 1.), line(0., -25.));
        assert!(same_support(a, b, c, e).unwrap());
        check(a, b, c, e, &[[-7., 24.], [0., 25.]]);
        let shifted = v(25., 0., 0.5_f64.next_up());
        assert!(!same_support(shifted, b, c, e).unwrap());
        let tiny = f64::from_bits(1);
        check(
            line(0., tiny),
            line(0., 1.),
            line(-1., tiny),
            line(1., tiny),
            &[[0., tiny]],
        );
    }

    #[test]
    fn line_crossing_disjoint_and_exact_overlap() {
        let (a, b) = (line(0., 0.), line(6., 0.));
        check(a, b, line(1., -1.), line(2., 2.), &[[4. / 3., 0.]]);
        check(a, b, line(2., 0.), line(7., 0.), &[[2., 0.], [6., 0.]]);
        check(a, b, line(6., 0.), line(7., 0.), &[[6., 0.]]);
        check(a, b, line(6_f64.next_up(), 0.), line(7., 0.), &[]);
        check(a, b, line(0., 1e-200), line(6., 1e-200), &[]);
        check(
            line(0., 0.),
            line(1., 1.),
            line(0., 1e-100),
            line(1., 1_f64.next_down()),
            &[[1e-100 / (1e-100 + 2_f64.powi(-53)); 2]],
        );
    }

    #[test]
    fn line_arc_tangent_and_one_ulp_neighbours() {
        let (a, b) = (v(-1., 0., -1.), line(1., 0.));
        let at = |y, want: &[XY]| check(a, b, line(-2., y), line(2., y), want);
        at(-0.25, &[]);
        at(0., &[[-1., 0.], [1., 0.]]);
        at(1., &[[0., 1.]]);
        at(1_f64.next_up(), &[]);
        let y = 1_f64.next_down();
        let x = 2_f64.powi(-26);
        at(y, &[[-x, y], [x, y]]);
        check(
            v(-1., 0., 0.5),
            line(1., 0.),
            line(0., -1.),
            line(0., 0.),
            &[[0., -0.5]],
        );
        check(
            v(-1., 0., 1e-8),
            line(1., 0.),
            line(0., -1.),
            line(0., 0.),
            &[[0., -1e-8]],
        );
    }

    #[test]
    fn overlap_is_closed_and_distinct_from_near_coincidence() {
        let (a, b) = (v(-1., 0., -1.), line(1., 0.));
        check(a, b, a, b, &[[-1., 0.], [1., 0.]]);
        check(a, b, v(-1., 0., 1.), b, &[[-1., 0.], [1., 0.]]);
        let (c, e) = (v(0., -1., 1.), line(0., 1.));
        assert!(same_support(a, b, c, e).unwrap());
        check(a, b, c, e, &[[0., 1.], [1., 0.]]);
        let almost = v(-1., 0., -1_f64.next_down());
        assert!(!same_support(a, b, almost, b).unwrap());
        check(a, b, almost, b, &[[-1., 0.], [1., 0.]]);
        check(a, b, v(-2., 0., -1.), line(2., 0.), &[]);
    }

    #[test]
    fn arc_arc_exact_tangent_and_cut() {
        let (a, b) = (v(-1., 0., -1.), line(1., 0.));
        let at = |y, want: &[XY]| check(a, b, v(-1., y, 1.), line(1., y), want);
        at(2., &[[0., 1.]]);
        at(2_f64.next_up(), &[]);
        let y = 2_f64.next_down();
        let x = 2_f64.powi(-26);
        at(y, &[[-x, y / 2.], [x, y / 2.]]);
        check(
            v(-5., 0., -1.),
            line(5., 0.),
            v(1., 0., -1.),
            line(11., 0.),
            &[[3., 4.]],
        );
        check(
            a,
            b,
            v(0., 0., -1.),
            line(2., 0.),
            &[[0.5, 3_f64.sqrt() / 2.]],
        );
        check(a, b, v(-0.5, 0.5, -1.), line(0.5, 0.5), &[[0., 1.]]);
    }

    #[test]
    fn distinct_incidence_cannot_round_to_an_existing_vertex_or_root() {
        assert!(events(
            line(1., 0.),
            line(2., 0.),
            line(1., -1.),
            line(1_f64.next_up(), 1.)
        )
        .is_err());
        let x = 99_000_000.;
        let y = 0.125_f64.next_down();
        assert!(events(
            v(x - 0.125, 0., -1.),
            line(x + 0.125, 0.),
            line(x - 1., y),
            line(x + 1., y)
        )
        .is_err());
        assert!(events(line(0., 0.), line(0., 0.), line(1., 0.), line(1., 1.)).is_err());
    }

    #[test]
    fn exact_rounding_of_midpoints_prefers_even() {
        let a = 1_f64;
        let b = a.next_up();
        let c = b.next_up();
        for (lo, hi, want) in [(a, b, a), (b, c, c), (-b, -a, -a), (-c, -b, -c)] {
            assert_eq!(
                rounded(&(&d(lo) + &d(hi)), &d(0.), &d(0.), &d(2.)).unwrap(),
                want
            );
        }
    }
}
