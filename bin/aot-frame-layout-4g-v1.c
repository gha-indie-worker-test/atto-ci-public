/* Reference arithmetic: 32-bit byte addresses, 64-bit exclusive bounds. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <inttypes.h>
#define ARENA_MAX (UINT64_C(1) << 32)
typedef struct { uint64_t stride, end; } layout;
static int checked(uint64_t limit, uint32_t base, uint32_t header,
                   uint32_t payload, uint32_t align, uint32_t count, layout *out) {
    if (limit > ARENA_MAX || base > limit || !header || !count || !align ||
        (align & (align - 1u)) || (base & (align - 1u))) return 0;
    uint64_t available = limit - base;
    uint64_t raw = (uint64_t)header + payload;
    if (raw > available) return 0;
    uint64_t pad = (0u - raw) & ((uint64_t)align - 1u);
    if (pad > available - raw) return 0;
    uint64_t stride = raw + pad;
    if (count > available / stride) return 0;
    *out = (layout){stride, base + count * stride};
    return 1;
}
static int oracle(uint64_t limit, uint32_t base, uint32_t header,
                  uint32_t payload, uint32_t align, uint32_t count, layout *out) {
    if (limit > ARENA_MAX || base > limit || !header || !count || !align ||
        (align & (align - 1u)) || base % align) return 0;
    uint64_t raw = (uint64_t)header + payload;
    uint64_t stride = ((raw + align - 1u) / align) * align;
    /* Bound stride before multiplication, then product fits uint64_t. */
    if (stride > ARENA_MAX) return 0;
    uint64_t bytes = stride * count;
    if (bytes > limit - base) return 0;
    *out = (layout){stride, base + bytes};
    return 1;
}
static uint64_t cases, accepted, full_end;
static void test(uint64_t l, uint32_t b, uint32_t h, uint32_t p, uint32_t a, uint32_t c) {
    layout x = {123,456}, y = {123,456};
    int ok = checked(l,b,h,p,a,c,&x), expected = oracle(l,b,h,p,a,c,&y);
    ++cases;
    if (ok != expected || x.stride != y.stride || x.end != y.end ||
        (!ok && (x.stride != 123 || x.end != 456)) ||
        (ok && (!x.stride || x.stride % a || x.end > l || x.end > ARENA_MAX ||
                x.end <= b || x.end - x.stride > UINT32_MAX ||
                x.end - 1 > UINT32_MAX || x.end - b != x.stride * c))) {
        fputs("layout mismatch\n", stderr); exit(EXIT_FAILURE);
    }
    accepted += (uint64_t)ok;
    full_end += (uint64_t)(ok && x.end == ARENA_MAX);
}
int main(void) {
    const uint64_t limits[] = {0,1,2,15,16,UINT32_MAX-1u,UINT32_MAX,ARENA_MAX,ARENA_MAX+1,UINT64_MAX};
    const uint32_t edges[] = {0,1,2,3,7,8,15,16,UINT32_C(0x7fffffff),UINT32_C(0x80000000),UINT32_MAX-1u,UINT32_MAX};
    const size_t n=sizeof edges/sizeof edges[0];
    for (size_t l=0;l<sizeof limits/sizeof limits[0];++l)
    for (size_t b=0;b<n;++b) for (size_t h=0;h<n;++h)
    for (size_t p=0;p<n;++p) for (size_t a=0;a<n;++a)
    for (size_t c=0;c<n;++c) test(limits[l],edges[b],edges[h],edges[p],edges[a],edges[c]);
    for (unsigned k=0;k<32;++k) {
        uint32_t a=UINT32_C(1)<<k;
        test(ARENA_MAX,0,UINT32_MAX,1,a,1);
        test(ARENA_MAX,UINT32_MAX & ~(a-1u),a,0,a,1);
        test(ARENA_MAX-1,0,UINT32_MAX,1,a,1);
        test(ARENA_MAX,0,1,0,a,UINT32_MAX);
    }
    if (!full_end) return EXIT_FAILURE;
    printf("{\"cases\":%" PRIu64 ",\"accepted\":%" PRIu64 ",\"rejected\":%" PRIu64 ",\"full_4g_end\":%" PRIu64 "}\n",cases,accepted,cases-accepted,full_end);
    return 0;
}
