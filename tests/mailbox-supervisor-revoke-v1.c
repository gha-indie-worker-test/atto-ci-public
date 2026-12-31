/* Host reference: one reusable slot, supervisor cancellation, explicit writer quiescence. */
#include <assert.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <sched.h>

enum { FREE, RESERVED, WRITING, READY, CANCELLED, SEALED };
enum { DENIED, SETTLED, PENDING };
typedef struct { pthread_mutex_t gate; unsigned state, pending; uint64_t generation, payload; } Slot;
static Slot s={.gate=PTHREAD_MUTEX_INITIALIZER};
static _Atomic unsigned stage;
static uint64_t ticket;
static unsigned reserve(uint64_t *out){
    pthread_mutex_lock(&s.gate);
    unsigned ok=s.state==FREE;
    if(ok){s.state=RESERVED;s.pending=0;*out=s.generation;}
    pthread_mutex_unlock(&s.gate);return ok;
}
static unsigned begin(uint64_t t){
    pthread_mutex_lock(&s.gate);unsigned ok=s.generation==t&&s.state==RESERVED;
    if(ok)s.state=WRITING;
    pthread_mutex_unlock(&s.gate);return ok;
}
static unsigned revoke(uint64_t t){
    pthread_mutex_lock(&s.gate);unsigned result=DENIED;
    if(s.generation==t){
        if(s.state==RESERVED){s.state=CANCELLED;result=SETTLED;}
        else if(s.state==WRITING){s.pending=1;result=PENDING;}
    }
    pthread_mutex_unlock(&s.gate);return result;
}
/* Owner must cease all payload access before calling finish. */
static unsigned finish(uint64_t t){
    pthread_mutex_lock(&s.gate);unsigned ok=s.generation==t&&s.state==WRITING;
    if(ok)s.state=s.pending?CANCELLED:READY;
    pthread_mutex_unlock(&s.gate);return ok;
}
static unsigned drain(uint64_t *out){
    pthread_mutex_lock(&s.gate);unsigned old=s.state;
    if(old==READY||old==CANCELLED){
        if(old==READY)*out=s.payload;
        s.pending=0;if(s.generation==UINT64_MAX)s.state=SEALED;else{s.generation++;s.state=FREE;}
    }else old=DENIED;
    pthread_mutex_unlock(&s.gate);return old;
}
static void *writer(void *unused){
    (void)unused;assert(begin(ticket));s.payload=UINT64_C(0xdeadbeef);
    atomic_store_explicit(&stage,1,memory_order_release);
    while(atomic_load_explicit(&stage,memory_order_acquire)!=2)sched_yield();
    s.payload=UINT64_C(0x12345678);assert(finish(ticket));return NULL;
}
int main(void){
    unsigned pending=0,pre=0,normal=0,stale=0;
    for(unsigned i=0;i<1000;i++){
        uint64_t t=0,out=0,newt=0;pthread_t w;
        assert(reserve(&t));assert(revoke(t)==SETTLED);assert(!begin(t));assert(drain(&out)==CANCELLED);pre++;
        assert(reserve(&ticket));assert(revoke(t)==DENIED);assert(!begin(t));stale+=2;
        atomic_store_explicit(&stage,0,memory_order_relaxed);assert(pthread_create(&w,NULL,writer,NULL)==0);
        while(atomic_load_explicit(&stage,memory_order_acquire)!=1)sched_yield();
        assert(revoke(ticket)==PENDING);assert(revoke(ticket)==PENDING);assert(drain(&out)==DENIED);assert(!reserve(&newt));
        atomic_store_explicit(&stage,2,memory_order_release);assert(pthread_join(w,NULL)==0);
        assert(drain(&out)==CANCELLED);assert(out==0);pending++;
        assert(reserve(&t));assert(begin(t));s.payload=i;assert(finish(t));assert(revoke(t)==DENIED);assert(drain(&out)==READY&&out==i);normal++;
    }
    /* Quiescent test setup only: place counter at the actual terminal value. */
    s.generation=UINT64_MAX;uint64_t t=0,out=0;
    assert(reserve(&t)&&t==UINT64_MAX);assert(revoke(t)==SETTLED);assert(drain(&out)==CANCELLED);
    assert(!reserve(&t)&&!begin(t)&&revoke(t)==DENIED&&s.state==SEALED);
    printf("prewrite=%u pending_writer=%u delivered=%u stale_denials=%u sealed=1\n",pre,pending,normal,stale);
    return 0;
}
