/* Host reference: stable control block, heap arena, trusted owner quiescence. */
#include <assert.h>
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include <stdatomic.h>
#include <sched.h>
enum { OPEN, CLOSING, RETIRED, SEALED };
enum { FREE, RESERVED, WRITING, READY, CANCELLED };
typedef struct { uint64_t epoch, serial; unsigned owner; } Token;
typedef struct { uint64_t payload, external; } Memory;
typedef struct { pthread_mutex_t gate; Memory *mem; uint64_t epoch,next,slot,pin; unsigned life,phase,pinned,pending; } Arena;
static Arena a={.gate=PTHREAD_MUTEX_INITIALIZER,.life=RETIRED};
static _Atomic unsigned stage;
static Token writer_token;
static void lock(void){assert(pthread_mutex_lock(&a.gate)==0);}
static void unlock(void){assert(pthread_mutex_unlock(&a.gate)==0);}
static int reopen(void){lock();int ok=a.life==RETIRED&&a.epoch<UINT64_MAX;if(ok){assert(!a.mem&&!a.pinned&&a.phase==FREE);a.mem=calloc(1,sizeof *a.mem);assert(a.mem);a.epoch++;a.next=0;a.life=OPEN;a.mem->external=42;}unlock();return ok;}
static int issue(unsigned owner,Token *out){lock();int ok=a.life==OPEN&&a.next!=UINT64_MAX&&(owner==0?a.phase==FREE:owner==1&&!a.pinned);if(ok){*out=(Token){a.epoch,a.next++,owner};if(owner==0){a.slot=out->serial;a.phase=RESERVED;}else{a.pin=out->serial;a.pinned=1;}}unlock();return ok;}
static int exact(Token t,unsigned owner,uint64_t serial){return t.epoch==a.epoch&&t.owner==owner&&t.serial==serial;}
static Memory *begin(Token t){lock();Memory *m=NULL;if(a.phase==RESERVED&&exact(t,0,a.slot)){a.phase=WRITING;m=a.mem;}unlock();return m;}
static int revoke(Token t){lock();int r=0;if(exact(t,0,a.slot)){if(a.phase==RESERVED){a.phase=CANCELLED;r=1;}else if(a.phase==WRITING){a.pending=1;r=2;}}unlock();return r;}
static int finish(Token t){lock();int ok=a.phase==WRITING&&exact(t,0,a.slot);if(ok){a.phase=a.pending?CANCELLED:READY;a.pending=0;}unlock();return ok;}
static int drain(void){lock();int r=0;if(a.phase==READY||a.phase==CANCELLED){r=(int)a.phase;a.phase=FREE;}unlock();return r;}
/* Pin holder must cease all use of returned address before unpin. */
static const Memory *view(Token t){lock();const Memory *m=a.pinned&&exact(t,1,a.pin)?a.mem:NULL;unlock();return m;}
static int unpin(Token t){lock();int ok=a.pinned&&exact(t,1,a.pin);if(ok)a.pinned=0;unlock();return ok;}
static void close_arena(void){lock();if(a.life==OPEN)a.life=CLOSING;unlock();}
static int retire(void){lock();int ok=a.life==CLOSING&&a.phase==FREE&&!a.pinned;if(ok){free(a.mem);a.mem=NULL;a.life=a.epoch==UINT64_MAX?SEALED:RETIRED;}unlock();return ok;}
static void *writer(void *unused){(void)unused;Memory *m=begin(writer_token);assert(m);m->payload=7;atomic_store_explicit(&stage,1,memory_order_release);while(atomic_load_explicit(&stage,memory_order_acquire)!=2)sched_yield();m->payload=9;assert(finish(writer_token));return NULL;}
int main(void){Token old={0},oldpin={0};unsigned stale=0,blocked=0;
 for(unsigned i=0;i<1000;i++){
  assert(reopen());Token pin,tmp;assert(issue(0,&writer_token)&&issue(1,&pin));
  if(i){assert(writer_token.serial==old.serial&&pin.serial==oldpin.serial);assert(!begin(old)&&!revoke(old)&&!finish(old)&&!view(oldpin)&&!unpin(oldpin));stale+=5;}
  pthread_t t;atomic_store_explicit(&stage,0,memory_order_relaxed);assert(pthread_create(&t,NULL,writer,NULL)==0);while(atomic_load_explicit(&stage,memory_order_acquire)!=1)sched_yield();
  const Memory *m=view(pin);assert(m&&m->external==42);close_arena();assert(!issue(0,&tmp)&&!issue(1,&tmp));assert(revoke(writer_token)==2);assert(!drain()&&!retire());blocked++;
  atomic_store_explicit(&stage,2,memory_order_release);assert(pthread_join(t,NULL)==0);assert(!retire());blocked++;assert(drain()==CANCELLED);assert(!retire()&&m->external==42);blocked++;assert(unpin(pin)&&retire());old=writer_token;oldpin=pin;
 }
 /* Quiescent setup for actual full-width epoch exhaustion. */
 a.epoch=UINT64_MAX-1;assert(reopen()&&a.epoch==UINT64_MAX);close_arena();assert(retire()&&a.life==SEALED&&!reopen());
 printf("cycles=1000 stale_denials=%u retirement_denials=%u terminal_seal=1\n",stale,blocked);assert(pthread_mutex_destroy(&a.gate)==0);return 0;
}
