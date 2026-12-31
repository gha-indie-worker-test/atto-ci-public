#define _XOPEN_SOURCE 700
#include <assert.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>

enum { WORKERS=4, ROUNDS=2000, BYTES=8, ACTOR_LIMIT=24, RUNTIME_LIMIT=32 };
typedef struct { pthread_mutex_t lock; size_t used; } Budget;
static Budget runtime={PTHREAD_MUTEX_INITIALIZER,0};
static Budget actors[2]={{PTHREAD_MUTEX_INITIALIZER,0},{PTHREAD_MUTEX_INITIALIZER,0}};
static pthread_barrier_t barrier;
static _Atomic unsigned wins;
typedef struct { Budget *owner; unsigned char *bytes; } Frame;
static void lock(Budget *b){assert(pthread_mutex_lock(&b->lock)==0);}
static void unlock(Budget *b){assert(pthread_mutex_unlock(&b->lock)==0);}
static void sync(void){int r=pthread_barrier_wait(&barrier);assert(r==0||r==PTHREAD_BARRIER_SERIAL_THREAD);}
/* Prepared payload is unpublished; actor gate always precedes runtime gate. */
static Frame push(Budget *a,unsigned char tag){
    unsigned char *p=calloc(BYTES,1);assert(p);p[0]=tag;
    lock(a);lock(&runtime);
    int ok=BYTES<=ACTOR_LIMIT-a->used&&BYTES<=RUNTIME_LIMIT-runtime.used;
    if(ok){runtime.used+=BYTES;a->used+=BYTES;}
    unlock(&runtime);unlock(a);
    if(!ok){free(p);p=NULL;}
    return (Frame){a,p};
}
static void pop(Frame *f){
    if(!f->bytes)return;
    free(f->bytes);f->bytes=NULL;
    lock(f->owner);lock(&runtime);
    assert(f->owner->used>=BYTES&&runtime.used>=BYTES);
    f->owner->used-=BYTES;runtime.used-=BYTES;
    unlock(&runtime);unlock(f->owner);
}
static void *worker(void *arg){
    unsigned id=*(unsigned*)arg;Budget *a=&actors[id/2];
    for(unsigned r=0;r<ROUNDS;r++){
        Frame base=push(a,(unsigned char)id);assert(base.bytes);
        sync();sync();assert(base.bytes[0]==id);
        Frame denied=push(a,0);assert(!denied.bytes);
        sync();sync();if(!(id&1))pop(&base);
        sync();sync();Frame extra=push(a,(unsigned char)id);
        if(extra.bytes)atomic_fetch_add(&wins,1);
        sync();sync();pop(&extra);pop(&base);pop(&base);
        sync();sync();
    }
    return NULL;
}
/* All worker accesses are quiescent at these barrier pairs. */
int main(void){
    pthread_t threads[WORKERS];unsigned ids[WORKERS];assert(!pthread_barrier_init(&barrier,NULL,WORKERS+1));
    for(unsigned i=0;i<WORKERS;i++){ids[i]=i;assert(!pthread_create(&threads[i],NULL,worker,&ids[i]));}
    for(unsigned r=0;r<ROUNDS;r++){
        sync();assert(runtime.used==32&&actors[0].used==16&&actors[1].used==16);sync();
        sync();assert(runtime.used==32);sync();
        sync();assert(runtime.used==16&&actors[0].used==8&&actors[1].used==8);atomic_store(&wins,0);sync();
        sync();assert(atomic_load(&wins)==2&&runtime.used==32&&actors[0].used+actors[1].used==32);sync();
        sync();assert(!runtime.used&&!actors[0].used&&!actors[1].used);sync();
    }
    for(unsigned i=0;i<WORKERS;i++)assert(!pthread_join(threads[i],NULL));
    assert(!pthread_barrier_destroy(&barrier));
    for(unsigned i=0;i<2;i++)assert(!pthread_mutex_destroy(&actors[i].lock));
    assert(!pthread_mutex_destroy(&runtime.lock));
    printf("rounds=%d workers=4 actors=2 admitted=%d full_denials=%d refill_denials=%d zero_settlements=%d PASS\n",ROUNDS,ROUNDS*6,ROUNDS*4,ROUNDS*2,ROUNDS);
}
