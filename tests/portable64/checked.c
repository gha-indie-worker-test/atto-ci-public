// Freestanding reference lowering. Input and output words are low-first.
// For modes 0-3, mode bit 0 selects subtraction, bit 1 selects signed arithmetic.
typedef __UINT32_TYPE__ word;
_Static_assert(sizeof(void *) * __CHAR_BIT__ == ADDRESS_BITS, "ABI mismatch");

typedef struct { word lo, hi; } pair;

static pair negate(pair x) {
    return (pair){0u - x.lo, ~x.hi + (x.lo == 0)};
}

static pair shift(pair x) {
    return (pair){x.lo << 1, (x.hi << 1) | (x.lo >> 31)};
}

// Modes 4/5 multiply, 6/7 divide, 8/9 remainder. Odd modes are signed.
// Status 1 means overflow, 2 means divisor zero. Failure preserves both words.
static word extended(word *p, word mode) {
    pair x = {p[0], p[1]}, y = {p[2], p[3]}, result = {0, 0};
    word sx = (mode & 1) & (x.hi >> 31), sy = (mode & 1) & (y.hi >> 31);
    if (sx) x = negate(x);
    if (sy) y = negate(y);
    if (mode < 6) {
        while (y.lo || y.hi) {
            if (y.lo & 1) {
                word low = result.lo + x.lo, high = result.hi + x.hi;
                if (high < result.hi || (low < result.lo && high == ~(word)0)) return 1;
                result.hi = high + (low < result.lo);
                result.lo = low;
            }
            y.lo = (y.lo >> 1) | (y.hi << 31);
            y.hi >>= 1;
            if ((x.hi >> 31) && (y.lo || y.hi)) return 1;
            x = shift(x);
        }
    } else {
        if (!(y.lo || y.hi)) return 2;
        pair rem = {0, 0};
        for (unsigned i = 0; i < 64; ++i) {
            rem = shift(rem);
            rem.lo |= x.hi >> 31;
            x = shift(x);
            result = shift(result);
            if (rem.hi > y.hi || (rem.hi == y.hi && rem.lo >= y.lo)) {
                rem.hi -= y.hi + (rem.lo < y.lo);
                rem.lo -= y.lo;
                result.lo |= 1;
            }
        }
        if (mode >= 8) {
            result = rem;
            sy = 0;
        }
    }
    if ((mode & 1) && (result.hi >> 31) &&
        (sx == sy || result.hi != ((word)1 << 31) || result.lo)) return 1;
    if (sx != sy) result = negate(result);
    p[4] = result.lo;
    p[5] = result.hi;
    return 0;
}

word checked(word *p, word mode) {
    if (mode >= 4) return extended(p, mode);
    word a = p[0], b = p[1], c = p[2], d = p[3];
    word sub = mode & 1;
    word lo = sub ? a - c : a + c;
    word carry = sub ? a < c : lo < a;
    word mid = sub ? b - d : b + d;
    word hi = sub ? mid - carry : mid + carry;
    word overflow;
    if (mode & 2) {
        word signs = sub ? b ^ d : ~(b ^ d);
        overflow = (signs & (hi ^ b)) >> 31;
    } else {
        overflow = sub ? (b < d || mid < carry) : (mid < b || hi < mid);
    }
    if (overflow) return 1;
    p[4] = lo;
    p[5] = hi;
    return 0;
}

// Signed int bit patterns. Counts are full-width, never implicitly masked.
// Modes are <<<, >>> and ashr. Unsigned intermediates avoid signed C shifts.
static word checked_shift(pair x, pair count, word op, pair *out) {
    if (count.hi || count.lo >= 64 || op > 2) return 1;
    word k = count.lo;
    word fill = op == 2 ? 0u - (x.hi >> 31) : 0;
    if (k >= 32) {
        x = op == 0 ? (pair){0, x.lo} : (pair){x.hi, fill};
        k -= 32;
    }
    // k == 0 also covers an exact word shift. Never shift a C word by 32.
    if (k) {
        if (op == 0) {
            x.hi = (x.hi << k) | (x.lo >> (32 - k));
            x.lo <<= k;
        } else {
            x.lo = (x.lo >> k) | (x.hi << (32 - k));
            x.hi = (x.hi >> k) | (fill << (32 - k));
        }
    }
    *out = x;
    return 0;
}

#ifndef SHARED
#include "vectors.h"
// Unsigned ABI byte counts. Compute offset only after proving the full
// product and span fit. The destination remains unchanged on rejection.
typedef __UINT64_TYPE__ wide;
static wide decode(const word *p) {
    return ((wide)p[1] << 32) | p[0];
}

static word element_span(const word *v, __UINTPTR_TYPE__ *out) {
    wide index = decode(v), stride = decode(v + 2);
    wide width = decode(v + 4), capacity = decode(v + 6);
    if (!stride || capacity > __UINTPTR_MAX__) return 0;
    word p[] = {v[0], v[1], v[2], v[3], 0, 0};
    if (checked(p, 4)) return 0;
    wide offset = decode(p + 4);
    if (offset > capacity || width > capacity - offset) return 0;
    *out = (__UINTPTR_TYPE__)offset;
    return 1;
}

unsigned run(void) {
    for (unsigned i = 0; i < sizeof shifts / sizeof *shifts; ++i) {
        const word *v = shifts[i];
        pair out = {123, 456};
        word status = checked_shift((pair){v[0],v[1]}, (pair){v[2],v[3]}, v[4], &out);
        if (status != v[5] || out.lo != v[6] || out.hi != v[7])
            return 2000000u + i;
    }
    for (unsigned i = 0; i < sizeof spans / sizeof *spans; ++i) {
        const word *v = spans[i];
        __UINTPTR_TYPE__ out = 123;
        word ok = element_span(v, &out);
        const word *expected = v + (ADDRESS_BITS == 32 ? 8 : 11);
        if (ok != expected[0] || out != decode(expected + 1))
            return 1000000u + i;
    }
    for (unsigned i = 0; i < sizeof cases / sizeof *cases; ++i) {
        const word *v = cases[i];
        word p[] = {v[0], v[1], v[2], v[3], 123, 456};
        if (checked(p, v[4]) != v[5] || p[4] != v[6] || p[5] != v[7])
            return i + 1;
    }
    return 0;
}
#endif
