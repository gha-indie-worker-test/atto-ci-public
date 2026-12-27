#ifndef ATTO_ACTOR_MEMORY_LEDGER_V1_H
#define ATTO_ACTOR_MEMORY_LEDGER_V1_H
#include "actor-memory-clock-v1.h"
/* Stable ledger domain only. Host validates metadata/identity and serializes
 * calls. Absent counters are not zero measurements; retain prior high water. */
typedef struct {
    atto_memory_clock_v1 clock;
    uint64_t allocated, freed;
    uint32_t known;
} atto_memory_ledger_v1;
static inline int atto_memory_ledger_admit_v1(atto_memory_ledger_v1 *state,
    const unsigned char *digits, size_t length, uint32_t flags,
    uint32_t present, uint64_t allocated, uint64_t freed) {
    if (!state || state->known > 1 || present > 1 ||
        (state->known && (!state->clock.initialized || state->freed > state->allocated || state->allocated > INT64_MAX)) ||
        (!state->known && (state->allocated || state->freed)) ||
        (!present && (allocated || freed)) ||
        (present && (freed > allocated || allocated > INT64_MAX))) return 0;
    atto_memory_ledger_v1 next = *state;
    if (!atto_memory_clock_admit_v1(&next.clock, digits, length, flags)) return 0;
    if (present) {
        if (next.known && (allocated < next.allocated || freed < next.freed)) return 0;
        next.known = 1;
        next.allocated = allocated;
        next.freed = freed;
    }
    *state = next;
    return 1;
}
#endif
