/* Host reference: four independent read pins, one allocation, stable gate. */
#include <assert.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <stdatomic.h>
#include <sched.h>
enum { CAP=4, CYCLES=240, OPEN=0, CLOSING=1, RETIRED=2, SEALED=3 };
typedef struct { uint64_t epoch, serial; unsigned index; } Token;
typedef struct { uint64_t serial; unsigned live; } Pin;
typedef struct { pthread_mutex_t gate; uint64_t epoch,next; unsigned life,count; Pin pins[CAP]; uint64_t *mem; } Arena;
static Arena a={.gate=PTHREAD_MUTEX_INITIALIZER,.life=RETIRED};
static _Atomic unsigned ready,release_mask,done;
static Token tokens[CAP];
static void lock(void){assert(!pthread_mutex_lock(&a.gate));}
static void unlock(void){assert(!pthread_mutex_unlock(&a.gate));}
static void audit(void){unsigned n=0;for(unsigned i=0;i<CAP;i++)n+=a.pins[i].live;assert(n==a.count);assert((a.life<RETIRED)==(a.mem!=NULL));}
static int reopen(void){lock();int ok=a.life==RETIRED&&a.epoch!=UINT64_MAX;if(ok){assert(!a.count);a.mem=malloc(sizeof *a.mem);assert(a.mem);*a.mem=42;a.epoch++;a.next=0;a.life=OPEN;}audit();unlock();return ok;}
static int acquire(Token *t){lock();int ok=0;if(a.life==OPEN&&a.next!=UINT64_MAX){for(unsigned i=0;i<CAP;i++)if(!a.pins[i].live){a.pins[i]=(Pin){a.next++,1};*t=(Token){a.epoch,a.pins[i].serial,i};a.count++;ok=1;break;}}audit();unlock();return ok;}
static int exact(Token t){return t.index<CAP&&t.epoch==a.epoch&&a.pins[t.index].live&&a.pins[t.index].serial==t.serial;}
static const uint64_t *view(Token t){lock();const uint64_t *p=exact(t)?a.mem:NULL;unlock();return p;}
static int release(Token t){lock();int ok=exact(t);if(ok){a.pins[t.index].live=0;a.count--;}audit();unlock();return ok;}
static void close_arena(void){lock();if(a.life==OPEN)a.life=CLOSING;unlock();}
static int retire(void){lock();int ok=a.life==CLOSING&&!a.count;if(ok){free(a.mem);a.mem=NULL;a.life=a.epoch==UINT64_MAX?SEALED:RETIRED;}audit();unlock();return ok;}
static void *reader(void *arg){unsigned i=*(unsigned*)arg;const uint64_t *p=view(tokens[i]);assert(p&&*p==42);atomic_fetch_or(&ready,1u<<i);while(!(atomic_load(&release_mask)&(1u<<i)))sched_yield();assert(*p==42);assert(release(tokens[i]));atomic_fetch_or(&done,1u<<i);return NULL;}
static void order(unsigned n,unsigned out[CAP]){unsigned left[CAP]={0,1,2,3};for(unsigned i=0;i<CAP;i++){unsigned k=n%(CAP-i);n/=CAP-i;out[i]=left[k];for(unsigned j=k;j+1<CAP-i;j++)left[j]=left[j+1];}}
int main(void){Token old[CAP]={{0}};unsigned stale=0,blocked=0,duplicate=0,reused=0;
 for(unsigned c=0;c<CYCLES;c++){
  assert(reopen());Token tmp;for(unsigned i=0;i<CAP;i++)assert(acquire(&tokens[i]));assert(!acquire(&tmp));
  if(c){for(unsigned i=0;i<CAP;i++){assert(!view(old[i])&&!release(old[i]));stale+=2;}}
  /* Reuse a pin-table entry within the same epoch, without reusing its serial. */
  Token prior=tokens[0];assert(release(prior)&&acquire(&tokens[0]));assert(prior.index==tokens[0].index&&prior.serial!=tokens[0].serial);assert(!view(prior)&&!release(prior));reused+=2;
  atomic_store(&ready,0);atomic_store(&release_mask,0);atomic_store(&done,0);
  pthread_t th[CAP];unsigned ids[CAP],perm[CAP];order(c%24,perm);
  for(unsigned i=0;i<CAP;i++){ids[i]=i;assert(!pthread_create(&th[i],NULL,reader,&ids[i]));}
  while(atomic_load(&ready)!=15u){sched_yield();}close_arena();assert(!acquire(&tmp));
  for(unsigned k=0;k<CAP;k++){unsigned i=perm[k];assert(!retire());blocked++;atomic_fetch_or(&release_mask,1u<<i);while(!(atomic_load(&done)&(1u<<i)))sched_yield();assert(!release(tokens[i]));duplicate++;}
  for(unsigned i=0;i<CAP;i++){assert(!pthread_join(th[i],NULL));old[i]=tokens[i];}assert(retire());
 }
 /* Quiescent setup tests terminal serial and epoch without billions of cycles. */
 a.epoch=UINT64_MAX-1;assert(reopen());a.next=UINT64_MAX-1;Token t,tmp;assert(acquire(&t)&&t.serial==UINT64_MAX-1);assert(!acquire(&tmp));close_arena();assert(!retire());assert(release(t)&&retire()&&a.life==SEALED&&!reopen());
 printf("cycles=%u readers=%u permutations=24 stale=%u duplicate=%u reused=%u retirement_denials=%u terminal=1\n",CYCLES,CYCLES*CAP,stale,duplicate,reused,blocked);assert(!pthread_mutex_destroy(&a.gate));return 0;
}
