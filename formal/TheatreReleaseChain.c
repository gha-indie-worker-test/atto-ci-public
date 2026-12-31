// Host-only C11 witness: one writer, three distinct reader owners, no reset of live state.
#include <assert.h>
#include <inttypes.h>
#include <pthread.h>
#include <sched.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#define READERS 3u
#define ROUNDS 50000u
#define PHASE UINT64_C(3)
#define WRITING UINT64_C(1)
#define READY UINT64_C(2)
#define ISSUED (UINT64_C(7)<<2)
#define PINS (UINT64_C(7)<<5)
static _Atomic uint64_t state;
static uint64_t payload[8];
static void require(int ok){if(!ok)abort();}
static uint64_t value(unsigned e,unsigned i){return (uint64_t)e*UINT64_C(0x9e3779b97f4a7c15)^i;}
static int cas(uint64_t *old,uint64_t next){return atomic_compare_exchange_weak_explicit(&state,old,next,memory_order_acq_rel,memory_order_acquire);}
static void *reader(void *arg){
 unsigned i=*(const unsigned *)arg;uint64_t issued=UINT64_C(1)<<(2+i),pin=UINT64_C(1)<<(5+i);
 for(unsigned e=1;e<=ROUNDS;e++){
  for(;;){uint64_t old=atomic_load_explicit(&state,memory_order_acquire);if((old>>8)!=e||(old&PHASE)!=READY){sched_yield();continue;}require(!(old&issued));if(cas(&old,old|issued|pin))break;}
  for(unsigned j=0;j<8;j++)require(payload[j]==value(e,j));
  uint64_t prior=atomic_fetch_and_explicit(&state,~pin,memory_order_acq_rel);require((prior>>8)==e&&(prior&pin));
 }
 return NULL;
}
int main(void){
 pthread_t threads[READERS];unsigned ids[READERS];atomic_init(&state,0);
 require(atomic_is_lock_free(&state));
 for(unsigned i=0;i<READERS;i++){ids[i]=i;require(pthread_create(&threads[i],NULL,reader,&ids[i])==0);}
 for(unsigned e=1;e<=ROUNDS;e++){
  uint64_t empty=(uint64_t)(e-1)<<8,writing=((uint64_t)e<<8)|WRITING;
  while(!cas(&empty,writing)){require(empty==((uint64_t)(e-1)<<8));}
  for(unsigned j=0;j<8;j++)payload[j]=value(e,j);
  uint64_t old=writing;while(!cas(&old,((uint64_t)e<<8)|READY)){require(old==writing);}
  for(;;){old=atomic_load_explicit(&state,memory_order_acquire);if((old&ISSUED)!=ISSUED||(old&PINS)){sched_yield();continue;}require((old>>8)==e&&(old&PHASE)==READY);if(cas(&old,(uint64_t)e<<8))break;}
 }
 for(unsigned i=0;i<READERS;i++)require(pthread_join(threads[i],NULL)==0);
 require(atomic_load_explicit(&state,memory_order_acquire)==((uint64_t)ROUNDS<<8));
 printf("publications=%u reader_lifetimes=%u payload_words=%u final_empty=1\n",ROUNDS,ROUNDS*READERS,ROUNDS*READERS*8);
}
