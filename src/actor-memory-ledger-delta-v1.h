#ifndef ATTO_ACTOR_MEMORY_LEDGER_DELTA_V1_H
#define ATTO_ACTOR_MEMORY_LEDGER_DELTA_V1_H
#include "actor-memory-ledger-v1.h"
/* Same trusted, stable accounting domain only. Output is unchanged on denial.
 * Both observations must be supported; callers must not substitute zero. */
typedef struct {
    uint64_t allocated, freed;
    int64_t net;
} atto_memory_ledger_delta_v1;
static inline int atto_memory_ledger_delta_checked_v1(
    uint64_t a0, uint64_t f0, uint64_t a1, uint64_t f1,
    atto_memory_ledger_delta_v1 *out) {
    if (!out || a0 > INT64_MAX || a1 > INT64_MAX || f0 > a0 ||
        f1 > a1 || a1 < a0 || f1 < f0) return 0;
    const uint64_t da = a1 - a0, df = f1 - f0;
    /* Each operand fits signed i64; their difference lies in [-MAX, MAX]. */
    const atto_memory_ledger_delta_v1 result = {da, df, (int64_t)da - (int64_t)df};
    *out = result;
    return 1;
}
#endif
