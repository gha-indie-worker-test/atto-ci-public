/* HOST ONLY: executable C11 refinement of the two-word SMT model.
 * Not compiler-emitted Atto code or a proposed public ABI. */
#include <assert.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>

typedef struct { int64_t lo; uint64_t span, low, high; } Mask;
static int build(Mask *out, int64_t lo, int64_t hi, const int64_t *labels, unsigned n) {
    uint64_t span = (uint64_t)hi - (uint64_t)lo;
    if (hi < lo || span >= 128 || n > 128) return 0;
    Mask candidate = {lo, span, 0, 0};
    for (unsigned i = 0; i < n; ++i) {
        uint64_t d = (uint64_t)labels[i] - (uint64_t)lo;
        if (d > span) return 0;
        uint64_t bit = UINT64_C(1) << (d & 63);
        if (d < 64) candidate.low |= bit;
        else candidate.high |= bit;
    }
    *out = candidate;
    return 1;
}
static int contains(Mask m, int64_t x) {
    uint64_t d = (uint64_t)x - (uint64_t)m.lo;
    uint64_t word = d < 64 ? m.low : m.high;
    return d <= m.span && ((word >> (d & 63)) & 1) != 0;
}
static int reference(const int64_t *labels, unsigned n, int64_t x) {
    for (unsigned i = 0; i < n; ++i) if (labels[i] == x) return 1;
    return 0;
}
static uint64_t checks, no_range, wrong_word;
static void probe(Mask m, const int64_t *labels, unsigned n, int64_t x) {
    int expected = reference(labels, n, x);
    uint64_t d = (uint64_t)x - (uint64_t)m.lo;
    uint64_t word = d < 64 ? m.low : m.high;
    assert(contains(m, x) == expected);
    no_range += (((word >> (d & 63)) & 1) != 0) != expected;
    wrong_word += (d <= m.span && ((m.low >> (d & 63)) & 1) != 0) != expected;
    ++checks;
}
int main(void) {
    const int64_t starts[] = {INT64_MIN, INT64_MIN+1, -129, -64, -1, 0, 1, INT64_MAX-127, INT64_MAX};
    const unsigned strides[] = {0, 1, 2, 3, 7, 63, 64, 127};
    uint64_t groups = 0;
    for (unsigned a = 0; a < sizeof(starts)/sizeof(starts[0]); ++a) {
        int64_t lo = starts[a];
        for (unsigned width = 1; width <= 128; ++width) {
            if (lo > INT64_MAX - (int64_t)(width-1)) continue;
            int64_t hi = lo + (int64_t)(width-1);
            for (unsigned s = 0; s < sizeof(strides)/sizeof(strides[0]); ++s) {
                int64_t labels[128]; unsigned n = 0;
                if (strides[s]) for (unsigned i = 0; i < width; i += strides[s]) labels[n++] = lo + (int64_t)i;
                Mask m;
                assert(build(&m, lo, hi, labels, n));
                for (unsigned i = 0; i < width; ++i) probe(m, labels, n, lo + (int64_t)i);
                probe(m, labels, n, INT64_MIN); probe(m, labels, n, INT64_MAX);
                if (lo > INT64_MIN) probe(m, labels, n, lo-1);
                if (hi < INT64_MAX) probe(m, labels, n, hi+1);
                if (lo >= INT64_MIN+128) probe(m, labels, n, lo-128);
                if (hi <= INT64_MAX-128) probe(m, labels, n, hi+128);
                ++groups;
            }
        }
    }
    Mask m = {17, 2, 5, 0};
    int64_t bad = 4;
    assert(!build(&m, 1, 0, &bad, 1));
    assert(!build(&m, INT64_MIN, INT64_MAX, &bad, 1));
    assert(!build(&m, 0, 128, &bad, 1));
    assert(!build(&m, 0, 3, &bad, 1));
    assert(!build(&m, 0, 3, &bad, 129));
    assert(m.lo == 17 && m.span == 2 && m.low == 5 && m.high == 0);
    int64_t repeated[] = {63, 64, 64, 127};
    assert(build(&m, 0, 127, repeated, 4));
    for (int64_t i = -1; i <= 128; ++i) probe(m, repeated, 4, i);
    assert(no_range && wrong_word);
    printf("NATIVE_MASK_REFINEMENT groups=%" PRIu64 " checks=%" PRIu64 " range_mutants=%" PRIu64 " word_mutants=%" PRIu64 " rejected=5\n", groups, checks, no_range, wrong_word);
    return 0;
}
