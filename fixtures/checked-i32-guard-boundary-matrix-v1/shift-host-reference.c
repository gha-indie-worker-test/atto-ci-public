/* Candidate checked shift host reference, not an Atto guest ABI. */
#include <stdint.h>
#ifndef ATTO_MUTATION
#define ATTO_MUTATION 0
#endif
uint64_t checked_shift_i32(int32_t x, int32_t n) {
    if (ATTO_MUTATION == 1) n = (int32_t)((uint32_t)n & 31u);
    if (n < 0 || n > 31) return 0;
    int64_t wide = (int64_t)x * (INT64_C(1) << n);
    if (ATTO_MUTATION != 2 && (wide < INT32_MIN || wide > INT32_MAX)) return 0;
    if (ATTO_MUTATION == 3 && wide == INT32_MIN) return 0;
    return (UINT64_C(1) << 32) | (uint32_t)wide;
}
#ifdef ATTO_NATIVE_DRIVER
#include <inttypes.h>
#include <stdio.h>
int main(void) {
    int32_t x, n;
    int rc;
    while ((rc = scanf("%" SCNd32 " %" SCNd32, &x, &n)) == 2) {
        if (printf("%" PRIu64 "\n", checked_shift_i32(x, n)) < 0) return 2;
    }
    return rc == EOF && !ferror(stdin) ? 0 : 1;
}
#endif
