//! Finite binary64 inputs are dyadic. Predicates need only addition,
//! subtraction, multiplication and comparison. Division and square roots
//! stay symbolic until each output component is rounded independently.
use std::cmp::Ordering;

// sign * sum(words[i] * 2^(32*(i+offset))). Trim whole zero words at
// both ends so a large common exponent never costs storage or precision.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub(super) struct D {
    sign: i8,
    offset: i32,
    words: Vec<u32>,
}

impl D {
    pub fn of(x: f64) -> Self {
        debug_assert!(x.is_finite());
        if x == 0.0 {
            return Self::default();
        }
        let bits = x.to_bits();
        let exp = ((bits >> 52) & 2047) as i32;
        let m = (bits & ((1 << 52) - 1)) | if exp == 0 { 0 } else { 1 << 52 };
        let e = exp.max(1) - 1075;
        let value = (m as u128) << e.rem_euclid(32);
        Self::new(
            if x < 0.0 { -1 } else { 1 },
            e.div_euclid(32),
            vec![value as u32, (value >> 32) as u32, (value >> 64) as u32],
        )
    }

    fn new(sign: i8, offset: i32, mut words: Vec<u32>) -> Self {
        while words.last() == Some(&0) {
            words.pop();
        }
        if words.is_empty() {
            return Self::default();
        }
        let skip = words.iter().take_while(|w| **w == 0).count();
        words.drain(..skip);
        Self {
            sign,
            offset: offset + skip as i32,
            words,
        }
    }

    pub fn sign(&self) -> i8 {
        self.sign
    }
    pub fn neg(&self) -> Self {
        let mut out = self.clone();
        out.sign = -out.sign;
        out
    }
    pub fn abs(&self) -> Self {
        if self.sign < 0 {
            self.neg()
        } else {
            self.clone()
        }
    }

    fn end(&self) -> i32 {
        self.offset + self.words.len() as i32
    }
    fn word(&self, idx: i32) -> u32 {
        self.words
            .get((idx - self.offset) as usize)
            .copied()
            .unwrap_or(0)
    }

    fn cmp_abs(&self, other: &Self) -> Ordering {
        self.words
            .is_empty()
            .cmp(&other.words.is_empty())
            .reverse()
            .then_with(|| self.end().cmp(&other.end()))
            .then_with(|| self.words.iter().rev().cmp(other.words.iter().rev()))
    }

    pub fn add(&self, other: &Self) -> Self {
        self.combine(other, other.sign)
    }
    pub fn sub(&self, other: &Self) -> Self {
        self.combine(other, -other.sign)
    }

    fn combine(&self, other: &Self, sign: i8) -> Self {
        if sign == 0 {
            return self.clone();
        }
        let (a, b, result_sign) = if self.cmp_abs(other).is_lt() {
            (other, self, sign)
        } else {
            (self, other, self.sign)
        };
        if b.sign == 0 {
            let mut out = a.clone();
            out.sign = result_sign;
            return out;
        }
        let offset = a.offset.min(b.offset);
        let mut words = Vec::with_capacity((a.end() - offset + 1) as usize);
        let mut carry = 0i64;
        let factor = if self.sign == sign { 1i64 } else { -1 };
        for i in offset..a.end() {
            carry += i64::from(a.word(i)) + factor * i64::from(b.word(i));
            words.push(carry as u32);
            carry >>= 32;
        }
        if carry != 0 {
            debug_assert_eq!(carry, 1);
            words.push(1);
        }
        Self::new(result_sign, offset, words)
    }

    pub fn mul(&self, other: &Self) -> Self {
        if self.sign == 0 || other.sign == 0 {
            return Self::default();
        }
        // For a long operand, skip empty rows and compress runs of ones
        // caused by a borrow across widely separated binary64 exponents.
        if self.words.len().max(other.words.len()) >= 16 {
            return self.wide_product(other);
        }
        self.school_product(other)
    }

