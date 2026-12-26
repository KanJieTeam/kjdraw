//! Intersections of closed line and circular-arc segments, with no proximity
//! tolerance. Use exact binary rationals for the supports and the signs
//! of quadratic surds. Round just the final coordinates, never the roots
//! used for incidence, tangency or trimming.
#[path = "chord.rs"]
pub(crate) mod chord;
#[path = "neck.rs"]
pub(crate) mod neck;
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

// Compare the signed double area of a straight ring to the reported
// value without losing small cross products in the summation.
pub(super) fn exact_linear_area(p: &super::Polyline, area: f64) -> bool {
    use super::PlineSource;
    if area == 0. || !area.is_finite() {
        return false;
    }
    let mut residual = d(-2. * area);
    for (a, b) in p.iter_segments() {
        if a.bulge != 0. {
            return false;
        }
        residual = &residual + &cross(&xy(a).map(d), &xy(b).map(d));
    }
    residual.sign == 0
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

// Offset cuts have exact expansions through degree four. The squared
// comparison can contain terms below the smallest binary64 subnormal.
pub(super) fn offset_cut_sign(a: &[f64], b: &[f64], delta: &[f64]) -> i8 {
    fn sum(parts: &[f64]) -> D {
        parts.iter().fold(D::default(), |s, &x| &s + &d(x))
    }
    sign(&sum(a), &sum(b), &sum(delta))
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
        if a.bulge.abs() > 1e6 {
            return Err("Invalid arrangement edge".into());
        }
        Self::support(a, b)
    }
    fn support(a: PlineVertex, b: PlineVertex) -> Result<Self, String> {
        if ![a.x, a.y, b.x, b.y, a.bulge].iter().all(|x| x.is_finite()) || xy(a) == xy(b) {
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

    // A circle input denotes one directed semicircle. Never round cx +/- r:
    // both endpoints may project to the very same binary64 coordinate.
    // For a unit bulge the support is 2 |X|^2 - 4 C.X + 2 (|C|^2 - r^2).
    // The exact signed diameter and turn select the closed half-plane.
    fn semicircle(cx: f64, cy: f64, radius: f64, turn: i8, half: u8) -> Self {
        let center = [d(cx), d(cy)];
        let r = d(radius);
        let left = &center[0] - &r;
        let right = &center[0] + &r;
        let (from, to) = if half == 0 {
            (left, right)
        } else {
            (right, left)
        };
        let dx = &to - &from;
        let k = d(2.);
        let l = scale(&center, &d(-4.));
        let m = &k * &(&dot(&center, &center) - &r.sq());
        Self {
            start: [from, center[1].clone()],
            dir: [dx, D::default()],
            k,
            l,
            m,
            turn,
        }
    }

    // Solve on the infinite support first. For either sweep the signed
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

// Reconstruct a directed subarc from two points on its exact parent circle.
// For radius vectors U,V in a common scale, let D=|V-U|² and
// S=2*turn*cross(U,V). Then D*k² + 2*S*k - D = 0 for k=tan(|sweep|/4).
// Compare against binary64 midpoints before rounding the positive root.
// Projected event coordinates can be off-circle. Those are outside the
// scope of this construction and must not be silently projected back.
pub(super) fn subarc_bulge(
    a: PlineVertex,
    b: PlineVertex,
    from: XY,
    to: XY,
    level: &mut u8,
) -> Result<Option<f64>, String> {
    let circle = Edge::new(a, b)?;
    if circle.turn == 0 || from == to {
        return Ok(None);
    }
    *level = (*level).max(3);
    let radius = |p: XY| {
        let x = p.map(d);
        let residual = &(&(&circle.k * &dot(&x, &x)) + &dot(&circle.l, &x)) + &circle.m;
        if residual.sign != 0 {
            return None;
        }
        let twice = &circle.k + &circle.k;
        let delta = scale(&x, &twice);
        Some([&delta[0] + &circle.l[0], &delta[1] + &circle.l[1]])
    };
    let (Some(u), Some(v)) = (radius(from), radius(to)) else {
        return Ok(None);
    };
    let chord = minus(&v, &u);
    let length2 = dot(&chord, &chord);
    let cr = cross(&u, &v);
    if a.bulge.abs() <= 1. && cr.sign != 0 && cr.sign != circle.turn {
        return Err("Inconsistent subarc orientation".into());
    }
    let s = &cr * &d(-2. * circle.turn as f64);
    let delta = &s.sq() + &length2.sq();
    *level = 4;
    let magnitude = rounded(&s, &d(1.), &delta, &length2)?;
    if !(0. < magnitude && magnitude <= a.bulge.abs()) {
        return Err("Unrepresentable subarc bulge".into());
    }
    Ok(Some(magnitude * circle.turn as f64))
}

pub(super) fn same_support(
    a: PlineVertex,
    b: PlineVertex,
    c: PlineVertex,
    end: PlineVertex,
) -> Result<bool, String> {
    Ok(Edge::new(a, b)?.same(&Edge::new(c, end)?))
}

#[cfg(test)]
pub(super) fn events(
    a: PlineVertex,
    b: PlineVertex,
    c: PlineVertex,
    end: PlineVertex,
) -> Result<Vec<XY>, String> {
    events_with_level(a, b, c, end, &mut 1)
}

pub(super) fn events_with_level(
    a: PlineVertex,
    b: PlineVertex,
    c: PlineVertex,
    end: PlineVertex,
    level: &mut u8,
) -> Result<Vec<XY>, String> {
    if let Some(out) = filter::run(a, b, c, end) {
        *level = (*level).max(if out.is_empty() { 2 } else { 4 });
        return Ok(out);
    }
    *level = (*level).max(3);
    let out = exact_events(a, b, c, end)?;
    let endpoints = [xy(a), xy(b), xy(c), xy(end)];
    if out.iter().any(|p| !endpoints.contains(p)) {
        *level = 4;
    }
    Ok(out)
}

// A ray probe with positive common denominator. This lets the span
// classifier use the exact parent circle even when a point on it has
// no binary64 representation.
pub(super) struct Probe {
    p: Pair,
    w: D,
}

impl Probe {
    pub(super) fn at(point: XY) -> Self {
        Self {
            p: point.map(d),
            w: d(1.),
        }
    }

    pub(super) fn on_arc(a: PlineVertex, b: PlineVertex, t: f64) -> Self {
        let start = xy(a).map(d);
        let dir = minus(&xy(b).map(d), &start);
        let k = d(a.bulge);
        let t = d(t);
        let s = &d(1.) - &t;
        let k2 = k.sq();
        let den = &d(1.) + &(&k2 * &(&s - &t).sq());
        let along = &t * &(&d(1.) + &(&k2 * &(&t - &s)));
        let normal = &(&(&d(2.) * &k) * &t) * &s;
        let p = minus(
            &scale(&start, &den),
            &minus(&scale(&perp(&dir), &normal), &scale(&dir, &along)),
        );
        Self { p, w: den }
    }

    pub(super) fn crossing(&self, a: PlineVertex, b: PlineVertex) -> Option<bool> {
        let start = scale(&xy(a).map(d), &self.w);
        let end = scale(&xy(b).map(d), &self.w);
        let u = minus(&self.p, &start);
        let v = minus(&self.p, &end);
        let edge = minus(&end, &start);
        let orientation = cross(&edge, &u);
        let chord = dot(&u, &v);
        if orientation.sign == 0 && (chord.sign == 0 || (a.bulge == 0. && chord.sign < 0)) {
            return None;
        }
        // Symbolic perturbation (+epsilon^2,+epsilon) agrees with the
        // half-open ray, including vertical and horizontal chord interiors.
        let left = if orientation.sign != 0 {
            orientation.sign > 0
        } else if edge[0].sign != 0 {
            edge[0].sign > 0
        } else {
            edge[1].sign < 0
        };
        let straddles = (u[1].sign < 0) != (v[1].sign < 0);
        let parity = straddles && (left == (edge[1].sign > 0));
        if a.bulge == 0. || left != (a.bulge < 0.) {
            return Some(parity);
        }
        let k = d(a.bulge);
        let power = &(&d(2. * a.bulge.abs()) * &chord)
            - &(&(&d(1.) - &k.sq()) * &(&d(a.bulge.signum()) * &orientation));
        if power.sign == 0 {
            return None;
        }
        Some(parity ^ (power.sign < 0))
    }
}

fn exact_events(
    a: PlineVertex,
    b: PlineVertex,
    c: PlineVertex,
    end: PlineVertex,
) -> Result<Vec<XY>, String> {
    contacts(a, b, c, end).map(|pair| pair.0)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Support {
    Transverse,
    Tangent,
    Coincident,
}

pub(super) fn contacts(
    a: PlineVertex,
    b: PlineVertex,
    c: PlineVertex,
    end: PlineVertex,
) -> Result<(Vec<XY>, Support), String> {
    let left = Edge::new(a, b)?;
    let right = Edge::new(c, end)?;
    let endpoints = [xy(a), xy(b), xy(c), xy(end)];
    let mut out = Vec::new();
    let support = support_roots(&left, &right, |r| -> Result<(), String> {
        let v = r.write(&endpoints)?;
        if out.contains(&v) {
            return Err(UNCERTAIN.into());
        }
        out.push(v);
        Ok(())
    })?;
    if support == Support::Coincident {
        // Coincidence and collinearity: only endpoints lying on both
        // closed pieces are split events, including a one-point contact.
        for v in endpoints {
            let root = Root::rational(v.map(d), d(1.));
            if left.accepts(&root) && right.accepts(&root) && !out.contains(&v) {
                out.push(v);
            }
        }
    }
    out.sort_by(|a, b| a[0].total_cmp(&b[0]).then_with(|| a[1].total_cmp(&b[1])));
    Ok((out, support))
}

// Keep the exact incidence test common to the binary64 and algebraic ABIs.
// A coincident pair has no isolated support roots. The legacy caller adds
// its shared endpoints separately. The event ABI returns null instead.
fn support_roots<E>(
    a: &Edge,
    b: &Edge,
    mut visit: impl FnMut(Root) -> Result<(), E>,
) -> Result<Support, E> {
    let (left, right) = if a.turn == 0 && b.turn != 0 {
        (b, a)
    } else {
        (a, b)
    };
    if left.same(right) {
        return Ok(Support::Coincident);
    }
    let mut support = Support::Transverse;
    let mut emit = |r: Root| {
        if left.accepts(&r) && right.accepts(&r) {
            visit(r)?;
        }
        Ok::<(), E>(())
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
        let (h, m) = left.axis(right);
        let h2 = dot(&h, &h);
        if h2.sign != 0 {
            let twice = &d(2.) * &left.k;
            let radius = &dot(&left.l, &left.l) - &(&(&twice * &d(2.)) * &left.m);
            let v = &dot(&h, &left.l) - &(&twice * &m);
            let delta = &(&radius * &h2) - &v.sq();
            if delta.sign == 0 {
                support = Support::Tangent;
            }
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

    Ok(support)
}

// Optional event ABI. Stream each pair immediately so a large batch never
// stores a second, unbounded copy of its arbitrary-precision roots.
pub(super) mod wire {
    use super::{Edge, PlineVertex, Root, Support, D};
    use crate::{coordinate_valid, MAX_BYTES};
    use serde::de::{Deserialize, Deserializer, Error, SeqAccess, Visitor};
    use std::fmt::{self, Write};

    #[derive(Default)]
    struct Limited<T, const MAX: usize>(Vec<T>);

    // Reject excess elements during deserialization, before allocating an
    // entire hostile array. JSON byte length alone does not bound Vec length.
    impl<'de, T: Deserialize<'de>, const MAX: usize> Deserialize<'de> for Limited<T, MAX> {
        fn deserialize<Ds: Deserializer<'de>>(de: Ds) -> Result<Self, Ds::Error> {
            struct Items<T, const N: usize>(std::marker::PhantomData<T>);
            impl<'de, T: Deserialize<'de>, const N: usize> Visitor<'de> for Items<T, N> {
                type Value = Limited<T, N>;
                fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                    write!(f, "at most {N} items")
                }
                fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
                    let mut items = Vec::new();
                    while let Some(v) = seq.next_element()? {
                        if items.len() == N {
                            return Err(A::Error::custom("too many event items"));
                        }
                        items.push(v);
                    }
                    Ok(Limited(items))
                }
            }
            de.deserialize_seq(Items::<T, MAX>(std::marker::PhantomData))
        }
    }

    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Request {
        edges: Limited<[f64; 5], 4096>,
        // Selectors are integer tokens. The field may be omitted, but
        // explicit null or malformed entries must never mean "no circles".
        #[serde(default)]
        circles: Limited<(f64, f64, f64, i8, u8), 4096>,
        pairs: Limited<[usize; 2], 1024>,
    }

    struct Output(String);
    impl Write for Output {
        fn write_str(&mut self, s: &str) -> fmt::Result {
            if s.len() > MAX_BYTES - self.0.len() {
                return Err(fmt::Error);
            }
            self.0.push_str(s);
            Ok(())
        }
    }

    impl Output {
        // JSON [signed lowercase hexadecimal, binary exponent]. Words are
        // little endian. Only the most significant limb is left unpadded.
        fn dyadic(&mut self, x: &D) -> fmt::Result {
            self.write_str("[\"")?;
            if x.sign < 0 {
                self.write_char('-')?;
            }
            if let Some((hi, rest)) = x.words.split_last() {
                write!(self, "{hi:x}")?;
                for word in rest.iter().rev() {
                    write!(self, "{word:016x}")?;
                }
            } else {
                self.write_char('0')?;
            }
            write!(self, "\",{}]", x.exp)
        }

        fn root(&mut self, r: &Root) -> fmt::Result {
            self.write_char('[')?;
            for (i, x) in [&r.p[0], &r.p[1], &r.q[0], &r.q[1], &r.delta, &r.w]
                .into_iter()
                .enumerate()
            {
                if i != 0 {
                    self.write_char(',')?;
                }
                self.dyadic(x)?;
            }
            self.write_char(']')
        }

        fn pair(&mut self, left: &Edge, right: &Edge) -> fmt::Result {
            let mut first = true;
            let support = super::support_roots(left, right, |root| {
                self.write_char(if first { '[' } else { ',' })?;
                first = false;
                self.root(&root)
            })?;
            match support {
                Support::Coincident => self.write_str("null"),
                _ if first => self.write_str("[]"),
                _ => self.write_char(']'),
            }
        }
    }

    #[derive(Debug)]
    enum Failure {
        Invalid(String),
        OutputLimit,
    }
    impl From<String> for Failure {
        fn from(message: String) -> Self {
            Self::Invalid(message)
        }
    }
    impl From<&str> for Failure {
        fn from(message: &str) -> Self {
            Self::Invalid(message.into())
        }
    }
    impl From<fmt::Error> for Failure {
        fn from(_: fmt::Error) -> Self {
            Self::OutputLimit
        }
    }

    fn parse(bytes: &[u8]) -> Result<Vec<u8>, Failure> {
        if bytes.len() > MAX_BYTES
            || !bytes
                .iter()
                .find(|b| !b.is_ascii_whitespace())
                .is_some_and(|b| *b == b'{')
        {
            return Err("Invalid event request".into());
        }
        let Request {
            edges: Limited(edges),
            circles: Limited(circles),
            pairs: Limited(pairs),
        } = serde_json::from_slice(bytes)
            .map_err(|_| "Invalid event request or batch limit exceeded")?;
        for &[x, y, k, u, v] in &edges {
            if ![x, y, u, v].into_iter().all(coordinate_valid)
                || !k.is_finite()
                || k.abs() > 1e6
                || (x == u && y == v)
            {
                return Err("Invalid event edge".into());
            }
        }
        let total = edges.len() + circles.len();
        if total > 4096 {
            return Err("Event edge and circle limit exceeded".into());
        }
        for &(cx, cy, r, turn, half) in &circles {
            if ![cx, cy, r].into_iter().all(coordinate_valid)
                || r <= 0.
                || !matches!(turn, -1 | 1)
                || half > 1
            {
                return Err("Invalid event semicircle".into());
            }
        }
        if pairs.iter().flatten().any(|&i| i >= total) {
            return Err("Invalid event pair index".into());
        }
        // Construct only the current pair, including when a request has
        // thousands of circles with widely separated dyadic exponents.
        let edge = |i: usize| {
            if let Some(&[x, y, k, u, v]) = edges.get(i) {
                Edge::new(PlineVertex::new(x, y, k), PlineVertex::new(u, v, 0.))
            } else {
                let (x, y, r, turn, half) = circles[i - edges.len()];
                Ok(Edge::semicircle(x, y, r, turn, half))
            }
        };
        let mut out = Output(String::with_capacity(1024));
        out.write_char('[')?;
        for (i, [a, b]) in pairs.into_iter().enumerate() {
            if i > 0 {
                out.write_char(',')?;
            }
            out.pair(&edge(a)?, &edge(b)?)?;
        }
        out.write_char(']')?;
        Ok(out.0.into_bytes())
    }

    pub(crate) fn evaluate(bytes: &[u8]) -> (Vec<u8>, i32) {
        match parse(bytes) {
            Ok(output) => (output, 0),
            Err(error) => {
                let (message, code) = match error {
                    Failure::Invalid(message) => (message, "invalid_input"),
                    Failure::OutputLimit => (
                        "Event result exceeds the byte limit".into(),
                        "unsupported_geometry",
                    ),
                };
                (
                    serde_json::json!({"error":message,"diagnostic":{"code":code}})
                        .to_string()
                        .into_bytes(),
                    1,
                )
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use serde_json::{json, Value};
        fn run(request: Value) -> Value {
            let bytes = parse(request.to_string().as_bytes()).unwrap();
            serde_json::from_slice(&bytes).unwrap()
        }
        #[test]
        fn semicircle_subnormal_diameter_keeps_both_exact_roots() {
            let x = 901_000_000.;
            let y = -901_000_000.;
            let r = f64::from_bits(1);
            assert_eq!(x - r, x + r);
            let output = run(json!({
                "edges": [[x-1.,y,0,x+1.,y]],
                "circles": [[x,y,r,1,0],[x,y,r,-1,1]],
                "pairs": [[0,1],[1,0],[0,2],[1,2]]
            }));
            assert_eq!(output[0], output[1]);
            assert_eq!(output[0], output[2]);
            assert!(output[3].is_null());
            let roots = output[0].as_array().unwrap();
            assert_eq!(roots.len(), 2);
            assert_ne!(roots[0][2], roots[1][2]);
            assert_ne!(roots[0][4][0], "0");

            // The two roots are precisely the opposite diameter ends,
            // even though both round to x. Check before wire serialization.
            use super::super::{d, sign, support_roots};
            let circle = Edge::semicircle(x, y, r, 1, 0);
            let line = Edge::new(
                PlineVertex::new(x - 1., y, 0.),
                PlineVertex::new(x + 1., y, 0.),
            )
            .unwrap();
            let mut seen = [false; 2];
            support_roots(&circle, &line, |root| {
                let ends = [&d(x) - &d(r), &d(x) + &d(r)];
                let on = |i: usize, value: &D| {
                    sign(&(&root.p[i] - &(&root.w * value)), &root.q[i], &root.delta) == 0
                };
                assert!(on(1, &d(y)));
                let side = ends.iter().position(|v| on(0, v)).unwrap();
                assert!(!seen[side]);
                seen[side] = true;
                Ok::<(), ()>(())
            })
            .unwrap();
            assert_eq!(seen, [true, true]);
        }

        #[test]
        fn circle_pairs_preserve_closed_halves_and_coincidence() {
            let out = run(json!({
                "edges":[],
                "circles":[[0,0,5,1,1],[0,6,5,1,0],[0,6,5,1,1],[0,6,5,-1,1],
                    [0,0,5,-1,1],[10,0,5,1,0],[0,0,4,1,0]],
                "pairs":[[0,1],[0,2],[0,3],[0,4],[0,5],[0,6],[4,1]]
            }));
            // At (4,3) and (-4,3) the upper half of circle 0 crosses
            // the lower half of circle 1. Reversing both flags keeps it.
            assert_eq!(out[0].as_array().unwrap().len(), 2);
            assert_eq!(out[1], json!([]));
            assert_eq!(out[2], out[0]);
            assert!(out[3].is_null());
            assert_eq!(out[4].as_array().unwrap().len(), 1);
            assert_eq!(out[4][0][4], json!(["0", 0]));
            assert_eq!(out[5], json!([]));
            assert_eq!(out[6], json!([]));
        }

        #[test]
        fn optional_circles_keep_existing_indices_and_raw_results() {
            let mut req = json!({"edges":[[-5,0,1,5,0],[-10,-3,0,10,-3]],"pairs":[[0,1]]});
            let prior = run(req.clone());
            req["circles"] = json!([]);
            assert_eq!(run(req.clone()), prior);
            req["circles"] = json!([[0, 0, 5, 1, 0], [0, 0, 5, 1, 1], [1e9, -1e9, 1e9, -1, 0]]);
            req["pairs"] = json!([[0, 1], [2, 1], [1, 3], [0, 2], [4, 4]]);
            let out = run(req);
            assert_eq!(prior[0], out[0]);
            assert_eq!(out[0], out[1]);
            assert_eq!(out[2], json!([]));
            assert!(out[3].is_null() && out[4].is_null());
        }

        #[test]
        fn circle_validation_includes_unused_sources_and_combined_limit() {
            for circles in [
                json!(null),
                json!([[0, 0, 0, 1, 0]]),
                json!([[0, 0, -1, 1, 0]]),
                json!([[0, 0, 1, 0, 0]]),
                json!([[0, 0, 1, 2, 0]]),
                json!([[0, 0, 1, 1, 2]]),
                json!([[0, 0, 1, 1, -1]]),
                json!([[0, 0, 1, 1, 0.5]]),
                json!([[1000000001, 0, 1, 1, 0]]),
                json!([[0, -1000000001, 1, 1, 0]]),
                json!([[0, 0, 1000000001, 1, 0]]),
                json!([[0, 0, 1, 1]]),
                json!(vec![[0, 0, 1, 1, 0]; 4096]),
            ] {
                let req = json!({"edges":[[0,0,0,1,0]],"circles":circles,"pairs":[]});
                let (bytes, status) = evaluate(req.to_string().as_bytes());
                assert_eq!(status, 1);
                let error = serde_json::from_slice::<Value>(&bytes).unwrap();
                assert_eq!(error["diagnostic"]["code"], "invalid_input");
            }
            let mut req =
                json!({"edges":[[0,0,0,1,0]],"circles":vec![[0,0,1,1,0];4095],"pairs":[[1,4095]]});
            assert_eq!(run(req.clone()), json!([null]));
            req["pairs"] = json!([[0, 4096]]);
            assert!(parse(req.to_string().as_bytes()).is_err());
        }

        #[test]
        fn distinct_quadratic_roots_survive_the_same_binary64_cell() {
            let x = 99_000_000.;
            let y = 0.125_f64.next_down();
            let half = (0.125_f64 - y).sqrt() * (0.125_f64 + y).sqrt();
            assert!(half > 0. && x - half == x + half);
            let out = run(
                json!({"edges":[[x-0.125,0.,-1.,x+0.125,0.],[x-1.,y,0.,x+1.,y]],"pairs":[[0,1],[1,0]]}),
            );
            assert_eq!(out[0], out[1]);
            let roots = out[0].as_array().unwrap();
            assert_eq!(roots.len(), 2);
            for r in roots {
                assert_eq!(r.as_array().unwrap().len(), 6);
                assert_ne!(r[4][0], "0");
                assert_eq!(r[3], json!(["0", 0]));
            }
            assert_ne!(roots[0][2], roots[1][2]);
        }
        #[test]
        fn closed_segments_coincidence_and_tangency() {
            let out = run(json!({"edges":[
                [-1,0,-1,1,0],[-1,0,1,1,0],[-2,1,0,2,1],
                [2,1,0,3,1],[-2,0,0,2,0],[0,0,0,0,1],[3,0,0,3,1]
            ],"pairs":[[0,1],[2,3],[0,2],[0,3],[0,4],[4,5],[4,6]]}));
            assert!(out[0].is_null() && out[1].is_null());
            assert_eq!(out[2].as_array().unwrap().len(), 1);
            assert_eq!(out[2][0][4], json!(["0", 0]));
            assert_eq!(out[3], json!([]));
            assert_eq!(out[4].as_array().unwrap().len(), 2);
            assert_eq!(
                out[5][0],
                json!([["0", 0], ["0", 0], ["0", 0], ["0", 0], ["0", 0], ["2", 1]])
            );
            assert_eq!(out[6], json!([]));
        }
        #[test]
        fn invalid_batches_are_atomic_and_serialization_is_bounded() {
            for bad in [
                json!({"edges":[[0,0,0,0,0]],"pairs":[]}),
                json!({"edges":[[0,0,0,1000000001,0]],"pairs":[]}),
                json!({"edges":[[0,0,-1000001,1,0]],"pairs":[]}),
                json!({"edges":[[0,0,0,1,0]],"pairs":[[0,0],[0,1]]}),
                json!({"edges":vec![[0,0,0,1,0];4097],"pairs":[]}),
                json!({"edges":[[0,0,0,1,0]],"pairs":vec![[0,0];1025]}),
            ] {
                let (bytes, status) = evaluate(bad.to_string().as_bytes());
                assert_eq!(status, 1);
                let result = serde_json::from_slice::<Value>(&bytes).unwrap();
                assert!(result["error"].is_string());
                assert_eq!(result["diagnostic"]["code"], "invalid_input");
            }
            let mut out = Output(" ".repeat(MAX_BYTES - 1));
            assert!(out.write_str("[]").is_err());
            assert!(out.write_char(']').is_ok());
            assert!(out.write_char(']').is_err());
        }
        #[test]
        fn signed_limb_encoding_preserves_low_zeroes() {
            let mut out = Output(String::new());
            out.dyadic(&D {
                sign: -1,
                exp: -70,
                words: vec![10, 0, 15],
            })
            .unwrap();
            assert_eq!(out.0, r#"["-f0000000000000000000000000000000a",-70]"#);
        }
    }
}

// Intervals around a two-component centre h+l. A failed test always
// delegates the whole pair to the exact dyadic path above. Error-free
// TwoSum recovers the leading sum residual; mul_add rounds the product
// residual once. No fast-math reassociation or flush-to-zero is assumed.
mod filter {
    use super::{xy, PlineVertex, XY};
    use std::ops::{Add, Mul, Sub};
    #[derive(Clone, Copy)]
    struct B {
        h: f64,
        l: f64,
        e: f64,
    }

    fn b(h: f64) -> B {
        B { h, l: 0., e: 0. }
    }
    fn sum(x: f64, y: f64) -> (f64, f64) {
        let h = x + y;
        let z = h - x;
        (h, (x - (h - z)) + (y - z))
    }
    // At most 4 rounded operations on each low-term path, and fewer
    // than 16 nonnegative operations to accumulate the error bound.
    // The absolute floor dominates subnormal rounding of the low terms.
    const PAD: f64 = 1. + 32. * f64::EPSILON;
    const FLOOR: f64 = 64. * f64::MIN_POSITIVE;
    fn finish(h: f64, t: f64, u: f64, v: f64, e: f64) -> B {
        let (h, l) = sum(h, (t + u) + v);
        let rounding = 8. * f64::EPSILON * (t.abs() + u.abs() + v.abs());
        B {
            h,
            l,
            e: (e + rounding + FLOOR) * PAD,
        }
    }
    impl Add for B {
        type Output = B;
        fn add(self, y: B) -> B {
            let (h, t) = sum(self.h, y.h);
            finish(h, t, self.l, y.l, self.e + y.e)
        }
    }
    impl Sub for B {
        type Output = B;
        fn sub(self, y: B) -> B {
            self + B {
                h: -y.h,
                l: -y.l,
                e: y.e,
            }
        }
    }
    impl Mul for B {
        type Output = B;
        fn mul(self, y: B) -> B {
            let h = self.h * y.h;
            let t = self.h.mul_add(y.h, -h);
            let e = self.h.abs() * y.e
                + y.h.abs() * self.e
                + (self.l.abs() + self.e) * (y.l.abs() + y.e);
            finish(h, t, self.h * y.l, self.l * y.h, e)
        }
    }
    impl B {
        fn upper(self) -> f64 {
            (self.h.abs() + self.l.abs() + self.e) * PAD + FLOOR
        }
        // Certify a lower bound |value| > |h|/2 while deciding the sign.
        fn positive(self) -> Option<bool> {
            (self.h.is_finite() && self.h.abs() > 2. * (self.l.abs() + self.e) * PAD)
                .then_some(self.h > 0.)
        }
        fn sqrt(self) -> Option<B> {
            let s = self.h.sqrt();
            let a = b(s) + b(((self - b(s) * b(s)).h * 0.5) / s);
            if !a.positive()? {
                return None;
            }
            // |sqrt(x)-a| = |x-a²|/(sqrt(x)+a).
            let err = (self - a * a).upper();
            Some(B {
                e: (a.e + 2. * err / a.h + FLOOR) * PAD,
                ..a
            })
        }
        fn reciprocal(self) -> Option<B> {
            self.positive()?;
            let u = b(1. / self.h);
            let a = u + b((b(1.) - u * self).h / self.h);
            let err = (b(1.) - a * self).upper();
            Some(B {
                e: (a.e + 2. * err / self.h.abs() + FLOOR) * PAD,
                ..a
            })
        }
        fn rounded(self) -> Option<f64> {
            let half = 0.5 * (self.h.next_up() - self.h).min(self.h - self.h.next_down());
            (self.h.is_finite() && (self.l.abs() + self.e) * PAD < half).then_some(self.h)
        }
    }
    type P = [B; 2];
    fn add(a: P, c: P) -> P {
        [a[0] + c[0], a[1] + c[1]]
    }
    fn sub(a: P, c: P) -> P {
        [a[0] - c[0], a[1] - c[1]]
    }
    fn mul(a: P, s: B) -> P {
        [a[0] * s, a[1] * s]
    }
    fn dot(a: P, c: P) -> B {
        a[0] * c[0] + a[1] * c[1]
    }
    fn cross(a: P, c: P) -> B {
        a[0] * c[1] - a[1] * c[0]
    }
    fn perp(a: P) -> P {
        [b(0.) - a[1], a[0]]
    }

    fn interior(p: P, v: P, k: f64) -> Option<bool> {
        if k == 0. {
            Some(dot(v, p).positive()? && dot(v, sub(v, p)).positive()?)
        } else {
            Some(cross(v, p).positive()? != (k > 0.))
        }
    }

    // All operations use coordinates relative to a. A line is represented
    // directly by its normal. A circle uses k|X|² + l·X + m = 0.
    fn support(sum: P, dir: P, k: f64) -> (B, P) {
        let w = b(2. * k.abs());
        let l = sub(
            mul(perp(dir), b(k.signum()) * (b(k) * b(k) - b(1.))),
            mul(sum, w),
        );
        (w, l)
    }
    pub(super) fn run(
        mut a: PlineVertex,
        mut end: PlineVertex,
        mut c: PlineVertex,
        mut d: PlineVertex,
    ) -> Option<Vec<XY>> {
        if a.bulge == 0. && c.bulge != 0. {
            std::mem::swap(&mut a, &mut c);
            std::mem::swap(&mut end, &mut d);
        }
        let endpoints = [xy(a), xy(end), xy(c), xy(d)];
        if xy(a) == xy(end)
            || xy(c) == xy(d)
            || !(a.bulge.abs() <= 1. && c.bulge.abs() <= 1.)
            || !endpoints.iter().flatten().all(|x| x.abs() <= 4e9)
        {
            return None;
        }
        let [base, j, k, t] = endpoints.map(|p| p.map(b));
        let u = sub(j, base);
        let v = sub(t, k);
        let start = sub(k, base);
        let mut out = Vec::new();
        let mut emit = |p: P| -> Option<()> {
            let [x, y] = add(base, p);
            let r = [x.rounded()?, y.rounded()?];
            if endpoints.contains(&r) || out.contains(&r) {
                return None;
            }
            out.push(r);
            Some(())
        };
        if a.bulge == 0. {
            let den = cross(u, v);
            let s = den.positive()?;
            let f = cross(start, v);
            let g = cross(start, u);
            if f.positive()? == s
                && (den - f).positive()? == s
                && g.positive()? == s
                && (den - g).positive()? == s
            {
                emit(mul(u, f * den.reciprocal()?))?;
            }
        } else {
            let (w, l) = support(u, u, a.bulge);
            let (h, m) = if c.bulge == 0. {
                (perp(v), cross(start, v))
            } else {
                let (w2, l2) = support(add(start, sub(t, base)), v, c.bulge);
                (
                    sub(mul(l2, w), mul(l, w2)),
                    w * (b(0.) - (w2 * dot(start, start) + dot(l2, start))),
                )
            };
            let n = dot(h, h);
            let two = b(2.) * w;
            let z = dot(h, l) - two * m;
            let discr = dot(l, l) * n - z * z;
            if discr.positive()? {
                let numer = sub(mul(h, z), mul(l, n));
                let normal = mul(perp(h), discr.sqrt()?);
                let inv = (two * n).reciprocal()?;
                for p in [add(numer, normal), sub(numer, normal)] {
                    let p = mul(p, inv);
                    if interior(p, u, a.bulge)? && interior(sub(p, start), v, c.bulge)? {
                        emit(p)?;
                    }
                }
            }
        }
        out.sort_by(|p, q| p[0].total_cmp(&q[0]).then_with(|| p[1].total_cmp(&q[1])));
        Some(out)
    }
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
    fn exact_subarc_rounding_is_independent_of_the_angular_parameter() {
        for scale in [1. / 1024., 1., 1024.] {
            for o in [0., 99_000_000.] {
                for sign in [-1., 1.] {
                    let a = v(o + 5. * scale, o, sign);
                    let b = line(o - 5. * scale, o);
                    let y = o + sign * 3. * scale;
                    let p = [o + 4. * scale, y];
                    let q = [o - 4. * scale, y];
                    let mut level = 2;
                    assert_eq!(
                        subarc_bulge(a, b, p, q, &mut level).unwrap(),
                        Some(sign * 0.5)
                    );
                    assert_eq!(level, 4);
                    let off = [p[0], y.next_up()];
                    assert_eq!(subarc_bulge(a, b, off, q, &mut level).unwrap(), None);
                    assert!(subarc_bulge(a, b, q, p, &mut level).is_err());
                    // sqrt(2) - 1 rounded once to nearest, ties to even.
                    let mid = [o, o + sign * 5. * scale];
                    assert_eq!(
                        subarc_bulge(a, b, xy(a), mid, &mut level).unwrap(),
                        Some(sign * 0.41421356237309503)
                    );
                }
            }
        }
    }

    #[test]
    fn level_records_the_highest_used_predicate_or_construction() {
        let mut level = 1;
        let (a, b) = (line(0., 0.), line(2., 0.));
        events_with_level(a, b, line(3., -1.), line(3., 1.), &mut level).unwrap();
        assert_eq!(level, 2);
        events_with_level(a, b, line(2., 0.), line(3., 0.), &mut level).unwrap();
        assert_eq!(level, 3);
        events_with_level(a, b, line(1., -1.), line(1., 1.), &mut level).unwrap();
        assert_eq!(level, 4);
        events_with_level(a, b, line(2., 0.), line(3., 0.), &mut level).unwrap();
        assert_eq!(level, 4);
    }

    #[test]
    fn filter_certifies_ordinary_roots_and_strict_misses() {
        let arc = v(-1., 0., -1.);
        let end = line(1., 0.);
        for y in [-0.5, 0.5, 1_f64.next_up()] {
            let a = line(-2., y);
            let b = line(2., y);
            let got = filter::run(arc, end, a, b).expect("expected fast certificate");
            assert_eq!(got, exact_events(arc, end, a, b).unwrap());
        }
        let p = line(0., 0.);
        let q = line(1., 1.);
        assert_eq!(
            filter::run(p, q, line(0., 1.), line(1., 0.)).unwrap(),
            [[0.5, 0.5]]
        );
    }

    #[test]
    fn exact_path_handles_contacts_and_midpoint_ties() {
        let arc = v(-1., 0., -1.);
        let end = line(1., 0.);
        assert!(filter::run(arc, end, line(-2., 1.), line(2., 1.)).is_none());
        assert!(filter::run(arc, end, arc, end).is_none());
        let p = line(1., -1.);
        let q = line(1_f64.next_up(), 1.);
        let a = line(0., 0.);
        let b = line(2., 0.);
        assert!(filter::run(p, q, a, b).is_none());
        assert_eq!(events(p, q, a, b).unwrap(), [[1., 0.]]);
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

#[cfg(test)]
mod stress {
    use super::{events, exact_events, filter, PlineVertex};
    fn v(x: f64, y: f64, k: f64) -> PlineVertex {
        PlineVertex::new(x, y, k)
    }
    fn bump(x: f64, n: i64) -> f64 {
        if n < 0 {
            (n..0).fold(x, |z, _| z.next_down())
        } else {
            (0..n).fold(x, |z, _| z.next_up())
        }
    }
    // Per family: certified 0/1/2 roots and exact fallback. Some large
    // translations deliberately collapse source edges before the call.
    // Count those separately. They must be rejected on both paths.
    pub(super) fn differential() -> ([[usize; 4]; 7], usize) {
        let mut collapsed = 0;
        let mut counts = [[0; 4]; 7];
        let mut state = 917234879_u64;
        let mut rnd = || {
            state = state
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            ((state >> 11) as f64) * 2_f64.powi(-52) - 1.
        };
        let mut verify = |i: usize, a, b, c, d| {
            let expected = exact_events(a, b, c, d);
            let candidate = events(a, b, c, d);
            assert_eq!(expected, candidate, "{a:?} {b:?} {c:?} {d:?}");
            let n = match filter::run(a, b, c, d) {
                Some(v) => v.len(),
                None => 3,
            };
            if (a.x == b.x && a.y == b.y) || (c.x == d.x && c.y == d.y) {
                assert!(expected.is_err() && n == 3);
                collapsed += 1;
            }
            counts[i][n] += 1;
        };
        for j in 0..12_000 {
            let radius = 2_f64.powi(j % 54 - 30);
            let x = [0., 1., 99_000_000., -37.][(j as usize) % 4];
            let off = j as i64 % 13 - 6;
            // Line / arc and arc / arc tangency, then near coincidence.
            let (a, b) = (v(x - radius, 0., -1.), v(x + radius, 0., 0.));
            let y = bump(radius, off);
            verify(
                0,
                a,
                b,
                v(x - 2. * radius, y, 0.),
                v(x + 2. * radius, y, 0.),
            );
            let k = bump(2. * radius, off);
            verify(1, a, b, v(x - radius, k, 1.), v(x + radius, k, 0.));
            verify(
                2,
                a,
                b,
                v(x - radius, 0., bump(-1., off.abs())),
                v(x + radius, 0., 0.),
            );
            // Near-parallel lines, shared vertices and mixed random pairs.
            let u = 2_f64.powi(-(j % 201));
            verify(
                3,
                v(x, 0., 0.),
                v(x + radius, radius, 0.),
                v(x, u, 0.),
                v(x + radius, bump(radius, off), 0.),
            );
            let slope = match j % 6 {
                0 => 0.,
                1 => 1e-8,
                2 => 1.,
                3 => -1.,
                _ => rnd(),
            };
            let tilt = if j % 2 == 0 { 0. } else { rnd() };
            let (x1, x2, y1, y2) = (
                x + radius * rnd(),
                x + radius * rnd(),
                radius * rnd(),
                radius * rnd(),
            );
            let c = v(x1, y1, slope);
            let d = v(x2, y2, 0.);
            verify(
                4,
                c,
                d,
                v(bump(x2, off), y2, tilt),
                v(x + radius * rnd(), radius * rnd(), 0.),
            );
            let c2 = v(x1, y1, tilt);
            verify(
                5,
                c2,
                d,
                v(x + radius * rnd(), radius * rnd(), slope),
                v(x + radius * rnd(), radius * rnd(), 0.),
            );
            // Products far below the normal binary64 range.
            let small = 2_f64.powi(-10 - (j % 1000));
            verify(
                6,
                v(-2. * small, 0., -1.),
                v(2. * small, 0., 0.),
                v(-3. * small, small, tilt),
                v(3. * small, small, 0.),
            );
        }
        assert!(counts.iter().all(|row| row.iter().sum::<usize>() == 12_000));
        assert!(counts.iter().any(|row| row[0] > 0));
        assert!(counts.iter().any(|row| row[1] > 0));
        assert!(counts.iter().any(|row| row[2] > 0));
        assert!(counts.iter().any(|row| row[3] > 0));
        (counts, collapsed)
    }
    #[test]
    fn filter_matches_exact_84000() {
        let (counts, collapsed) = differential();
        eprintln!("filter [none, one, two, fallback], 84000 comparisons, {collapsed} collapsed inputs: {counts:?}");
    }
}
