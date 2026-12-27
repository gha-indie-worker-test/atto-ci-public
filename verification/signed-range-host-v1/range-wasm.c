#include <stdint.h>
uint32_t range_flags(int64_t x, int64_t lo, int64_t hi) {
    uint64_t ux=(uint64_t)x, ul=(uint64_t)lo, uh=(uint64_t)hi;
    uint64_t d=ux-ul, s=uh-ul, sign=UINT64_C(0x8000000000000000);
    uint32_t a=lo<=hi && d<=s;
    uint32_t b=(ul^sign)<=(ux^sign) && (ux^sign)<=(uh^sign);
    uint32_t missing=d<=s, exclusive=lo<=hi && d<s, naive=ul<=ux && ux<=uh;
    return a | (b<<1) | (missing<<2) | (exclusive<<3) | (naive<<4);
}
