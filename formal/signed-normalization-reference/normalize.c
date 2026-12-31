#include <stdint.h>
/* Reference only: -1 denotes a zero divisor, not an Atto trap ABI. */
int64_t normalize(int64_t a, int64_t d) {
    if (d == 0) return -1;
    if (d == -1) return 0; /* Avoid C MIN / -1 undefined behavior. */
    int64_t r = a % d;
#ifdef OMIT_ADJUSTMENT
    return r;
#elif defined(WRONG_SIGN)
    return r < 0 ? r + d : r;
#else
    return r < 0 ? (d > 0 ? r + d : r - d) : r;
#endif
}
#ifndef __wasm__
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static uint64_t rng = UINT64_C(0x2abf31c9b0041a9d);
static int64_t next(void) {
    rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17;
    int64_t out; memcpy(&out, &rng, sizeof out); return out;
}
static void check(int64_t a, int64_t d) {
    __int128 m = d; if (m < 0) m = -m;
    int64_t expected = d == 0 ? -1 : (int64_t)((((__int128)a % m) + m) % m);
    if (normalize(a,d) != expected) { fputs("NORMALIZATION_MISMATCH\n",stderr); exit(1); }
}
int main(void) {
    const int64_t edge[] = {INT64_MIN,INT64_MIN+1,-(INT64_C(1)<<62),-3,-2,-1,0,1,2,3,INT64_C(1)<<62,INT64_MAX-1,INT64_MAX};
    for (unsigned i=0;i<13;i++) for(unsigned j=0;j<13;j++) check(edge[i],edge[j]);
    for (unsigned i=0;i<250000;i++) { int64_t a=next(),d=next(); check(a,d); }
    puts("NORMALIZATION_NATIVE_PASS cases=250169");
}
#endif
