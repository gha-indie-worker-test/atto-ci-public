/* Reference arithmetic only; not a compiler backend or allocator. */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <inttypes.h>

typedef struct { uint32_t stride, end; } layout;
static int checked(uint32_t limit, uint32_t base, uint32_t header,
                   uint32_t payload, uint32_t align, uint32_t count, layout *out) {
    if (!align || (align & (align - 1u)) || !header || !count || base > limit ||
        (base & (align - 1u))) return 0;
    uint32_t available = limit - base;
    if (header > available || payload > available - header) return 0;
    uint32_t raw = header + payload;
    uint32_t pad = (0u - raw) & (align - 1u);
    if (pad > available - raw) return 0;
    uint32_t stride = raw + pad;
    if (count > available / stride) return 0;
    *out = (layout){stride, base + count * stride};
    return 1;
}
static int oracle(uint32_t limit, uint32_t base, uint32_t header,
                  uint32_t payload, uint32_t align, uint32_t count, layout *out) {
    if (!align || (align & (align - 1u)) || !header || !count || base > limit ||
        base % align) return 0;
    uint64_t raw = (uint64_t)header + payload;
    uint64_t stride = ((raw + align - 1u) / align) * align;
    if (stride > UINT32_MAX || count > (limit - base) / stride) return 0;
    *out = (layout){(uint32_t)stride, (uint32_t)(base + count * stride)};
    return 1;
}
static uint64_t cases, accepted;
static void test(uint32_t limit, uint32_t base, uint32_t header,
                 uint32_t payload, uint32_t align, uint32_t count) {
    layout x = {123,456}, y = {123,456};
    int a = checked(limit,base,header,payload,align,count,&x);
    int b = oracle(limit,base,header,payload,align,count,&y);
    ++cases;
    if (a != b || x.stride != y.stride || x.end != y.end ||
        (a && (!x.stride || x.stride % align || x.end > limit ||
               (uint64_t)base + (uint64_t)count * x.stride != x.end))) {
        fputs("layout mismatch\n", stderr); exit(EXIT_FAILURE);
    }
    accepted += (uint64_t)a;
}
static uint32_t rng = UINT32_C(0x3f724a91);
static uint32_t next(void) {
    rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5; return rng;
}
int main(void) {
    for (uint32_t l=0;l<=16;++l)
    for (uint32_t b=0;b<=17;++b)
    for (uint32_t h=0;h<=8;++h)
    for (uint32_t p=0;p<=16;++p)
    for (uint32_t a=0;a<=9;++a)
    for (uint32_t c=0;c<=5;++c) test(l,b,h,p,a,c);
    const uint32_t edges[] = {0,1,2,3,4,7,8,15,16,31,32,UINT32_C(0x7fffffff),
        UINT32_C(0x80000000),UINT32_C(0xfffffffe),UINT32_MAX};
    const size_t n=sizeof edges/sizeof edges[0];
    for(size_t l=0;l<n;++l) for(size_t b=0;b<n;++b)
    for(size_t h=0;h<n;++h) for(size_t p=0;p<n;++p)
    for(size_t a=0;a<n;++a) for(size_t c=0;c<n;++c)
        test(edges[l],edges[b],edges[h],edges[p],edges[a],edges[c]);
    for(unsigned i=0;i<100000;++i) {
        uint32_t a=UINT32_C(1)<<(next()%32), l=next(), b=next() & ~(a-1u);
        uint32_t h=next(), p=next(), c=next();
        test(l,b,h,p,a,c);
        test(UINT32_MAX,0,1,p & 0xffffu,a,1+(c & 0xffu));
    }
    printf("{\"subject\":\"reference_arithmetic\",\"cases\":%" PRIu64
           ",\"accepted\":%" PRIu64 ",\"rejected\":%" PRIu64 "}\n",cases,accepted,cases-accepted);
    return 0;
}
