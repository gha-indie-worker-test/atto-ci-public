/* HOST_REFERENCE_ONLY: checked multiplication over signed i64 bit patterns. */
#include <stdint.h>
static uint64_t magnitude(uint64_t x) {
    return x >> 63 ? UINT64_C(0) - x : x;
}
uint32_t mul_admit(uint64_t a, uint64_t b) {
    uint64_t m = magnitude(a), n = magnitude(b);
    uint64_t limit = ((a ^ b) >> 63) ? UINT64_C(0x8000000000000000) : UINT64_C(0x7fffffffffffffff);
    return n == 0 || m <= limit / n;
}
uint64_t mul_bits(uint64_t a, uint64_t b) {
    if (!mul_admit(a, b)) return 0;
    uint64_t p = magnitude(a) * magnitude(b);
    return ((a ^ b) >> 63) ? UINT64_C(0) - p : p;
}
#ifdef HOST_MAIN
#include <inttypes.h>
#include <stdio.h>
#include <string.h>
int main(void) {
    uint64_t a, b;
    int rc;
    while ((rc = scanf("%" SCNu64 " %" SCNu64, &a, &b)) == 2) {
        int64_t x, y, z;
        memcpy(&x, &a, sizeof x);
        memcpy(&y, &b, sizeof y);
        uint32_t ok = !__builtin_mul_overflow(x, y, &z);
        printf("%" PRIu32 " %" PRIu64 " %" PRIu32 " %" PRIu64 "\n",
               mul_admit(a,b), mul_bits(a,b), ok, ok ? (uint64_t)z : 0);
    }
    return rc == EOF ? 0 : 1;
}
#endif
