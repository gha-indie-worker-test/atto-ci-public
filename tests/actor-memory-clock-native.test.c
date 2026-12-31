#include "../src/actor-memory-clock-v1.h"
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    uint64_t cases = 0;
    /* Independent wide-integer oracle over every five-byte combination in
     * a small alphabet, including embedded NUL and non-ASCII bytes. */
    const unsigned char alphabet[] = {'0','1','9','-','+',' ','e','\n',0,255};
    for (unsigned n = 0, count = 1; n <= 5; ++n, count *= 10) {
        for (unsigned i = 0; i < count; ++i) {
            unsigned char input[5] = {0};
            unsigned j = i;
            int valid = n != 0;
            __uint128_t wide = 0;
            for (unsigned k = 0; k < n; ++k, j /= 10) {
                input[k] = alphabet[j % 10];
                if (input[k] < '0' || input[k] > '9') valid = 0;
                else wide = wide * 10 + (unsigned)(input[k] - '0');
            }
            if (n > 1 && input[0] == '0') valid = 0;
            uint64_t out = UINT64_C(0xdeadbeef);
            assert(atto_memory_clock_parse_v1(input,n,&out) == valid);
            assert(out == (valid ? (uint64_t)wide : UINT64_C(0xdeadbeef)));
            ++cases;
        }
    }
    /* Exercise every decimal value in a window around the u64 boundary. */
    for (unsigned i = 0; i < 131072; ++i) {
        __uint128_t wide = (__uint128_t)UINT64_MAX - 65536 + i;
        unsigned char input[21]; size_t n=0;
        __uint128_t x=wide;
        do { input[n++]=(unsigned char)('0'+x%10); x/=10; } while(x);
        for(size_t j=0;j<n/2;++j){unsigned char b=input[j];input[j]=input[n-j-1];input[n-j-1]=b;}
        uint64_t out=17;
        int valid=wide<=UINT64_MAX;
        assert(atto_memory_clock_parse_v1(input,n,&out)==valid);
        assert(out==(valid?(uint64_t)wide:17));
        ++cases;
    }
    /* A claimed oversized length must be rejected before reading input. */
    unsigned char byte='1'; uint64_t out=17;
    assert(!atto_memory_clock_parse_v1(&byte,SIZE_MAX,&out)); assert(out==17);
    assert(!atto_memory_clock_parse_v1(NULL,1,&out)); assert(out==17);
    assert(!atto_memory_clock_parse_v1(&byte,1,NULL));
    atto_memory_clock_v1 state={UINT64_MAX,1};
    assert(!atto_memory_clock_admit_v1(&state,&byte,1,31));
    assert(state.tick==UINT64_MAX && state.initialized==1);
    assert(!atto_memory_clock_admit_v1(NULL,&byte,1,31));
    printf("NATIVE_CLOCK_PARSER_PASS cases=%" PRIu64 " controls=5\n",cases);
    assert(cases==242183);
}
