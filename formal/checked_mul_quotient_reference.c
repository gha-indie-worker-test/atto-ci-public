/* Independent freestanding C reference, NOT Atto compiler output. */
#include <stdint.h>

static volatile int32_t failure;
int32_t read_failure(void) { return failure; }

static int64_t overflow(void) {
    failure = 1;
    __builtin_trap();
}

int64_t checked_mul(int64_t a, int64_t b) {
    failure = 0;
    if (a == 0) return 0;
    if (a == -1) {
        if (b == INT64_MIN) return overflow();
        return -b;
    }
    volatile uint64_t bits = (uint64_t)a * (uint64_t)b;
    int64_t r = bits <= INT64_MAX ? (int64_t)bits
        : -1 - (int64_t)(UINT64_MAX - bits);
    if (r / a != b) return overflow();
    return r;
}
