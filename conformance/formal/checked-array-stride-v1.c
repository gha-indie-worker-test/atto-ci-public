/* Source-independent checked array extent reference. Requires GCC/Clang for the 128-bit oracle. */
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
static bool checked_extent(uint64_t n, uint64_t stride, uint64_t cap, uint64_t *out) {
    if (stride != 0 && n > cap / stride) return false;
    *out = n * stride;
    return true;
}
static bool checked_element(uint64_t n, uint64_t stride, uint64_t width,
                            uint64_t index, uint64_t cap, uint64_t *out) {
    uint64_t extent;
    if (width > stride || index >= n || !checked_extent(n, stride, cap, &extent)) return false;
    const uint64_t offset = index * stride;
    if (offset > extent || width > extent - offset) return false;
    *out = offset;
    return true;
}
static uint64_t state = UINT64_C(0x59de27bb021ce17a);
static uint64_t rng(void) { state ^= state << 13; state ^= state >> 7; state ^= state << 17; return state; }
static void require(bool condition) { if (!condition) abort(); }
static uint64_t cases, element_cases, mutant_caught;
static void check(uint64_t n, uint64_t s, uint64_t cap, uint64_t i, uint64_t width) {
    const __uint128_t wide = (__uint128_t)n * s;
    uint64_t out = UINT64_C(0xdeadbeef12345678);
    const bool expected = wide <= cap;
    bool actual = checked_extent(n,s,cap,&out);
    require(actual == expected);
    require(actual ? (__uint128_t)out == wide : out == UINT64_C(0xdeadbeef12345678));
    ++cases;
    /* A deliberately broken wrapping multiply must be caught. */
    if (((n*s) <= cap) != expected) ++mutant_caught;
    out = UINT64_C(0xdeadbeef12345678);
    const __uint128_t offset = (__uint128_t)i * s;
    const bool valid = expected && i < n && width <= s && offset + width <= wide;
    actual = checked_element(n,s,width,i,cap,&out);
    require(actual == valid);
    require(actual ? (__uint128_t)out == offset : out == UINT64_C(0xdeadbeef12345678));
    ++element_cases;
}
int main(void) {
    const uint64_t b[]={0,1,2,3,7,8,15,16,63,64,4095,4096,UINT32_MAX,UINT64_C(1)<<32,UINT64_C(1)<<63,UINT64_MAX-1,UINT64_MAX};
    const size_t len=sizeof b/sizeof b[0];
    for(size_t n=0;n<len;++n)for(size_t s=0;s<len;++s)for(size_t c=0;c<len;++c)for(size_t i=0;i<len;++i)for(size_t w=0;w<len;++w)check(b[n],b[s],b[c],b[i],b[w]);
    for(size_t k=0;k<200000;++k){uint64_t n=rng(),s=rng(),c=rng(),i=rng(),w=rng();switch(k%4){case 0:n&=255;s&=65535;i=n?n-1:0;w=s;break;case 1:s=0;w=0;break;case 2:s&=255;w=s;i=n?n-1:0;break;default:break;}check(n,s,c,i,w);}
    require(mutant_caught>0);
    printf("extent=%llu element=%llu wrapping_mutant_detected=%llu\n",(unsigned long long)cases,(unsigned long long)element_cases,(unsigned long long)mutant_caught);
    return 0;
}
