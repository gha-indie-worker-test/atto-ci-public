#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct { size_t actor, runtime, pending, live; unsigned char *payload; int poison, retired; } Arena;
typedef struct { int charge, alloc, refund; unsigned calls; } Fault;
static int reserve(Arena *a, size_t n, Fault *f){
    if(f->charge || n>24-a->actor || n>32-a->runtime)return 0;
    a->actor+=n;a->runtime+=n;a->pending=n;return 1;
}
static int refund(Arena *a,size_t n,Fault *f){
    if(f->refund){a->poison=1;return 0;}
    assert(n<=a->actor&&n<=a->runtime);a->actor-=n;a->runtime-=n;return 1;
}
static int settle(Arena *a,Fault *f){
    if(a->pending){if(!refund(a,a->pending,f))return 0;a->pending=0;}
    return 1;
}
static int push(Arena *a,size_t n,Fault *f){
    if(a->poison||a->retired||a->pending||a->payload||!n)return 0;
    if(!reserve(a,n,f))return 0;
    assert(a->pending==n&&a->actor>=n&&a->runtime>=n);
    f->calls++;
    unsigned char *p=f->alloc?NULL:calloc(n,1);
    if(!p){(void)settle(a,f);return 0;}
    p[0]=42;a->payload=p;a->live=n;a->pending=0;return 1;
}
static int retire(Arena *a,Fault *f){
    if(a->retired)return 1;
    a->poison=1;
    if(!settle(a,f))return 0;
    if(a->payload){
        /* Release physical payload before refund; preserve debt on failure. */
        free(a->payload);a->payload=NULL;a->pending=a->live;a->live=0;
        if(!settle(a,f))return 0;
    }
    a->retired=1;return 1;
}
static void invariant(const Arena *a){
    assert(a->actor==a->live+a->pending&&a->runtime==a->actor);
    assert(a->actor<=24&&a->runtime<=32);
    assert((a->payload!=NULL)==(a->live!=0));
    if(a->retired)assert(!a->actor&&!a->pending&&!a->live);
}
int main(void){
    for(unsigned i=0;i<10000;i++){
        Arena a={0};Fault f={0};
        assert(!push(&a,25,&f)&&f.calls==0);f.charge=1;
        assert(!push(&a,8,&f)&&f.calls==0);invariant(&a);f.charge=0;
        f.alloc=1;assert(!push(&a,8,&f)&&f.calls==1&&!a.pending&&!a.poison);invariant(&a);
        f.refund=1;assert(!push(&a,8,&f)&&f.calls==2&&a.pending==8&&a.poison);invariant(&a);
        assert(!retire(&a,&f)&&!a.retired);assert(!push(&a,8,&f)&&f.calls==2);invariant(&a);
        f.refund=0;assert(retire(&a,&f)&&retire(&a,&f));invariant(&a);
        Arena b={0};f.alloc=0;assert(push(&b,8,&f)&&b.payload[0]==42);invariant(&b);
        f.refund=1;assert(!retire(&b,&f)&&b.pending==8&&!b.payload&&!b.retired);invariant(&b);
        f.refund=0;assert(retire(&b,&f)&&retire(&b,&f));invariant(&b);
    }
    puts("cycles=10000 denied_before_alloc=20000 injected_alloc_failures=20000 retained_debts=20000 settlements=20000 PASS");
}
