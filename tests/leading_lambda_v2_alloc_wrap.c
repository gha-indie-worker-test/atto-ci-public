/* Linux ELF link-wrap measurement. Counts direct references resolved by
 * GNU-compatible --wrap, NOT calls inside shared libraries or arbitrary
 * custom allocators. No tracing of host startup or diagnostic output. */
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <unistd.h>
static volatile unsigned active;
static volatile unsigned attempts;
void atto_alloc_begin(void){attempts=0;active=1;}
unsigned atto_alloc_end(void){active=0;return attempts;}
static void hit(void){
  if(active){
    ++attempts;
    /* No allocation, stdio, or normal exit hooks on the failure path. */
    static const char marker[]="ATTO_GUEST_ALLOC_ATTEMPT\n";
    const ssize_t written=write(2,marker,sizeof(marker)-1);
    /* A failed or short diagnostic is a distinct infrastructure failure. */
    if(written!=(ssize_t)(sizeof(marker)-1))_exit(92);
    _exit(91);
  }
}
void *__real_malloc(size_t);
void *__real_calloc(size_t,size_t);
void *__real_realloc(void*,size_t);
void *__real_aligned_alloc(size_t,size_t);
int __real_posix_memalign(void**,size_t,size_t);
void __real_free(void*);
void *__wrap_malloc(size_t n){hit();return __real_malloc(n);}
void *__wrap_calloc(size_t n,size_t m){hit();return __real_calloc(n,m);}
void *__wrap_realloc(void *p,size_t n){hit();return __real_realloc(p,n);}
void *__wrap_aligned_alloc(size_t a,size_t n){hit();return __real_aligned_alloc(a,n);}
int __wrap_posix_memalign(void **p,size_t a,size_t n){hit();return __real_posix_memalign(p,a,n);}
void __wrap_free(void *p){hit();__real_free(p);}
/* x86-64 Itanium C++ ABI common allocation entrypoints. */
extern void *__real__Znwm(size_t);
extern void *__real__Znam(size_t);
extern void __real__ZdlPv(void*);
extern void __real__ZdaPv(void*);
void *__wrap__Znwm(size_t n){hit();return __real__Znwm(n);}
void *__wrap__Znam(size_t n){hit();return __real__Znam(n);}
void __wrap__ZdlPv(void *p){hit();__real__ZdlPv(p);}
void __wrap__ZdaPv(void *p){hit();__real__ZdaPv(p);}
