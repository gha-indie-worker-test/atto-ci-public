/* Host-only multi-slot reference. Trusted owner acknowledgement, serialized gate. */
#include <assert.h>
#include <pthread.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <stdatomic.h>
enum { CAP=8, P=4, N=10000, FREE=0, RESERVED, WRITING, READY, CANCELLED };
typedef struct { uint64_t ticket, payload; unsigned owner, state, pending; } Slot;
typedef struct { pthread_mutex_t gate; uint64_t head,tail; unsigned closed, admitted, delivered,cancelled, immediate,deferred; Slot slots[CAP]; } Queue;
static Queue q;
static _Atomic unsigned started;
static void lock(void){assert(pthread_mutex_lock(&q.gate)==0);}
static void unlock(void){assert(pthread_mutex_unlock(&q.gate)==0);}
static Slot *slot(uint64_t t){return &q.slots[t%CAP];}
static int exact(Slot *s,uint64_t t,unsigned p){return s->state!=FREE&&s->ticket==t&&s->owner==p;}
static int reserve(unsigned p,uint64_t *out){lock();int r=0;
 if(q.closed||q.tail==UINT64_MAX)r=-1;
 else if(q.tail-q.head<CAP){Slot *s=slot(q.tail);assert(s->state==FREE);*out=q.tail++;s->ticket=*out;s->owner=p;s->pending=0;s->state=RESERVED;q.admitted++;r=1;}
 unlock();return r;}
static int begin(uint64_t t,unsigned p){lock();Slot *s=slot(t);int ok=exact(s,t,p)&&s->state==RESERVED;if(ok)s->state=WRITING;unlock();return ok;}
/* Must be called only after the owner has ceased all payload accesses. */
static int finish(uint64_t t,unsigned p){lock();Slot *s=slot(t);int ok=exact(s,t,p)&&s->state==WRITING;if(ok)s->state=s->pending?CANCELLED:READY;unlock();return ok;}
static int revoke_locked(uint64_t t,unsigned p){Slot *s=slot(t);if(!exact(s,t,p))return 0;
 if(s->state==RESERVED){s->state=CANCELLED;q.immediate++;return 1;}
 if(s->state==WRITING){if(!s->pending){s->pending=1;q.deferred++;}return 2;}return 0;}
static int revoke(uint64_t t,unsigned p){lock();int r=revoke_locked(t,p);unlock();return r;}
static uint64_t payload(uint64_t t,unsigned p){return t^((uint64_t)p<<32)^UINT64_C(0xa5a55a5a12345678);}
static int drain(void){lock();int r=0;if(q.head<q.tail){Slot *s=slot(q.head);assert(s->ticket==q.head);
 if(s->state==READY||s->state==CANCELLED){if(s->state==READY){assert(s->payload==payload(s->ticket,s->owner));q.delivered++;}else q.cancelled++;s->state=FREE;s->pending=0;q.head++;r=1;}}
 else if(q.closed)r=-1;
 unlock();return r;}
static void close_queue(void){lock();q.closed=1;unlock();}
static void setup(uint64_t start){memset(&q,0,sizeof q);q.head=q.tail=start;assert(pthread_mutex_init(&q.gate,NULL)==0);atomic_store(&started,0);}
static void teardown(void){assert(q.head==q.tail);assert(q.admitted==q.delivered+q.cancelled);assert(q.cancelled==q.immediate+q.deferred);for(unsigned i=0;i<CAP;i++)assert(q.slots[i].state==FREE);assert(pthread_mutex_destroy(&q.gate)==0);}
static void *producer(void *arg){unsigned p=*(unsigned*)arg;for(unsigned i=0;i<N;i++){uint64_t t;int r;while((r=reserve(p,&t))==0)sched_yield();if(r<0)break;atomic_fetch_add(&started,1);if((t&3)==0)sched_yield();if(!begin(t,p))continue;slot(t)->payload=payload(t,p);if((t&3)==1)sched_yield();assert(finish(t,p));}return NULL;}
static void *consumer(void *arg){(void)arg;int r;while((r=drain())>=0){if(!r)sched_yield();}return NULL;}
static void *supervisor(void *arg){(void)arg;for(;;){lock();if(q.closed&&q.head==q.tail){unlock();return NULL;}for(uint64_t t=q.head;t<q.tail;t++){Slot *s=slot(t);if(t%3==0)(void)revoke_locked(t,s->owner);}unlock();sched_yield();}}
static void deterministic(void){setup(0);uint64_t a,b,t;assert(reserve(0,&a)==1);assert(reserve(1,&b)==1);assert(begin(a,0));assert(revoke(a,1)==0);assert(revoke(a,0)==2);assert(revoke(a,0)==2);assert(revoke(b,1)==1);assert(!begin(b,1));assert(drain()==0);slot(a)->payload=payload(a,0);assert(finish(a,0));assert(drain()==1);assert(drain()==1);
 for(unsigned i=0;i<CAP;i++){assert(reserve(2,&t)==1);assert(begin(t,2));slot(t)->payload=payload(t,2);assert(finish(t,2));assert(drain()==1);}assert(revoke(a,0)==0);assert(!begin(a,0));assert(!finish(a,0));close_queue();assert(reserve(0,&t)==-1);teardown();puts("deterministic revocation and reuse PASS");}
static void run(int early,uint64_t start){setup(start);pthread_t ps[P],c,s;unsigned ids[P];assert(pthread_create(&c,NULL,consumer,NULL)==0);assert(pthread_create(&s,NULL,supervisor,NULL)==0);for(unsigned i=0;i<P;i++){ids[i]=i;assert(pthread_create(&ps[i],NULL,producer,&ids[i])==0);}if(early){while(atomic_load(&started)<500)sched_yield();close_queue();}for(unsigned i=0;i<P;i++)assert(pthread_join(ps[i],NULL)==0);close_queue();assert(pthread_join(c,NULL)==0);assert(pthread_join(s,NULL)==0);assert(q.tail-start==q.admitted);assert(q.admitted==atomic_load(&started));if(start)assert(q.tail==UINT64_MAX&&q.admitted==17);else if(!early)assert(q.admitted==P*N);else assert(q.admitted>=500);printf("early=%d boundary=%d admitted=%u delivered=%u cancelled=%u immediate=%u deferred=%u\n",early,start!=0,q.admitted,q.delivered,q.cancelled,q.immediate,q.deferred);teardown();}
int main(void){deterministic();for(unsigned i=0;i<3;i++){run(0,0);run(1,0);run(0,UINT64_MAX-17);}return 0;}
