#include <stdint.h>
#include <limits.h>

static int64_t min_i64(int64_t a, int64_t b) { return a < b ? a : b; }
static int64_t max_i64(int64_t a, int64_t b) { return a > b ? a : b; }

/* Java's wrapping abs, without signed overflow in C. */
int64_t math_wrapping(int64_t a, int64_t b, int64_t c) {
    int64_t magnitude = a == INT64_MIN ? INT64_MIN : (a < 0 ? -a : a);
    return max_i64(min_i64(b, c), magnitude);
}

/* Portable checked profile: caller owns output; failure leaves it untouched. */
int math_checked(int64_t a, int64_t b, int64_t c, int64_t *out) {
    if (a == INT64_MIN) return 0;
    *out = max_i64(min_i64(b, c), a < 0 ? -a : a);
    return 1;
}

/* Fixed test cell for the standalone Wasm host harness. */
static int64_t cell;
int64_t *math_cell(void) { return &cell; }
