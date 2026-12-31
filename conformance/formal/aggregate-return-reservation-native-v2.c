/* HOST_ONLY: native arithmetic refinement of the serialized positive-width
 * reservation model. No pointers to backing storage or concurrency protocol. */
#include <stdbool.h>
#include <stdint.h>

typedef struct { uint64_t base, cursor, limit, generation; } Arena;
typedef struct { uint64_t cursor, generation, size; bool ready; } Plan;
typedef struct { Arena arena; uint64_t start; bool admitted; } Result;

Result reserve_return(Arena a, Plan p) {
    Result r = {a, 0, false};
    if (a.base > a.cursor || a.cursor > a.limit || a.generation == 0 ||
        !p.ready || p.size == 0 || p.generation != a.generation || p.cursor != a.cursor)
        return r;
    uint64_t pad = (16u - (a.cursor & 15u)) & 15u;
    if (pad > a.limit - a.cursor) return r;
    uint64_t start = a.cursor + pad;
    if (p.size > a.limit - start) return r;
    r.arena.cursor = start + p.size;
    r.start = start;
    r.admitted = true;
    return r;
}

#ifdef TEST_RESERVATION
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>

static Result oracle(Arena a, Plan p) {
    Result r = {a, 0, false};
    if (a.base > a.cursor || a.cursor > a.limit || a.generation == 0 ||
        !p.ready || p.size == 0 || p.generation != a.generation || p.cursor != a.cursor)
        return r;
    __uint128_t start = (((__uint128_t)a.cursor + 15) / 16) * 16;
    __uint128_t end = start + p.size;
    if (end > a.limit) return r;
    r.arena.cursor = (uint64_t)end;
    r.start = (uint64_t)start;
    r.admitted = true;
    return r;
}
static uint64_t rng = UINT64_C(0xd1b54a32d192ed03);
static uint64_t next(void) {
    rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17; return rng;
}
static uint64_t tested, accepted, denied, stale_denials, sequential_pairs;
static Result check(Arena a, Plan p) {
    Result x = reserve_return(a,p), y = oracle(a,p);
    assert(x.admitted == y.admitted && x.start == y.start);
    assert(x.arena.base == y.arena.base && x.arena.cursor == y.arena.cursor &&
           x.arena.limit == y.arena.limit && x.arena.generation == y.arena.generation);
    ++tested;
    if (x.admitted) {
        ++accepted;
        assert(x.start >= a.cursor && x.start % 16 == 0);
        assert(x.arena.cursor > a.cursor && x.arena.cursor <= a.limit);
    } else {
        ++denied;
        assert(x.arena.cursor == a.cursor);
    }
    return x;
}
int main(void) {
    const uint64_t edges[] = {0,1,15,16,17,31,32,33,UINT64_MAX-32,UINT64_MAX-16,UINT64_MAX-15,UINT64_MAX-1,UINT64_MAX};
    const unsigned n = sizeof(edges)/sizeof(edges[0]);
    for (unsigned i=0;i<n;++i) for (unsigned j=0;j<n;++j) for (unsigned k=0;k<n;++k) {
        Arena a = {0,edges[i],edges[j],1};
        Plan p = {a.cursor,a.generation,edges[k],true};
        check(a,p);
        p.generation=2; check(a,p);
        p.generation=1; p.ready=false; check(a,p);
    }
    for (unsigned i=0;i<200000;++i) {
        uint64_t cursor=next(), tail=next() & 4095u;
        uint64_t limit=tail>UINT64_MAX-cursor?UINT64_MAX:cursor+tail;
        Arena a={0,cursor,limit,(next()|1u)};
        Plan p={a.cursor,a.generation,next() & 1023u,true};
        Result x=check(a,p);
        if (x.admitted) {
            Result stale=check(x.arena,p); assert(!stale.admitted); ++stale_denials;
            Plan q={x.arena.cursor,a.generation,next() & 1023u,true};
            Result y=check(x.arena,q);
            if (y.admitted) {assert(y.start>=x.arena.cursor); ++sequential_pairs;}
        }
        p.generation ^= 1u; assert(!check(a,p).admitted);
    }
    assert(accepted && denied && stale_denials && sequential_pairs);
    printf("cases=%" PRIu64 " accepted=%" PRIu64 " denied=%" PRIu64 " stale_denials=%" PRIu64 " sequential_pairs=%" PRIu64 "\n",tested,accepted,denied,stale_denials,sequential_pairs);
}
#endif
