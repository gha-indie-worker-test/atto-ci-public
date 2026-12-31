/* Standalone C11 reference protocol, not a production backend test. */
#include <pthread.h>
#include <sched.h>
#include <stdatomic.h>
#include <stdio.h>
#include <stdlib.h>
#define CHECK(x) do { if (!(x)) { fprintf(stderr, "check failed: %s\n", #x); abort(); } } while (0)
typedef struct {
    atomic_int start, claim, ready;
    int payload;
    int observed;
} State;
typedef struct { State *s; int id, won; } Producer;
static void wait_start(State *s) {
    while (!atomic_load_explicit(&s->start, memory_order_acquire)) sched_yield();
}
static void *produce(void *raw) {
    Producer *p = raw;
    wait_start(p->s);
    int expected = -1;
    p->won = atomic_compare_exchange_strong_explicit(&p->s->claim, &expected,
        p->id, memory_order_relaxed, memory_order_relaxed);
    if (p->won) {
        p->s->payload = 40 + p->id;
        atomic_store_explicit(&p->s->ready, 1, memory_order_release);
    }
    return NULL;
}
static void *consume(void *raw) {
    State *s = raw;
    wait_start(s);
    while (!atomic_load_explicit(&s->ready, memory_order_acquire)) sched_yield();
    s->observed = s->payload;
    return NULL;
}
int main(void) {
    enum { ROUNDS = 256 };
    for (int i = 0; i < ROUNDS; ++i) {
        State s;
        atomic_init(&s.start, 0);
        atomic_init(&s.claim, -1);
        atomic_init(&s.ready, 0);
        s.payload = -1; s.observed = -1;
        Producer a = {&s, 1, 0}, b = {&s, 2, 0};
        pthread_t ta, tb, tc;
        CHECK(pthread_create(&ta, NULL, produce, &a) == 0);
        CHECK(pthread_create(&tb, NULL, produce, &b) == 0);
        CHECK(pthread_create(&tc, NULL, consume, &s) == 0);
        atomic_store_explicit(&s.start, 1, memory_order_release);
        CHECK(pthread_join(ta, NULL) == 0);
        CHECK(pthread_join(tb, NULL) == 0);
        CHECK(pthread_join(tc, NULL) == 0);
        CHECK(a.won + b.won == 1);
        CHECK(s.observed == (a.won ? 41 : 42));
        CHECK(atomic_load_explicit(&s.claim, memory_order_relaxed) == (a.won ? 1 : 2));
    }
    printf("PASS %d concurrent publication rounds\n", ROUNDS);
    return 0;
}