    #[inline]
    fn add_row(words: &mut [u32], x: u32, b: &[u32]) {
        let mut carry = 0u64;
        for (w, &y) in words.iter_mut().zip(b) {
            let t = u64::from(x) * u64::from(y) + u64::from(*w) + carry;
            *w = t as u32;
            carry = t >> 32;
        }
        words[b.len()] = carry as u32;
    }

    fn school_product(&self, other: &Self) -> Self {
        let mut words = vec![0u32; self.words.len() + other.words.len()];
        for (i, &x) in self.words.iter().enumerate() {
            if x != 0 {
                Self::add_row(&mut words[i..], x, &other.words);
            }
        }
        Self::new(self.sign * other.sign, self.offset + other.offset, words)
    }

    fn wide_product(&self, other: &Self) -> Self {
        let (a, b) = if self.words.len() >= other.words.len() {
            (&self.words, &other.words)
        } else {
            (&other.words, &self.words)
        };
        let mut words = vec![0u32; a.len() + b.len()];
        let mut i = 0;
        while i < a.len() {
            let x = a[i];
            if x == 0 {
                i += 1;
                continue;
            }
            if x == u32::MAX && a.get(i + 1) == Some(&u32::MAX) {
                let mut end = i + 2;
                while end < a.len() && a[end] == u32::MAX {
                    end += 1;
                }
                // With radix R=2^32 these rows contribute (R^end - R^i)*b.
                // Accumulate both shifts together. The unsigned partial
                // product is strictly below R^(end+b.len()), so the final
                // signed carry must vanish, even across an empty middle.
                let mut carry = 0i64;
                for (k, w) in words[i..end + b.len()].iter_mut().enumerate() {
                    let high = b.get(k.wrapping_sub(end - i)).copied().unwrap_or(0);
                    let low = b.get(k).copied().unwrap_or(0);
                    carry += i64::from(*w) + i64::from(high) - i64::from(low);
                    *w = carry as u32;
                    carry >>= 32;
                }
                debug_assert_eq!(carry, 0);
                i = end;
                continue;
            }
            Self::add_row(&mut words[i..], x, b);
            i += 1;
        }
        Self::new(self.sign * other.sign, self.offset + other.offset, words)
    }
    pub fn sq(&self) -> Self {
        self.mul(self)
    }

    // Most comparisons against a candidate float or rounding midpoint
    // separate in the leading words. Use strict dyadic bounds, never a
    // rounded estimate for the sign. The discarded tail is nonzero because
    // new() always removes low zero words.
    fn cmp_square(&self, target: &Self) -> Ordering {
        if self.words.len() > 16 {
            let offset = self.end() - 4;
            let top = Self::new(1, offset, self.words[self.words.len() - 4..].to_vec());
            if top.sq() >= *target {
                return Ordering::Greater;
            }
            if top.add(&Self::new(1, offset, vec![1])).sq() <= *target {
                return Ordering::Less;
            }
        }
        self.sq().cmp(target)
    }

    // Return a lower square-root bound and its nonnegative width.
    // The top 128 aligned bits determine the first 64 root bits:
    // floor(sqrt(floor(x))) == floor(sqrt(x)). An exact lower
    // endpoint has zero width, including an exact binary64 midpoint.
    pub(super) fn length_root(&self, extra: i32) -> (Self, Self) {
        debug_assert!(self.sign > 0);
        let offset = (self.end() + 1).div_euclid(2) - 2;
        let first = 2 * offset;
        let mut head = 0u128;
        for i in (first..first + 4).rev() {
            head = (head << 32) | u128::from(self.word(i));
        }
        // Align by an even shift and restore its half on the root.
        let shift = head.leading_zeros() & !1;
        let tail = (u128::from(self.word(first - 1)) << 32) | u128::from(self.word(first - 2));
        head = (head << shift) | (tail >> (64 - shift));
        let mut bit = 32 * offset - (shift / 2) as i32;
        let raw = head.isqrt() << bit.rem_euclid(32);
        let mut lower = Self::new(
            1,
            bit.div_euclid(32),
            vec![raw as u32, (raw >> 32) as u32, (raw >> 64) as u32],
        );
        let unit = |k: i32| Self::new(1, k.div_euclid(32), vec![1u32 << k.rem_euclid(32)]);
        if lower.sq() == *self {
            return (lower, Self::default());
        }
        for _ in 0..extra {
            bit -= 1;
            let candidate = lower.add(&unit(bit));
            match candidate.cmp_square(self) {
                Ordering::Less => lower = candidate,
                Ordering::Equal => return (candidate, Self::default()),
                Ordering::Greater => {}
            }
        }
        (lower, unit(bit))
    }

