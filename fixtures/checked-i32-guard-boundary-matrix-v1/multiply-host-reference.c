/* Host reference only. Not an Atto compiler or guest ABI. */
#include <stdint.h>
#ifndef ATTO_MUTATION
#define ATTO_MUTATION 0
#endif
uint64_t checked_mul_i32(int32_t x, int32_t y) {
    int64_t product = (int64_t)x * (int64_t)y;
    if ((ATTO_MUTATION != 1 && product > INT32_MAX) ||
        (ATTO_MUTATION != 2 && product < INT32_MIN) ||
        (ATTO_MUTATION == 3 && product == INT32_MIN)) {
        return 0;
    }
    return (UINT64_C(1) << 32) | (uint32_t)product;
}
#ifdef ATTO_NATIVE_DRIVER
#include <inttypes.h>
#include <stdio.h>
int main(void) {
    int32_t x, y;
    int n;
    while ((n = scanf("%" SCNd32 " %" SCNd32, &x, &y)) == 2) {
        if (printf("%" PRIu64 "\n", checked_mul_i32(x, y)) < 0) return 2;
    }
    return n == EOF && !ferror(stdin) ? 0 : 1;
}
#endif
