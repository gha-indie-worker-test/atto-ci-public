/* Standalone host reference: one producer, one consumer; no runtime integration. */
#include <assert.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <pthread.h>
#include <sched.h>
#include <stddef.h>

enum { CAP=8, N=200000, ALIGN=64 };
typedef struct { _Atomic unsigned ready; uint64_t seq, check; } Slot;
typedef struct {
    _Alignas(ALIGN) _Atomic unsigned producer_done;
    _Alignas(ALIGN) _Atomic unsigned consumed;
    _Alignas(ALIGN) Slot slots[CAP];
} Queue;
_Static_assert(offsetof(Queue,consumed)-offsetof(Queue,producer_done)>=ALIGN,"metadata spacing");
_Static_assert(offsetof(Queue,slots)-offsetof(Queue,consumed)>=ALIGN,"slot spacing");
static Queue q;
static uint64_t checksum(uint64_t x){return (x*UINT64_C(0x9e3779b97f4a7c15))^UINT64_C(0xa5a55a5a12345678);}
static void *producer(void *unused){
    (void)unused;
    for(unsigned i=0;i<N;i++){
        Slot *s=&q.slots[i%CAP];
        while(atomic_load_explicit(&s->ready,memory_order_acquire)!=0)sched_yield();
        s->seq=i; s->check=checksum(i);
        atomic_store_explicit(&s->ready,1,memory_order_release);
    }
    atomic_store_explicit(&q.producer_done,1,memory_order_release);
    return NULL;
}
static void *consumer(void *unused){
    (void)unused;
    unsigned i=0;
    for(;;){
        Slot *s=&q.slots[i%CAP];
        if(atomic_load_explicit(&s->ready,memory_order_acquire)==0){
            if(atomic_load_explicit(&q.producer_done,memory_order_acquire)){
                /* Done synchronizes with the final publication. Recheck slot. */
                if(atomic_load_explicit(&s->ready,memory_order_acquire)==0)break;
            }else{sched_yield();continue;}
        }
        assert(i<N); assert(s->seq==i); assert(s->check==checksum(i));
        atomic_store_explicit(&s->ready,0,memory_order_release);
        i++;
    }
    atomic_store_explicit(&q.consumed,i,memory_order_release);
    return NULL;
}
/* Minimal happens-before graph: program order plus matching release/acquire edges.
 * Not a complete C11 axiomatic model; assume the loads read the handoff stores. */
static void verify_handoff(void){
    unsigned safe=0,unsafe=0;
    for(unsigned mask=0;mask<16;mask++){
        unsigned e[6][6]={{0}};
        /* write1 -> publish; acquire/read -> free; next acquire/write. */
        e[0][1]=1;e[2][3]=1;e[4][5]=1;e[1][4]=1;
        if((mask&3)==3)e[1][2]=1;
        if((mask&12)==12)e[3][4]=1;
        for(unsigned k=0;k<6;k++)for(unsigned i=0;i<6;i++)for(unsigned j=0;j<6;j++)e[i][j]|=e[i][k]&e[k][j];
        unsigned ok=e[0][2]&&e[2][5];
        assert(ok==(mask==15));safe+=ok;unsafe+=!ok;
    }
    assert(safe==1&&unsafe==15);
    printf("handoff_profiles=16 safe=%u missing_hb=%u\n",safe,unsafe);
}
int main(void){
    verify_handoff();
    for(unsigned round=0;round<4;round++){
        pthread_t p,c;
        atomic_init(&q.producer_done,0);atomic_init(&q.consumed,0);
        for(unsigned i=0;i<CAP;i++)atomic_init(&q.slots[i].ready,0);
        assert(pthread_create(&p,NULL,producer,NULL)==0);
        assert(pthread_create(&c,NULL,consumer,NULL)==0);
        assert(pthread_join(p,NULL)==0);assert(pthread_join(c,NULL)==0);
        assert(atomic_load_explicit(&q.consumed,memory_order_acquire)==N);
        for(unsigned i=0;i<CAP;i++)assert(atomic_load_explicit(&q.slots[i].ready,memory_order_relaxed)==0);
    }
    printf("messages=%u rounds=4 capacity=%u alignment_profile=%u\n",4*N,CAP,ALIGN);
    return 0;
}