    // Approximate |self| as mantissa * 2^e with e a multiple of 32. Three
    // words supply at least 65 significant bits even for a one-bit top word.
    // Keep e separate so a large square does not overflow before sqrt.
    fn estimate(&self) -> (f64, i32) {
        if self.sign == 0 {
            return (0.0, 0);
        }
        let i = self.end() - 1;
        let tail = (u64::from(self.word(i - 1)) << 32) | u64::from(self.word(i - 2));
        let m = f64::from(self.word(i)) + tail as f64 / ((1u128 << 64) as f64);
        (m, 32 * i)
    }
}

impl Ord for D {
    fn cmp(&self, other: &Self) -> Ordering {
        self.sign.cmp(&other.sign).then_with(|| {
            if self.sign < 0 {
                self.cmp_abs(other).reverse()
            } else {
                self.cmp_abs(other)
            }
        })
    }
}
impl PartialOrd for D {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

// Sign of a + sign * sqrt(square), without ever approximating the root.
fn radical_sign(a: &D, sign: i8, square: &D) -> i8 {
    if sign == 0 || square.sign == 0 {
        return a.sign;
    }
    if a.sign == 0 || a.sign == sign {
        return sign;
    }
    match a.cmp_square(square) {
        Ordering::Equal => 0,
        Ordering::Greater => a.sign,
        Ordering::Less => sign,
    }
}

pub(super) fn sign_of(a: &D, b: &D, disc: &D) -> i8 {
    radical_sign(a, b.sign, &b.sq().mul(disc))
}

pub(super) fn ratio(n: &D, d: &D) -> f64 {
    round(n, &D::default(), &D::default(), d)
}

// Approximate the magnitude only. When the terms have opposite signs,
// use |a² - square| / (|a| + sqrt(square)) to avoid cancellation.
// Neither this estimate nor the speed of convergence determines rounding.
fn root_hint(a: &D, square: &D, d: &D, gap: Option<&D>) -> f64 {
    let (x, xe) = a.estimate();
    let (s, se) = square.estimate();
    let (y, ye) = d.estimate();
    let (sum, e) = if x == 0.0 {
        (s.sqrt(), se / 2)
    } else if s == 0.0 {
        (x, xe)
    } else {
        let e = xe.max(se / 2);
        (x * 2f64.powi(xe - e) + s.sqrt() * 2f64.powi(se / 2 - e), e)
    };
    let (m, scale) = if let Some(gap) = gap {
        let (g, ge) = gap.estimate();
        (g / (sum * y), ge - e - ye)
    } else {
        (sum / y, e - ye)
    };
    // Split the exponent so even a subnormal result can be estimated.
    m * 2f64.powi(scale / 2) * 2f64.powi(scale - scale / 2)
}

// Round (a + b sqrt(disc))/d to nearest, ties to even. The positive
// binary64 bit patterns are monotone. Try the estimated bracket first,
// then bisect on bits (at most 63 steps even after extreme cancellation).
pub(super) fn round(a: &D, b: &D, disc: &D, d: &D) -> f64 {
    debug_assert!(d.sign > 0 && disc.sign >= 0);
    let square = b.sq().mul(disc);
    let gap = (a.sign * b.sign < 0 && square.sign != 0).then(|| a.sq().sub(&square));
    let sign = match &gap {
        Some(delta) => a.sign * delta.sign,
        None => radical_sign(a, b.sign, &square),
    };
    if sign == 0 {
        return 0.0;
    }
    let n = if sign < 0 { a.neg() } else { a.clone() };
    let root_sign = sign * b.sign;
    let compare = |x: &D| radical_sign(&n.sub(&x.mul(d)), root_sign, &square);
    let hint = root_hint(a, &square, d, gap.as_ref());
    let mut lo = 0u64;
    let mut hi = f64::INFINITY.to_bits();
    let mut mid = hint.max(f64::from_bits(1)).min(f64::MAX).to_bits();
    let mut step = 1;
    while hi - lo > 1 {
        let cmp = compare(&D::of(f64::from_bits(mid)));
        if cmp == 0 {
            return sign as f64 * f64::from_bits(mid);
        }
        if cmp > 0 {
            lo = mid;
        } else {
            hi = mid;
        }
        mid = if step <= 4 && hi - lo > step {
            let next = if cmp > 0 { lo + step } else { hi - step };
            step *= 2;
            next
        } else {
            lo + (hi - lo) / 2
        };
    }
    let upper = if hi == f64::INFINITY.to_bits() {
        D::new(1, 32, vec![1]) // hypothetical 2^1024 for overflow rounding
    } else {
        D::of(f64::from_bits(hi))
    };
    let midpoint = D::of(f64::from_bits(lo)).add(&upper).mul(&D::of(0.5));
    let cmp = compare(&midpoint);
    let up = cmp > 0 || (cmp == 0 && lo & 1 != 0);
    sign as f64 * f64::from_bits(if up { hi } else { lo })
}

#[cfg(test)]
mod tests {
    use super::*;

