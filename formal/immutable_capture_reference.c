/* Source-free C reference: scalar-lifted immutable capture; not Atto compiler output. */
#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <limits.h>
static volatile unsigned armed, allocations;
void *__real_malloc(size_t);
void *__real_calloc(size_t,size_t);
void *__real_realloc(void *,size_t);
void *__wrap_malloc(size_t n) { if (armed) ++allocations; return __real_malloc(n); }
void *__wrap_calloc(size_t n,size_t s) { if (armed) ++allocations; return __real_calloc(n,s); }
void *__wrap_realloc(void *p,size_t n) { if (armed) ++allocations; return __real_realloc(p,n); }
struct result { int overflow; int64_t value; };
struct capture { int64_t offset; int64_t scale; };
static __attribute__((noinline)) struct result lifted(int64_t offset,int64_t scale,int64_t x) {
    int64_t p=0,v=0;
    if (__builtin_mul_overflow(x,scale,&p) || __builtin_add_overflow(p,offset,&v)) return (struct result){1,0};
    return (struct result){0,v};
}
static __attribute__((noinline)) struct result stack_call(const struct capture *env,int64_t x) {
    return lifted(env->offset,env->scale,x);
}
static struct result oracle(int64_t offset,int64_t scale,int64_t x) {
    __int128 p=(__int128)x*scale;
    if (p<INT64_MIN || p>INT64_MAX) return (struct result){1,0};
    __int128 v=p+offset;
    if (v<INT64_MIN || v>INT64_MAX) return (struct result){1,0};
    return (struct result){0,(int64_t)v};
}
int main(void) {
    /* Calibrate allocation observation with a non-elidable wrapped call. */
    void *(*volatile allocate)(size_t)=malloc;
    armed=1; void *p=allocate(16); armed=0;
    if (!p || allocations!=1) return 2;
    free(p); allocations=0;
    const int64_t edges[]={INT64_MIN,INT64_MIN+1,-3,-1,0,1,2,3,INT64_MAX-1,INT64_MAX};
    unsigned cases=0, traps=0;
    armed=1;
    for (size_t i=0;i<10;i++) for(size_t j=0;j<10;j++) for(size_t k=0;k<10;k++) {
        const struct capture env={edges[i],edges[j]};
        struct result expected=oracle(env.offset,env.scale,edges[k]);
        struct result direct=lifted(env.offset,env.scale,edges[k]);
        struct result stack=stack_call(&env,edges[k]);
        if (expected.overflow!=direct.overflow || expected.overflow!=stack.overflow || expected.value!=direct.value || expected.value!=stack.value) return 3;
        cases++; traps+=(unsigned)expected.overflow;
    }
    armed=0;
    if (allocations!=0) return 4;
    printf("cases=%u overflow=%u invocations=%u wrapped_allocations=%u\n",cases,traps,cases*2,allocations);
    return 0;
}
