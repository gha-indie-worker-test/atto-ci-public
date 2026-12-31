#include <stdint.h>
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
static uint64_t refill(uint64_t cap,uint64_t bal,uint64_t ticks,uint64_t rate) {
    assert(bal<=cap);
    uint64_t room=cap-bal;
    if(rate==0) return bal;
    if(ticks>room/rate) return cap;
    return bal+ticks*rate;
}
static uint64_t oracle(uint64_t cap,uint64_t bal,uint64_t ticks,uint64_t rate) {
    __uint128_t p=(__uint128_t)ticks*rate;
    return p>cap-bal?cap:bal+(uint64_t)p;
}
static uint64_t state=0xa639ea170bfd1234ULL;
static uint64_t rng(void){state^=state<<13;state^=state>>7;state^=state<<17;return state;}
int main(void){
    uint64_t v[]={0,1,2,3,UINT32_MAX,(uint64_t)UINT32_MAX+1,UINT64_MAX/2,UINT64_MAX/2+1,UINT64_MAX-1,UINT64_MAX};
    unsigned long n=0;
    for(unsigned a=0;a<10;a++)for(unsigned b=0;b<10;b++)if(v[b]<=v[a])for(unsigned c=0;c<10;c++)for(unsigned d=0;d<10;d++){
        assert(refill(v[a],v[b],v[c],v[d])==oracle(v[a],v[b],v[c],v[d]));n++;
    }
    for(unsigned i=0;i<100000;i++){
        uint64_t cap=rng(),bal=rng();if(bal>cap)bal=cap;
        uint64_t ticks=rng(),rate=rng();if(i%3==0){ticks&=0xffff;rate&=0xffff;}else if(i%3==1){ticks&=0xffffffff;rate&=0xffffffff;}
        assert(refill(cap,bal,ticks,rate)==oracle(cap,bal,ticks,rate));n++;
    }
    printf("%lu cases passed\n",n);
}