    // Known answers use radix R = 2^32 and bypass production normalization.
    const M: u32 = u32::MAX;

    fn raw(sign: i8, offset: i32, words: Vec<u32>) -> D {
        D {
            sign,
            offset,
            words,
        }
    }

    #[test]
    fn wide_products_normalize_a_zero_low_word_and_propagate_long_borrows() {
        // (R^16 - R/2) * 2 = R * (2R^15 - 1).
        let mut a = vec![M; 16];
        a[0] = 1 << 31;
        let mut product = vec![M; 16];
        product[15] = 1;
        let zero_low = (raw(-1, -34, a), raw(1, 31, vec![2]), raw(-1, -2, product));

        // (R^1024 - 1) * (R^2 - R + 1) reaches -R at word 1.
        let mut product = vec![M; 1026];
        product[1] = 0;
        product[1024] = 0;
        let long_borrow = (
            raw(-1, -34, vec![M; 1024]),
            raw(-1, 31, vec![1, M]),
            raw(1, -3, product),
        );
        for (a, b, expected) in [zero_low, long_borrow] {
            assert_eq!(a.mul(&b), expected);
            assert_eq!(b.mul(&a), expected);
        }
    }

    #[test]
    fn square_filter_handles_top_word_overflow_and_one_bit_differences() {
        // |x| = 1 - R^-17. The four-word bounds are 1 - R^-4 and 1.
        let lower_squared = raw(1, -8, vec![1, 0, 0, 0, M - 1, M, M, M]);
        let upper_squared = raw(1, 0, vec![1]);
        // x^2 = 1 - 2R^-17 + R^-34. All three nearby targets require fallback.
        let mut words = vec![0; 34];
        words[0] = 1;
        words[17] = M - 1;
        words[18..].fill(M);
        let below = raw(1, -17, words[17..].to_vec());
        let exact = raw(1, -34, words.clone());
        words[0] = 2;
        let above = raw(1, -34, words);
        for sign in [-1, 1] {
            let x = raw(sign, -17, vec![M; 17]);
            assert_eq!(x.cmp_square(&lower_squared), Ordering::Greater);
            assert_eq!(x.cmp_square(&upper_squared), Ordering::Less);
            assert_eq!(x.cmp_square(&below), Ordering::Greater);
            assert_eq!(x.cmp_square(&exact), Ordering::Equal);
            assert_eq!(x.cmp_square(&above), Ordering::Less);
        }
    }

