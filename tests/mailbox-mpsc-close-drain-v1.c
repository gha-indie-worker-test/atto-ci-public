/* Bounded host MPSC reference. Reservation is mutex-serialized; payload handoff is atomic. */
#include <assert.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <sched.h>
#include <string.h>
#include <stddef.h>
enum { CAP=8, P=4, N=25000, ALIGN=64, FREE=0, RESERVED=1, READY=2, CANCELLED=3 };
typedef struct { _Atomic unsigned state; unsigned producer, item; uint64_t ticket; } Slot;
typedef struct { _Alignas(ALIGN) pthread_mutex_t gate; uint64_t tail; unsigned closed;
    _Alignas(ALIGN) uint64_t head; _Alignas(ALIGN) Slot slots[CAP]; } Queue;
_Static_assert(offsetof(Queue,head)-offsetof(Queue,gate)>=ALIGN,"metadata separation");
static Queue q;
static unsigned seen[P][N], delivered, cancelled;
static _Atomic unsigned started;
static int reserve(uint64_t *ticket) {
    assert(pthread_mutex_lock(&q.gate)==0);
    int result=0;
    if(q.closed||q.tail==UINT64_MAX) result=-1;
    else { Slot *s=&q.slots[q.tail%CAP];
        if(atomic_load_explicit(&s->state,memory_order_acquire)==FREE){
            *ticket=q.tail++; atomic_store_explicit(&s->state,RESERVED,memory_order_relaxed);result=1;
        }
    }
    assert(pthread_mutex_unlock(&q.gate)==0);return result;
}
static void close_queue(void){assert(pthread_mutex_lock(&q.gate)==0);q.closed=1;assert(pthread_mutex_unlock(&q.gate)==0);}
/* Only the owning producer settles its reservation; no asynchronous revoker. */
static void *producer(void *arg){unsigned p=*(unsigned*)arg;
    for(unsigned i=0;i<N;i++){
        uint64_t ticket=0;int r;while((r=reserve(&ticket))==0)sched_yield();if(r<0)break;
        atomic_fetch_add_explicit(&started,1,memory_order_relaxed);
        Slot *s=&q.slots[ticket%CAP];if((ticket&7)==0)sched_yield();
        s->producer=p;s->item=i;s->ticket=ticket;
        atomic_store_explicit(&s->state,i%7==0?CANCELLED:READY,memory_order_release);
    }return NULL;
}
static void *consumer(void *unused){(void)unused;for(;;){
    Slot *s=&q.slots[q.head%CAP];
    unsigned state=atomic_load_explicit(&s->state,memory_order_acquire);
    if(state!=READY&&state!=CANCELLED){
        assert(pthread_mutex_lock(&q.gate)==0);int done=q.closed&&q.head==q.tail;assert(pthread_mutex_unlock(&q.gate)==0);
        if(done)break;
        sched_yield();continue;
    }
    assert(s->ticket==q.head&&s->producer<P&&s->item<N);
    assert(seen[s->producer][s->item]==0);
    assert((state==CANCELLED)==(s->item%7==0));
    seen[s->producer][s->item]=state==CANCELLED?2:1;
    if(state==CANCELLED)cancelled++;else delivered++;q.head++;
    atomic_store_explicit(&s->state,FREE,memory_order_release);
}return NULL;}
static void round_run(int early, uint64_t start){
    memset(seen,0,sizeof seen);delivered=cancelled=0;q.head=q.tail=start;q.closed=0;atomic_init(&started,0);
    assert(pthread_mutex_init(&q.gate,NULL)==0);for(unsigned i=0;i<CAP;i++)atomic_init(&q.slots[i].state,FREE);
    pthread_t ps[P],c;unsigned ids[P];assert(pthread_create(&c,NULL,consumer,NULL)==0);
    for(unsigned p=0;p<P;p++){ids[p]=p;assert(pthread_create(&ps[p],NULL,producer,&ids[p])==0);}
    if(early){assert(start==0);while(atomic_load_explicit(&started,memory_order_relaxed)<1000)sched_yield();close_queue();}
    for(unsigned p=0;p<P;p++)assert(pthread_join(ps[p],NULL)==0);
    close_queue();assert(pthread_join(c,NULL)==0);
    unsigned total=delivered+cancelled;
    assert(q.head==q.tail&&q.tail-start==total&&total==atomic_load_explicit(&started,memory_order_relaxed));
    assert(cancelled>0);
    for(unsigned p=0;p<P;p++){unsigned gap=0;for(unsigned i=0;i<N;i++){if(!seen[p][i])gap=1;else assert(!gap);}}
    for(unsigned i=0;i<CAP;i++)assert(atomic_load_explicit(&q.slots[i].state,memory_order_relaxed)==FREE);
    uint64_t ticket=0;assert(reserve(&ticket)==-1);
    if(start!=0){assert(q.tail==UINT64_MAX&&total==17);}
    else if(!early)assert(total==P*N);else assert(total>=1000&&total<=P*N);
    printf("early=%d boundary=%d accepted=%u delivered=%u cancelled=%u\n",early,start!=0,total,delivered,cancelled);
    assert(pthread_mutex_destroy(&q.gate)==0);
}
int main(void){for(unsigned r=0;r<3;r++){round_run(0,0);round_run(1,0);round_run(0,UINT64_MAX-17);}return 0;}
