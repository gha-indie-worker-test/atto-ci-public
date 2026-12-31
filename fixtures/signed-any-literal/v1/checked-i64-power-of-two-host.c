/* Host reference only; not Atto compiler output. */
#include <stdint.h>

/* Use unsigned bit operations to avoid undefined signed left shifts. */
uint32_t candidate_admit(int64_t x, uint32_t k) {
    if (k > 62) return 0;
    uint64_t bits = (uint64_t)x << k;
    uint64_t reverse = bits >> k;
    if (k != 0 && (bits >> 63)) reverse |= UINT64_MAX << (64 - k);
    return reverse == (uint64_t)x;
}
uint64_t candidate_bits(int64_t x, uint32_t k) {
    return k <= 62 && candidate_admit(x, k) ? (uint64_t)x << k : 0;
}
uint32_t reference_admit(int64_t x, uint32_t k) {
    if (k > 62) return 0;
#ifdef __wasm__
    /* Freestanding Wasm has no compiler-rt __multi3 helper. Use independent
       signed quotient bounds instead of widening multiplication. */
    int64_t m = (int64_t)(UINT64_C(1) << k);
    return x >= INT64_MIN / m && x <= INT64_MAX / m;
#else
    int64_t out;
    return !__builtin_mul_overflow(x, (int64_t)(UINT64_C(1) << k), &out);
#endif
}
uint64_t reference_bits(int64_t x, uint32_t k) {
    if (k > 62) return 0;
#ifdef __wasm__
    return reference_admit(x,k) ? (uint64_t)x * (UINT64_C(1) << k) : 0;
#else
    int64_t out;
    return __builtin_mul_overflow(x, (int64_t)(UINT64_C(1) << k), &out) ? 0 : (uint64_t)out;
#endif
}
#ifdef HOST_MAIN
#include <inttypes.h>
#include <stdio.h>
int main(void) {
    int64_t x;
    uint32_t k;
    int r;
    while ((r = scanf("%" SCNd64 " %" SCNu32, &x, &k)) == 2)
        printf("%" PRIu32 " %" PRIu64 " %" PRIu32 " %" PRIu64 "\n",
               candidate_admit(x,k), candidate_bits(x,k), reference_admit(x,k), reference_bits(x,k));
    return r == EOF ? 0 : 1;
}
#endif