    #[test]
    fn compressed_products_match_every_word_of_school_multiplication() {
        let mut seed = 0x6548_ab72u32;
        let mut operand = |len: usize| {
            let mut words = Vec::new();
            while words.len() < len {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                let word = match seed >> 30 {
                    0 => 0,
                    1 | 2 => u32::MAX,
                    _ => seed,
                };
                let count = ((seed >> 15) % 24) as usize + 1;
                words.resize((words.len() + count).min(len), word);
            }
            words[0] |= 1;
            words[len - 1] |= 1;
            D::new(
                if seed & 1 == 0 { 1 } else { -1 },
                (seed % 64) as i32 - 32,
                words,
            )
        };
        for n in [16, 17, 32, 66, 132, 264] {
            for m in [1, 2, 3, n - 1, n, n + 1] {
                for _ in 0..8 {
                    let (a, b) = (operand(n), operand(m));
                    let expected = a.school_product(&b);
                    assert_eq!(a.mul(&b), expected);
                    assert_eq!(b.mul(&a), expected);
                }
            }
        }
    }

    #[test]
    fn square_filter_is_strict_at_both_bounds_and_falls_back_at_equality() {
        let unit = D::of(1.0);
        let base = D::of(2f64.powi(900));
        let top_step = D::new(1, base.end() - 4, vec![1]);
        let value = base.add(&unit);
        let exact = value.sq();
        for x in [value.clone(), value.neg()] {
            assert_eq!(x.cmp_square(&base.sq()), Ordering::Greater);
            assert_eq!(x.cmp_square(&base.add(&top_step).sq()), Ordering::Less);
            assert_eq!(x.cmp_square(&exact), Ordering::Equal);
            assert_eq!(x.cmp_square(&exact.add(&unit)), Ordering::Less);
            assert_eq!(x.cmp_square(&exact.sub(&unit)), Ordering::Greater);
        }
    }

    #[test]
    fn cancellation_across_the_entire_binary64_range() {
        let small = D::of(f64::from_bits(1));
        let large = D::of(f64::MAX);
        let wide = large.add(&small);
        assert!(wide > large);
        assert_eq!(wide.sub(&large), small);
        assert_eq!(large.sub(&wide), small.neg());
        assert_eq!(
            large.add(&small).mul(&large.sub(&small)),
            large.sq().sub(&small.sq())
        );
        assert_eq!(large.sq().sub(&wide.sq()).add(&wide.sq()), large.sq());
    }

    #[test]
    fn ties_choose_the_even_neighbor_including_zero_and_overflow() {
        let one = D::of(1.0);
        let two = D::of(2.0);
        for bits in [0, 1, (1 << 52) - 1, 1.0f64.to_bits(), 1.0f64.to_bits() + 1] {
            let pair = D::of(f64::from_bits(bits)).add(&D::of(f64::from_bits(bits + 1)));
            let even = bits + (bits & 1);
            assert_eq!(ratio(&pair, &two).to_bits(), even);
            assert_eq!(ratio(&pair.neg(), &two).to_bits(), even | (1 << 63));
        }
        let boundary = D::of(f64::MAX).add(&D::of(2.0f64.powi(970)));
        assert_eq!(ratio(&boundary, &one), f64::INFINITY);
        assert_eq!(ratio(&boundary.sub(&one), &one), f64::MAX);
    }

    #[test]
    fn rational_rounding_agrees_with_binary64_division() {
        // Deliberately exercise both the fast estimate and fallback bisection.
        let mut state = 0xa71e_85c3_d2f4_0101u64;
        let mut sample = || {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            f64::from_bits(state)
        };
        for _ in 0..1024 {
            let x = sample();
            let y = sample().abs();
            if x.is_finite() && y.is_finite() && x != 0.0 && y != 0.0 {
                assert_eq!(
                    ratio(&D::of(x), &D::of(y)).to_bits(),
                    (x / y).to_bits(),
                    "{x}/{y}"
                );
            }
        }
    }
}
