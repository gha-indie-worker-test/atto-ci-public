// Host-only: one writer, eight fixed reader owners and one shutdown controller.
#include <inttypes.h>
#include <pthread.h>
#include <sched.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#define N 8u
#define ROUNDS 4000u
#define PHASE UINT64_C(3)
#define WRITING UINT64_C(1)
#define READY UINT64_C(2)
#define CLOSED UINT64_C(4)
#define ISSUED (UINT64_C(255)<<3)
#define PINS (UINT64_C(255)<<11)
#define SHIFT 19u
static _Atomic uint64_t state;
static _Atomic int done;
static uint64_t payload[8];
struct Reader {unsigned index; uint64_t reads;};
static void check(int ok){if(!ok)abort();}
static uint64_t value(uint64_t epoch,unsigned i){return epoch*UINT64_C(0x9e3779b97f4a7c15)^i;}
static int cas(uint64_t *old,uint64_t next){return atomic_compare_exchange_weak_explicit(&state,old,next,memory_order_acq_rel,memory_order_acquire);}
static void *read_loop(void *arg){
 struct Reader *r=arg;uint64_t issued=UINT64_C(1)<<(3+r->index),pin=UINT64_C(1)<<(11+r->index);
 while(!atomic_load_explicit(&done,memory_order_acquire)){
  uint64_t old=atomic_load_explicit(&state,memory_order_acquire);
  if((old&PHASE)!=READY||(old&(CLOSED|issued))){sched_yield();continue;}
  if(!cas(&old,old|issued|pin))continue;
  uint64_t epoch=old>>SHIFT;
  for(unsigned j=0;j<8;j++)check(payload[j]==value(epoch,j));
  uint64_t prior=atomic_fetch_and_explicit(&state,~pin,memory_order_acq_rel);
  check((prior>>SHIFT)==epoch&&(prior&pin));r->reads++;
 }
 return NULL;
}
static void *close_loop(void *arg){(void)arg;
 for(uint64_t e=2;e<=ROUNDS;e+=2){
  for(;;){uint64_t old=atomic_load_explicit(&state,memory_order_acquire);if((old>>SHIFT)<e){sched_yield();continue;}
   check((old>>SHIFT)==e);check((old&PHASE)==WRITING||(old&PHASE)==READY);check(!(old&CLOSED));
   if(cas(&old,old|CLOSED))break;
  }
 }
 return NULL;
}
int main(void){
 pthread_t readers[N],closer;struct Reader info[N];uint64_t published=0,aborted=0,expected_reads=0;
 atomic_init(&state,0);atomic_init(&done,0);check(atomic_is_lock_free(&state));
 for(unsigned i=0;i<N;i++){info[i]=(struct Reader){i,0};check(pthread_create(&readers[i],NULL,read_loop,&info[i])==0);}
 check(pthread_create(&closer,NULL,close_loop,NULL)==0);
 for(uint64_t e=1;e<=ROUNDS;e++){
  uint64_t old=(e-1)<<SHIFT,base=e<<SHIFT;
  while(!cas(&old,base|WRITING))check(old==((e-1)<<SHIFT));
  // Force a cancellation-during-write witness every fourth epoch; other even epochs race.
  if(e%4==0)while(!(atomic_load_explicit(&state,memory_order_acquire)&CLOSED))sched_yield();
  for(unsigned j=0;j<8;j++)payload[j]=value(e,j);
  // A close request cannot clear WRITING; only the writer acknowledges completion.
  for(;;){old=atomic_load_explicit(&state,memory_order_acquire);check((old>>SHIFT)==e&&(old&PHASE)==WRITING);
   uint64_t next=(old&CLOSED)?base|CLOSED:base|READY;
   if(cas(&old,next)){if(old&CLOSED)aborted++;else published++;break;}}
  for(;;){old=atomic_load_explicit(&state,memory_order_acquire);check((old>>SHIFT)==e);
   if(e%2==0){if(!(old&CLOSED)||(old&PINS)){sched_yield();continue;}}
   else if((old&ISSUED)!=ISSUED||(old&PINS)){sched_yield();continue;}
   check((old&PHASE)==READY||((old&PHASE)==0&&(old&CLOSED)));
   if(cas(&old,base)){for(unsigned i=0;i<N;i++)expected_reads+=(old>>(3+i))&1;break;}
  }
 }
 atomic_store_explicit(&done,1,memory_order_release);check(pthread_join(closer,NULL)==0);
 uint64_t reads=0;for(unsigned i=0;i<N;i++){check(pthread_join(readers[i],NULL)==0);reads+=info[i].reads;}
 check(published+aborted==ROUNDS&&aborted>=ROUNDS/4&&aborted<=ROUNDS/2&&reads==expected_reads&&reads>=ROUNDS/2*N);
 check(atomic_load_explicit(&state,memory_order_acquire)==((uint64_t)ROUNDS<<SHIFT));
 printf("rounds=%u published=%" PRIu64 " aborted=%" PRIu64 " reader_lifetimes=%" PRIu64 " payload_words=%" PRIu64 " final_empty=1\n",ROUNDS,published,aborted,reads,reads*8);
}
